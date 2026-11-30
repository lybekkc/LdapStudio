mod commands;
mod secrets;
mod state;
mod updater;

use state::AppState;
use tauri::Manager;
use commands::*;
use updater::{updater_status, check_update, install_update};

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env()
                .unwrap_or_else(|_| "ldap_studio_app=debug,ldap_core=debug".into()),
        )
        .init();

    tauri::Builder::default()
        .plugin(tauri_plugin_store::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(AppState::new())
        .on_window_event(|window, event| {
            if let tauri::WindowEvent::Destroyed = event {
                let app = window.app_handle().clone();
                let label = window.label().to_string();
                tauri::async_runtime::spawn(async move {
                    app.state::<AppState>().remove_session(&label).await;
                });
            }
        })
        .invoke_handler(tauri::generate_handler![
            connect, disconnect, ping, platform_capabilities, open_new_window, set_active_base_dn,
            list_children, list_children_more, get_entry, set_page_size,
            search_page, search_next_page, cancel_search, quick_search,
            get_schema, fetch_remote_schema, fetch_remote_entry,
            modify_entry, password_modify, read_subtree, read_subtree_entries, apply_batch, delete_entry, add_entry, analyze_siblings, rename_entry,
            save_profile, list_profiles, delete_profile,
            store_profile_password, delete_profile_password,
            modify_schema_entry, apply_schema_change_remote,
            export_ldif, export_entries, import_ldif,
            updater_status, check_update, install_update,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LDAP Studio");
}
