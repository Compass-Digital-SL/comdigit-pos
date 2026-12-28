//! COMDIGIT POS desktop shell entry (T21b).
//!
//! Wires the Tauri runtime, the signature-verifying updater plugin, the durable
//! SQLite store + journal, and the command layer that backs the TypeScript
//! storage driver (`apps/pos/src/storage`). The store is opened at startup and
//! held in managed state; the startup self-check and safe-mode recovery are
//! orchestrated from the TypeScript side (`storage/self-check.ts`) over these
//! commands. The updater's public key is baked in from `tauri.conf.json` at
//! build time, so an unsigned or tampered artifact is refused (ADR-0015).

pub mod commands;
pub mod paths;
pub mod updater;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(|app| {
            let state = commands::init_state(app.handle())
                .map_err(|e| std::io::Error::new(std::io::ErrorKind::Other, e))?;
            app.manage(state);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::quick_check,
            commands::journal_sale_ids,
            commands::db_sale_ids,
            commands::read_journal_entry,
            commands::reimport_sale,
            commands::record_sale,
            commands::mark_printed,
            commands::receipt_numbers,
            commands::committed_not_printed,
            commands::backup,
            commands::preserve_corrupt_store,
            commands::start_fresh_store,
            commands::check_update,
            commands::install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running the COMDIGIT POS desktop shell");
}
