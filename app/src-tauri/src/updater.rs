//! In-app updates via `tauri-plugin-updater`. Disabled when no public key is
//! configured in `tauri.conf.json` (`plugins.updater.pubkey`), e.g. dev builds or
//! forks without a signing key.

use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_updater::UpdaterExt;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdaterStatus {
    pub enabled: bool,
    pub current_version: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateInfo {
    pub version: String,
    pub current_version: String,
    pub notes: Option<String>,
    pub date: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct UpdateProgress {
    downloaded: u64,
    total: Option<u64>,
}

fn enabled(app: &AppHandle) -> bool {
    app.config().plugins.0.get("updater")
        .and_then(|v| v.get("pubkey"))
        .and_then(|v| v.as_str())
        .is_some_and(|k| !k.trim().is_empty())
}

#[tauri::command]
pub fn updater_status(app: AppHandle) -> UpdaterStatus {
    UpdaterStatus { enabled: enabled(&app), current_version: app.package_info().version.to_string() }
}

#[tauri::command]
pub async fn check_update(app: AppHandle) -> Result<Option<UpdateInfo>, String> {
    if !enabled(&app) {
        return Err("Updates are not configured for this build".into());
    }
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?;
    Ok(update.map(|u| UpdateInfo {
        version: u.version.clone(),
        current_version: u.current_version.clone(),
        notes: u.body.clone(),
        date: u.date.map(|d| d.to_string()),
    }))
}

/// Download, verify and install the pending update, then restart the app.
/// Emits `update-progress` events while downloading.
#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    if !enabled(&app) {
        return Err("Updates are not configured for this build".into());
    }
    let update = app.updater().map_err(|e| e.to_string())?.check().await.map_err(|e| e.to_string())?
        .ok_or("No update available")?;
    let mut downloaded: u64 = 0;
    let emitter = app.clone();
    update.download_and_install(
        |chunk, total| {
            downloaded += chunk as u64;
            let _ = emitter.emit("update-progress", UpdateProgress { downloaded, total });
        },
        || tracing::info!("Update downloaded"),
    ).await.map_err(|e| e.to_string())?;
    tracing::info!("Update installed, restarting");
    app.restart();
}
