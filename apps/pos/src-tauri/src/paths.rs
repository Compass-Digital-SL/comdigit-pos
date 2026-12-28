//! Store path resolution (T21b).
//!
//! Resolves the per-install data directory for the terminal's SQLite database
//! and its journal directory from Tauri's app-data dir, so every durability
//! file lives under one roof the installer and support tooling (T40) know.

use std::path::PathBuf;
use tauri::{AppHandle, Manager};

#[derive(Debug, Clone)]
pub struct StorePaths {
    pub db_path: PathBuf,
    pub journal_dir: PathBuf,
}

/// `<app_data>/store/pos.sqlite` and `<app_data>/store/journal/`.
pub fn resolve(app: &AppHandle) -> Result<StorePaths, String> {
    let root = app
        .path()
        .app_data_dir()
        .map_err(|e| format!("cannot resolve app data dir: {e}"))?
        .join("store");
    Ok(StorePaths {
        db_path: root.join("pos.sqlite"),
        journal_dir: root.join("journal"),
    })
}
