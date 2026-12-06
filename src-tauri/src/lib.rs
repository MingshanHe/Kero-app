mod ai;
mod authweb;
mod cloud;
mod commands;
mod config;
mod connector;
#[macro_use]
mod crashlog;
mod feedback;
mod fsutil;
mod imgproc;
mod github;
mod google;
mod index;
mod llm;
#[cfg(mobile)]
mod ios_bridge;
mod kgraph;
mod library;
mod manuscripts;
mod license;
mod modules;
mod radar;
#[cfg(mobile)]
mod mobile;
mod records;
// 1.5 report
mod report;
mod social;
mod state;
mod storekit;
mod sync;
mod tools;
mod update;
mod vault;
mod watcher;
#[cfg(desktop)]
mod notewin;
#[cfg(desktop)]
mod pet;
mod pet_core;
mod plugins;
mod share;
#[cfg(desktop)]
mod widget;
mod workbench;

use tauri::Manager;

/// Kero's start-up. The desktop build and the iPhone build share the data,
/// sync, Google and license code; windows, the tray, the global shortcut, the
/// desktop overview and self-updates are desktop only.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    // One Kero at a time: opening it again brings up the window that is already running (two
    // copies used to write the same data folder and search index at once).
    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| widget::show_main(app)));
    let builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            let handle = app.handle().clone();
            crashlog::init(&handle);
            let st = state::AppState::init(&handle)?;
            app.manage(st);
            #[cfg(mobile)]
            mobile::init(&handle);
            license::init(&handle);
            sync::start(handle.clone());
            #[cfg(desktop)]
            {
                widget::init(&handle);
                pet::init(&handle);
                plugins::init(&handle);
                workbench::init_shortcut(&handle);
                connector::start(handle.clone());
                update::start(handle.clone());
                google::mailwatch::start(handle.clone());
            }

            // Open the data folder (if one is configured) without blocking the UI.
            std::thread::spawn(move || {
                if let Err(e) = commands::activate_vault(&handle) {
                    klog!("failed to open data folder: {e:#}");
                }
            });
            Ok(())
        });

    #[cfg(desktop)]
    let builder = builder
        .invoke_handler(tauri::generate_handler![
            commands::get_app_info,
            commands::set_data_dir,
            commands::set_google_client,
            commands::set_calendar_hidden,
            commands::set_ui_prefs,
            commands::print_page,
            commands::template_read,
            commands::template_write,
            commands::template_default,
            commands::save_text_file,
            commands::save_base64_file,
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
            google::google_reauth_account,
            google::google_account_status,
            google::calendar_list,
            google::calendar_events,
            google::calendar_create_event,
            google::calendar_patch_event,
            google::calendar_delete_event,
            google::calendar_create_calendar,
            // 1.5 shared Drive folder
            google::drive::google_drive_grant,
            google::drive::drive_folder_create,
            google::drive::drive_folder_get,
            google::drive::drive_list,
            google::drive::drive_create,
            google::drive::drive_upload,
            google::drive::drive_rename,
            google::drive::drive_trash,
            google::drive::drive_permissions,
            google::drive::drive_invite,
            google::drive::drive_set_role,
            google::drive::drive_unshare,
            library::library_list,
            library::library_import,
            library::library_create,
            library::library_update,
            library::library_bulk_update,
            library::library_delete,
            library::paper_attach_pdf,
            library::paper_pdf,
            library::paper_pdf_path,
            library::library_pdf_fetch,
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
            google::gmail::gmail_signature,
            google::gmail::gmail_save_attachment,
            google::gmail::gmail_attachment_to_asset,
            google::mailwatch::mail_set_prefs,
            google::mailwatch::mail_view_active,
            records::records_list,
            records::record_save,
            records::record_patch,
            records::overview,
            records::record_delete,
            records::projects_list,
            records::project_save,
            records::project_delete,
            records::project_notes_read,
            records::project_notes_write,
            // 1.5 report
            report::report_read,
            report::report_write,
            report::report_delete,
            github::github_get,
            github::github_connected,
            kgraph::graph_data,
            kgraph::graph_mentions,
            kgraph::graph_link_mention,
            workbench::asset_write,
            workbench::asset_import,
            workbench::asset_import_image,
            workbench::asset_write_image,
            workbench::file_import,
            workbench::asset_bytes,
            workbench::asset_trash,
            workbench::open_data_file,
            workbench::file_read_base64,
            workbench::paper_backlinks,
            workbench::data_read,
            workbench::data_write,
            modules::module_data_size,
            modules::module_delete_data,
            modules::module_trash_list,
            modules::module_restore,
            plugins::plugins_list,
            plugins::plugin_file,
            plugins::plugin_install_file,
            plugins::plugin_uninstall,
            plugins::plugin_set_state,
            plugins::plugin_storage_read,
            plugins::plugin_storage_write,
            plugins::plugin_fetch,
            plugins::plugin_secret_get,
            plugins::plugin_secret_set,
            plugins::plugin_dev_add,
            plugins::plugin_dev_remove,
            plugins::plugin_index_fetch,
            plugins::plugin_install_github,
            plugins::plugin_scaffold,
            plugins::plugin_heartbeat,
            plugins::plugin_take_safe_flag,
            plugins::plugin_save_files,
            share::share_file,
            share::share_text,
            social::social_status,
            social::social_login_start,
            social::social_login_poll,
            social::social_logout,
            social::social_forget,
            social::social_api,
            social::social_plaza_file,
            social::social_public_key,
            social::social_seal,
            social::social_open,
            workbench::data_append,
            workbench::cache_read,
            workbench::cache_write,
            workbench::research_fetch,
            workbench::research_feed,
            workbench::research_post,
            radar::radar_set_config,
            radar::radar_keys,
            radar::radar_key_set,
            radar::radar_ai,
            radar::radar_embed,
            radar::radar_prune,
            radar::paper_fetch_arxiv_pdf,
            workbench::conf_deadlines_fetch,
            workbench::notify,
            workbench::tray_status,
            workbench::audio_list,
            workbench::focus_sounds_dir,
            workbench::focus_sound_import,
            workbench::focus_sound_cached,
            records::submission_files,
            records::submission_attach,
            records::submission_open_file,
            records::submission_remove_file,
            manuscripts::manuscript_inspect,
            manuscripts::manuscript_import,
            manuscripts::manuscript_import_github,
            manuscripts::manuscript_version_delete,
            manuscripts::manuscript_disk_usage,
            manuscripts::manuscript_zip_list,
            manuscripts::manuscript_zip_read,
            manuscripts::manuscript_source_texts,
            manuscripts::manuscript_path_status,
            connector::connector_status,
            connector::connector_export_extension,
            connector::connector_extension_version,
            ai::ai_set_config,
            ai::ai_models,
            ai::ai_chat,
            ai::ai_cancel,
            ai::brief_data,
            ai::brief_read,
            ai::brief_write,
            github::github_login,
            github::github_find_data_repo,
            github::github_device_start,
            github::github_device_open,
            github::github_device_poll,
            github::github_set_token,
            github::github_disconnect,
            github::github_repos,
            github::github_create_repo,
            github::github_configure,
            sync::sync_now,
            sync::sync_status,
            // 1.5 sync safeguards
            sync::sync_resolve,
            cloud::cloud_connect,
            cloud::cloud_disconnect,
            cloud::sync_settings,
            cloud::cloud_web_url,
            widget::widget_set_enabled,
            widget::widget_configure,
            widget::widget_save_layout,
            widget::widget_save_bounds,
            widget::widget_edit,
            widget::widget_open_main,
            pet::pet_hit_rects,
            pet::pet_configure,
            pet::pet_save_position,
            pet::pet_hide_for,
            pet_core::pet_activity,
            notewin::open_note_window,
            notewin::note_window_pin,
            workbench::journal_append,
            workbench::task_set_done,
            license::license_activate,
            license::license_activate_google,
            license::license_refresh,
            license::license_deactivate,
            license::license_status,
            license::store_product,
            license::store_purchase,
            license::store_restore,
            license::store_manage,
            crashlog::diag_pending_crash,
            crashlog::diag_ack_crash,
            crashlog::diag_report,
            crashlog::diag_log_dir,
            crashlog::diag_log,
            crashlog::diag_uptime,
            update::update_check,
            update::update_status,
            update::update_install,
            update::update_prefs,
            feedback::feedback_diagnostics,
            feedback::feedback_send,
            feedback::feedback_issue_url,
        ])
        .on_window_event(|window, event| {
            // With the desktop overview on, closing the main window only hides it;
            // Kero keeps running in the menu bar / tray.
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "main" && widget::keep_in_background(window.app_handle()) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        });

    #[cfg(mobile)]
    let builder = builder.invoke_handler(tauri::generate_handler![
        commands::get_app_info,
        commands::set_data_dir,
        commands::set_google_client,
        commands::set_calendar_hidden,
        commands::set_ui_prefs,
        commands::template_read,
        commands::template_write,
        commands::template_default,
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
        google::google_reauth_account,
        google::google_account_status,
        google::calendar_list,
        google::calendar_events,
        google::calendar_create_event,
        google::calendar_patch_event,
        google::calendar_delete_event,
        google::calendar_create_calendar,
        // 1.5 shared Drive folder
        google::drive::google_drive_grant,
        google::drive::drive_folder_create,
        google::drive::drive_folder_get,
        google::drive::drive_list,
        google::drive::drive_create,
        google::drive::drive_upload,
        google::drive::drive_rename,
        google::drive::drive_trash,
        google::drive::drive_permissions,
        google::drive::drive_invite,
        google::drive::drive_set_role,
        google::drive::drive_unshare,
        library::library_list,
        library::library_create,
        library::library_update,
        library::library_bulk_update,
        library::library_delete,
        library::paper_pdf,
        library::paper_pdf_path,
        library::library_pdf_fetch,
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
        google::gmail::gmail_signature,
        google::gmail::gmail_save_attachment,
        google::gmail::gmail_attachment_to_asset,
        google::mailwatch::mail_set_prefs,
        google::mailwatch::mail_view_active,
        records::records_list,
        records::record_save,
        records::record_patch,
        records::overview,
        records::record_delete,
        records::projects_list,
        records::project_save,
        records::project_delete,
        records::project_notes_read,
        records::project_notes_write,
        // 1.5 report
        report::report_read,
        report::report_write,
        report::report_delete,
        records::submission_files,
        records::submission_remove_file,
        github::github_get,
        github::github_connected,
        kgraph::graph_data,
        kgraph::graph_mentions,
        kgraph::graph_link_mention,
        modules::module_data_size,
        modules::module_delete_data,
        modules::module_trash_list,
        modules::module_restore,
        plugins::plugins_list,
        plugins::plugin_file,
        plugins::plugin_uninstall,
        plugins::plugin_set_state,
        plugins::plugin_storage_read,
        plugins::plugin_storage_write,
        plugins::plugin_fetch,
        plugins::plugin_secret_get,
        plugins::plugin_secret_set,
        plugins::plugin_index_fetch,
        plugins::plugin_install_github,
        plugins::plugin_heartbeat,
        plugins::plugin_take_safe_flag,
        plugins::plugin_save_files,
        share::share_file,
        share::share_text,
        pet_core::pet_activity,
        social::social_status,
        social::social_login_start,
        social::social_login_poll,
        social::social_logout,
        social::social_forget,
        social::social_api,
        social::social_plaza_file,
        social::social_public_key,
        social::social_seal,
        social::social_open,
        workbench::asset_write,
        workbench::asset_write_image,
        workbench::asset_bytes,
        workbench::asset_trash,
        workbench::file_read_base64,
        workbench::paper_backlinks,
        workbench::data_read,
        workbench::data_write,
        workbench::data_append,
        workbench::cache_read,
        workbench::cache_write,
        workbench::research_fetch,
        workbench::research_feed,
        workbench::research_post,
        radar::radar_set_config,
        radar::radar_keys,
        radar::radar_key_set,
        radar::radar_ai,
        radar::radar_embed,
        radar::radar_prune,
        radar::paper_fetch_arxiv_pdf,
        workbench::conf_deadlines_fetch,
        workbench::notify,
        ai::ai_set_config,
        ai::ai_models,
        ai::ai_chat,
        ai::ai_cancel,
        ai::brief_data,
        ai::brief_read,
        ai::brief_write,
        github::github_login,
        github::github_find_data_repo,
        github::github_device_start,
        github::github_device_open,
        github::github_device_poll,
        github::github_set_token,
        github::github_disconnect,
        github::github_repos,
        github::github_create_repo,
        github::github_configure,
        sync::sync_now,
        sync::sync_status,
        // 1.5 sync safeguards
        sync::sync_resolve,
        cloud::cloud_connect,
        cloud::cloud_disconnect,
        cloud::sync_settings,
        cloud::cloud_web_url,
        workbench::journal_append,
        workbench::task_set_done,
        license::license_activate,
        license::license_activate_google,
        license::license_refresh,
        license::license_deactivate,
        license::license_status,
        license::store_product,
        license::store_purchase,
        license::store_restore,
        license::store_manage,
        crashlog::diag_pending_crash,
        crashlog::diag_ack_crash,
        crashlog::diag_report,
        crashlog::diag_log_dir,
        crashlog::diag_log,
        crashlog::diag_uptime,
        feedback::feedback_diagnostics,
        feedback::feedback_send,
        feedback::feedback_issue_url,
        mobile::mobile_notify_permission,
        mobile::mobile_schedule,
        mobile::mobile_widget,
        // 1.5 widgets: what was tapped on the home-screen widgets
        mobile::mobile_widget_actions,
        mobile::mobile_install_expiry,
        mobile::mobile_launch_sample,
    ]);

    builder
        .build(tauri::generate_context!())
        .expect("error while building Kero")
        .run(|app, event| {
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Reopen { .. } = event {
                widget::show_main(app);
            }
            if let tauri::RunEvent::Exit = event {
                crashlog::clean_exit();
            }
            let _ = (app, event);
        });
}
