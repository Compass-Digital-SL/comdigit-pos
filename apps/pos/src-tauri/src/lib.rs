//! COMDIGIT POS desktop shell entry (T21) — **skeleton, finished in T21b**.
//!
//! Wires the Tauri runtime, the signed updater plugin, and the command layer
//! that backs the TypeScript storage driver (`apps/pos/src/storage`). Safe mode
//! (start without plugins/devices after a failed self-check) and the pre-update
//! backup are driven from here. The signature-verifying updater refuses an
//! unsigned or tampered artifact (ADR-0015); its public key is baked in from
//! `tauri.conf.json` at build time.

pub mod journal;
pub mod store;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .run(tauri::generate_context!())
        .expect("error while running the COMDIGIT POS desktop shell");
}
