mod ai;
mod commands;
mod config;
mod fsutil;
mod github;
mod google;
mod index;
mod library;
mod mcp;
mod mcp_http;
mod records;
mod state;
mod sync;
mod tools;
mod vault;
mod watcher;

use tauri::Manager;

/// Entry point for `kero --mcp`.
pub fn mcp_main() {
    mcp::serve_stdio();
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let handle = app.handle().clone();
            let st = state::AppState::init(&handle)?;
            app.manage(st);
            sync::start(handle.clone());
            mcp_http::start_from_config(&handle);

            // Open the data folder (if one is configured) without blocking the UI.
            std::thread::spawn(move || {
                if let Err(e) = commands::activate_vault(&handle) {
                    eprintln!("[kero] failed to open data folder: {e:#}");
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::set_data_dir,
            commands::set_google_client,
            commands::set_calendar_hidden,
            commands::set_ui_prefs,
            commands::template_read,
            commands::template_write,
            commands::template_default,
            commands::save_text_file,
            commands::journal_read,
            commands::journal_write,
            commands::journal_month,
            commands::journal_template,
            commands::journal_range,
            commands::weekly_read,
            commands::weekly_write,
            commands::weekly_template,
            commands::search,
            commands::list_conflicts,
            commands::read_conflict,
            commands::resolve_conflict,
            google::google_add_account,
            google::google_remove_account,
            google::calendar_list,
            google::calendar_events,
            google::calendar_create_event,
            library::library_list,
            library::library_import,
            library::library_create,
            library::library_update,
            library::library_bulk_update,
            library::library_delete,
            library::paper_attach_pdf,
            library::paper_pdf,
            library::paper_pdf_path,
            library::paper_annotations_read,
            library::paper_annotations_write,
            library::paper_notes_read,
            library::paper_notes_write,
            library::library_collections_read,
            library::library_collections_write,
            library::lookup_metadata,
            google::gmail::gmail_list,
            google::gmail::gmail_unread_counts,
            google::gmail::gmail_thread,
            google::gmail::gmail_modify,
            google::gmail::gmail_trash,
            google::gmail::gmail_send,
            google::gmail::gmail_save_attachment,
            records::records_list,
            records::record_save,
            records::record_delete,
            records::projects_list,
            records::project_save,
            records::project_delete,
            records::submission_files,
            records::submission_attach,
            records::submission_open_file,
            records::submission_remove_file,
            ai::ai_set_config,
            ai::ai_models,
            ai::ai_chat,
            ai::ai_cancel,
            ai::brief_data,
            ai::brief_read,
            ai::brief_write,
            ai::mcp_info,
            github::github_device_start,
            github::github_device_poll,
            github::github_set_token,
            github::github_disconnect,
            github::github_repos,
            github::github_create_repo,
            github::github_configure,
            sync::sync_now,
            sync::sync_status,
            mcp_http::mcp_remote_configure,
            mcp_http::mcp_remote_status,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Kero");
}
