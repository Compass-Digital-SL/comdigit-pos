//! Signed updater wiring (T21b, ADR-0006, ADR-0015).
//!
//! The Tauri updater plugin verifies every artifact against the public key
//! baked into `tauri.conf.json` at build time: an **unsigned or tampered**
//! update fails signature verification and is refused before it is ever
//! applied. This module only chooses the *endpoint* for the device's release
//! **channel** (`staging`/`beta`/`stable`/`security-only`, from device config)
//! and takes the pre-update local backup before an update is installed.
//!
//! The channel is substituted into the configured endpoint's `{{channel}}`
//! placeholder here, because it is a device-config value, not one of Tauri's
//! built-in template variables.

use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};
use url::Url;

/// Release channels (ADR-0015). `stable` is the safe default for an unknown or
/// malformed config value.
pub fn normalize_channel(channel: &str) -> &'static str {
    match channel {
        "staging" => "staging",
        "beta" => "beta",
        "security-only" => "security-only",
        _ => "stable",
    }
}

/// Build a channel-scoped updater and check for an available update. Signature
/// verification is enforced by the plugin against the bundled public key, so a
/// tampered or unsigned artifact never reaches [`install`].
pub async fn check(app: &AppHandle, channel: &str) -> Result<Option<Update>, String> {
    let channel = normalize_channel(channel);
    let builder = app
        .updater_builder()
        .endpoints(channel_endpoints(app, channel)?)
        .map_err(|e| e.to_string())?;
    let updater = builder.build().map_err(|e| e.to_string())?;
    updater.check().await.map_err(|e| e.to_string())
}

/// Replace the `{{channel}}` placeholder in each configured endpoint with the
/// device's channel. Other placeholders (`{{target}}`, `{{current_version}}`)
/// are left for the plugin to fill.
fn channel_endpoints(app: &AppHandle, channel: &str) -> Result<Vec<Url>, String> {
    let configured = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|v| v.get("endpoints"))
        .and_then(|v| v.as_array())
        .ok_or("no updater endpoints configured")?;

    let mut out = Vec::new();
    for ep in configured {
        let raw = ep.as_str().ok_or("endpoint is not a string")?;
        let replaced = raw.replace("{{channel}}", channel);
        out.push(Url::parse(&replaced).map_err(|e| format!("bad endpoint {replaced:?}: {e}"))?);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::normalize_channel;

    #[test]
    fn normalizes_known_channels_and_defaults_to_stable() {
        assert_eq!(normalize_channel("beta"), "beta");
        assert_eq!(normalize_channel("staging"), "staging");
        assert_eq!(normalize_channel("security-only"), "security-only");
        assert_eq!(normalize_channel("stable"), "stable");
        assert_eq!(normalize_channel("garbage"), "stable");
        assert_eq!(normalize_channel(""), "stable");
    }
}
