//! Tauri command layer (T21b).
//!
//! Exposes the native durable store, journal, pre-update backup, safe-mode file
//! moves and the signed updater to the TypeScript shell. These commands back
//! the `StorageDriver` seam in `apps/pos/src/storage/tauri-driver.ts`; the
//! self-check / safe-mode *orchestration* stays in TypeScript
//! (`storage/self-check.ts`) so it is identical on Tauri and the PWA.
//!
//! The store lives behind a `Mutex` so a corrupt-DB recovery can close the
//! connection (required before the file can be moved aside on Windows), move it
//! and reopen a fresh one within one process.

use std::sync::Mutex;
use tauri::{AppHandle, Manager, State};

use crate::paths::{self, StorePaths};
use crate::updater;
use pos_store::backup;
use pos_store::journal::JournalEntry;
use pos_store::store::Store;

/// Process-wide store state. `store` is `None` only transiently, between
/// `preserve_corrupt_store` and `start_fresh_store` during safe-mode recovery.
pub struct StoreState {
    store: Option<Store>,
    paths: StorePaths,
}

impl StoreState {
    fn store(&self) -> Result<&Store, String> {
        self.store
            .as_ref()
            .ok_or_else(|| "store is not open (safe-mode recovery in progress)".to_string())
    }
}

pub type AppState = Mutex<StoreState>;

/// Open the store at startup and build the managed state. Called from `run()`.
pub fn init_state(app: &AppHandle) -> Result<AppState, String> {
    let paths = paths::resolve(app)?;
    let store = Store::open(&paths.db_path, &paths.journal_dir).map_err(|e| e.to_string())?;
    Ok(Mutex::new(StoreState {
        store: Some(store),
        paths,
    }))
}

fn lock(state: &State<'_, AppState>) -> Result<std::sync::MutexGuard<'_, StoreState>, String> {
    state.lock().map_err(|_| "store lock poisoned".to_string())
}

#[tauri::command]
pub fn quick_check(state: State<'_, AppState>) -> Result<bool, String> {
    lock(&state)?.store()?.quick_check().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn journal_sale_ids(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    Ok(lock(&state)?
        .store()?
        .journal_sale_ids()
        .map_err(|e| e.to_string())?
        .into_iter()
        .collect())
}

#[tauri::command]
pub fn db_sale_ids(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    Ok(lock(&state)?
        .store()?
        .db_sale_ids()
        .map_err(|e| e.to_string())?
        .into_iter()
        .collect())
}

#[tauri::command]
pub fn read_journal_entry(
    state: State<'_, AppState>,
    sale_id: String,
) -> Result<Option<JournalEntry>, String> {
    lock(&state)?
        .store()?
        .read_journal_entry(&sale_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn reimport_sale(state: State<'_, AppState>, entry: JournalEntry) -> Result<(), String> {
    lock(&state)?.store()?.reimport_sale(&entry).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn record_sale(state: State<'_, AppState>, entry: JournalEntry) -> Result<(), String> {
    lock(&state)?.store()?.record_sale(&entry).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn mark_printed(state: State<'_, AppState>, sale_id: String) -> Result<(), String> {
    lock(&state)?.store()?.mark_printed(&sale_id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn receipt_numbers(state: State<'_, AppState>) -> Result<Vec<i64>, String> {
    lock(&state)?.store()?.receipt_numbers().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn committed_not_printed(state: State<'_, AppState>) -> Result<Vec<String>, String> {
    lock(&state)?.store()?.committed_not_printed().map_err(|e| e.to_string())
}

/// Pre-update local backup: checkpoint the WAL, then copy the DB + journal into
/// a labelled backup folder. Returns the backup directory path.
#[tauri::command]
pub fn backup(state: State<'_, AppState>, label: String) -> Result<String, String> {
    let guard = lock(&state)?;
    let store = guard.store()?;
    store.checkpoint().map_err(|e| e.to_string())?;
    let dest = backup::backup(&guard.paths.db_path, &guard.paths.journal_dir, &label)
        .map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().into_owned())
}

/// Safe mode step 1: close the connection and move the corrupt store aside for
/// support (T40). Returns the preserved DB path.
#[tauri::command]
pub fn preserve_corrupt_store(state: State<'_, AppState>) -> Result<String, String> {
    let mut guard = lock(&state)?;
    // Drop the connection so Windows releases the file lock before the move.
    guard.store = None;
    let db_path = guard.paths.db_path.clone();
    let preserved = backup::preserve_corrupt_store(&db_path).map_err(|e| e.to_string())?;
    Ok(preserved.to_string_lossy().into_owned())
}

/// Safe mode step 2: start a fresh empty journal and reopen a fresh DB at the
/// (now vacant) store path so selling can continue.
#[tauri::command]
pub fn start_fresh_store(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = lock(&state)?;
    backup::start_fresh_journal(&guard.paths.journal_dir).map_err(|e| e.to_string())?;
    let store = Store::open(&guard.paths.db_path, &guard.paths.journal_dir)
        .map_err(|e| e.to_string())?;
    guard.store = Some(store);
    Ok(())
}

/// Check for an update on the device's release channel. Signature verification
/// against the bundled public key is enforced by the plugin; a tampered or
/// unsigned artifact is refused here (before download/install). Returns the new
/// version string when one is available.
#[tauri::command]
pub async fn check_update(app: AppHandle, channel: String) -> Result<Option<String>, String> {
    let update = updater::check(&app, &channel).await?;
    Ok(update.map(|u| u.version))
}

/// Take the pre-update backup, then download + install the update. The plugin
/// verifies the signature during download; an unsigned/tampered artifact errors
/// out and nothing is installed.
#[tauri::command]
pub async fn install_update(app: AppHandle, channel: String) -> Result<bool, String> {
    let update = match updater::check(&app, &channel).await? {
        Some(u) => u,
        None => return Ok(false),
    };
    // Pre-update local backup (ADR-0006) before touching the install.
    {
        let state: State<'_, AppState> = app.state();
        let label = format!("pre-update-{}", update.version);
        backup(state, label)?;
    }
    update
        .download_and_install(|_, _| {}, || {})
        .await
        .map_err(|e| e.to_string())?;
    Ok(true)
}
