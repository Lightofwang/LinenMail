mod carddav;
mod commands;
mod crypto;
mod db;
mod mail_protocol;
mod models;

use commands::AppState;
use db::Database;
use std::sync::{Arc, Mutex};
use tauri::Manager;

#[cfg(desktop)]
use chrono::Local;
#[cfg(desktop)]
use commands::run_sync_all_internal;
#[cfg(desktop)]
use mail_protocol::send_email_blocking;
#[cfg(desktop)]
use models::SendEmailPayload;
#[cfg(desktop)]
use std::time::{Duration, Instant};
#[cfg(desktop)]
use tauri::menu::{Menu, MenuItem};
#[cfg(desktop)]
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
#[cfg(desktop)]
use tauri::{Emitter, WindowEvent};
#[cfg(desktop)]
use tauri_plugin_dialog::{DialogExt, MessageDialogKind};

fn write_startup_log(dir_hint: Option<&std::path::Path>, level: &str, message: &str) {
    use std::io::Write;
    let ts = chrono::Local::now().format("%Y-%m-%d %H:%M:%S");
    let mut targets: Vec<std::path::PathBuf> = Vec::new();
    if let Some(dir) = dir_hint {
        targets.push(dir.join("linenmail-startup.log"));
    }
    targets.push(std::env::temp_dir().join("linenmail-startup.log"));

    for path in targets {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(mut f) = std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(&path)
        {
            let _ = writeln!(f, "[{}] [{}] {}", ts, level, message);
            break;
        }
    }
}

#[cfg(desktop)]
fn setup_desktop_tray(app: &tauri::App) -> Result<(), Box<dyn std::error::Error>> {
    let open_item = MenuItem::with_id(app, "open", "打开素笺 LinenMail", true, None::<&str>)?;
    let sync_item = MenuItem::with_id(app, "sync", "立即同步全部邮箱", true, None::<&str>)?;
    let compose_item = MenuItem::with_id(app, "compose", "撰写新邮件", true, None::<&str>)?;
    let quit_item = MenuItem::with_id(app, "quit", "退出程序", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open_item, &sync_item, &compose_item, &quit_item])?;

    let mut tray_builder = TrayIconBuilder::with_id("linenmail-tray")
        .menu(&menu)
        .tooltip("素笺 LinenMail · 本地邮件引擎运行中")
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
            }
            "compose" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
                let _ = app.emit("linenmail://tray-compose", ());
            }
            "sync" => {
                let handle = app.clone();
                let state = app.state::<AppState>();
                let db = Arc::clone(&state.db);
                tauri::async_runtime::spawn(async move {
                    let _ = run_sync_all_internal(&handle, db, true).await;
                });
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        tray_builder = tray_builder.icon(icon.clone());
    }
    let _tray = tray_builder.build(app)?;
    Ok(())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    // Capture any unexpected Rust panic into a local diagnostic log before aborting
    std::panic::set_hook(Box::new(|info| {
        write_startup_log(None, "PANIC", &format!("{}", info));
    }));

    // Install pure-Rust ring crypto provider once for rustls (IMAP/SMTP/HTTPS on Windows, macOS, Android)
    let _ = rustls::crypto::ring::default_provider().install_default();

    let builder = tauri::Builder::default().plugin(tauri_plugin_notification::init());

    #[cfg(desktop)]
    let builder = builder.plugin(tauri_plugin_dialog::init());

    let builder = builder.setup(move |app| {
        let mut candidate_dirs: Vec<std::path::PathBuf> = Vec::new();
        if let Ok(d) = app.path().app_data_dir() {
            candidate_dirs.push(d);
        }
        if let Ok(d) = app.path().app_local_data_dir() {
            candidate_dirs.push(d);
        }
        if let Ok(d) = app.path().app_cache_dir() {
            candidate_dirs.push(d);
        }

        let first_hint = candidate_dirs.first().cloned();
        let database = match Database::initialize_with_dirs(candidate_dirs) {
            Ok(db) => db,
            Err(e) => {
                let detail = format!("本地数据库初始化失败：{}", e);
                write_startup_log(first_hint.as_deref(), "FATAL", &detail);
                #[cfg(desktop)]
                {
                    let log_hint = first_hint
                        .as_ref()
                        .map(|d| d.join("linenmail-startup.log").to_string_lossy().to_string())
                        .unwrap_or_else(|| {
                            std::env::temp_dir()
                                .join("linenmail-startup.log")
                                .to_string_lossy()
                                .to_string()
                        });
                    app.dialog()
                        .message(format!(
                            "{}\n\n如果后台托盘中已有素笺在运行，请先右键托盘退出后重试。\n详细日志：{}",
                            detail, log_hint
                        ))
                        .title("素笺 LinenMail 启动失败")
                        .kind(MessageDialogKind::Error)
                        .blocking_show();
                }
                return Err(detail.into());
            }
        };

        let db_data_dir = database.data_dir.clone();
        let db_arc = Arc::new(Mutex::new(database));
        app.manage(AppState {
            db: Arc::clone(&db_arc),
        });

        #[cfg(desktop)]
        {
            // Non-fatal desktop tray initialization: if Shell tray is busy/unavailable, still open window
            if let Err(err) = setup_desktop_tray(app) {
                write_startup_log(
                    Some(&db_data_dir),
                    "WARN",
                    &format!("Desktop tray setup skipped: {}", err),
                );
            }

            if let Some(win) = app.get_webview_window("main") {
                let _ = win.show();
                let _ = win.unminimize();
                let _ = win.set_focus();
            }

            let db_for_bg = Arc::clone(&db_arc);

            // Background scheduler: periodic IMAP sync + scheduled email dispatch (desktop only;
            // mobile uses foreground-triggered incremental sync to preserve battery).
            let bg_handle = app.handle().clone();
            tauri::async_runtime::spawn(async move {
                let mut last_sync = Instant::now();
                loop {
                    tokio::time::sleep(Duration::from_secs(30)).await;

                    // 1. Dispatch due scheduled emails
                    let due_items = {
                        let now_ms = Local::now().timestamp_millis();
                        db_for_bg
                            .lock()
                            .ok()
                            .and_then(|db| db.list_due_scheduled_emails(now_ms).ok())
                            .unwrap_or_default()
                    };

                    for item in due_items {
                        let db_send = Arc::clone(&db_for_bg);
                        let payload = SendEmailPayload {
                            account_id: item.account_id.clone(),
                            recipients: item.recipients.clone(),
                            cc: item.cc.clone(),
                            subject: item.subject.clone(),
                            body: item.body.clone(),
                            attachments: item.attachments.clone(),
                        };
                        let send_res = tokio::task::spawn_blocking(move || {
                            send_email_blocking(&db_send, &payload)
                        })
                        .await;
                        if let Ok(Ok(_)) = send_res {
                            if let Ok(db) = db_for_bg.lock() {
                                let _ = db.mark_scheduled_status(&item.id, "sent");
                            }
                            let _ = bg_handle.emit("linenmail://scheduled-sent", &item.id);
                        }
                    }

                    // 2. Check sync frequency and perform incremental background sync
                    let freq = db_for_bg
                        .lock()
                        .ok()
                        .and_then(|db| db.get_system_settings().ok())
                        .map(|s| s.sync_frequency)
                        .unwrap_or_else(|| "每 5 分钟".into());

                    let interval_secs = match freq.as_str() {
                        "实时推送" => Some(60u64),
                        "每 5 分钟" => Some(300u64),
                        "每 15 分钟" => Some(900u64),
                        _ => None,
                    };

                    if let Some(secs) = interval_secs {
                        if last_sync.elapsed() >= Duration::from_secs(secs) {
                            last_sync = Instant::now();
                            let _ =
                                run_sync_all_internal(&bg_handle, Arc::clone(&db_for_bg), true)
                                    .await;
                        }
                    }
                }
            });
        }

        #[cfg(not(desktop))]
        let _ = db_data_dir;

        Ok(())
    });

    #[cfg(desktop)]
    let builder = builder.on_window_event(|window, event| {
        if let WindowEvent::CloseRequested { api, .. } = event {
            let minimize = window
                .try_state::<AppState>()
                .and_then(|state| state.db.lock().ok().and_then(|db| db.get_system_settings().ok()))
                .map(|s| s.minimize_to_tray)
                .unwrap_or(true);
            if minimize {
                api.prevent_close();
                let _ = window.hide();
            }
        }
    });

    if let Err(err) = builder
        .invoke_handler(tauri::generate_handler![
            commands::get_workspace,
            commands::search_emails,
            commands::test_account_connection,
            commands::save_account,
            commands::set_default_account,
            commands::delete_account,
            commands::sync_all_accounts,
            commands::load_older_emails,
            commands::send_email,
            commands::schedule_email,
            commands::cancel_scheduled_email,
            commands::save_draft,
            commands::delete_draft,
            commands::update_email_flags,
            commands::delete_email,
            commands::permanent_delete_email,
            commands::empty_trash,
            commands::pick_attachment_files,
            commands::read_attachment_paths,
            commands::download_attachment,
            commands::get_attachment_base64,
            commands::get_cache_stats,
            commands::clear_attachment_cache,
            commands::save_filter_rule,
            commands::run_filter_rule,
            commands::toggle_filter_rule,
            commands::delete_filter_rule,
            commands::save_smart_folder,
            commands::toggle_smart_folder,
            commands::delete_smart_folder,
            commands::save_label,
            commands::delete_label,
            commands::save_llm_profile,
            commands::activate_llm_profile,
            commands::invoke_llm_chat,
            commands::get_email_translation,
            commands::save_email_translation,
            commands::save_user_profile,
            commands::save_system_settings,
            commands::toggle_contact_star,
            commands::send_test_notification,
            commands::get_carddav_config,
            commands::sync_carddav_contacts,
            commands::import_contacts_file,
            commands::import_contacts_text,
            commands::refresh_imap_folders,
            commands::sync_imap_folder,
            commands::create_imap_folder,
            commands::move_email_to_folder,
            commands::fetch_email_html,
        ])
        .run(tauri::generate_context!())
    {
        write_startup_log(
            None,
            "FATAL_RUN",
            &format!("Tauri application failed to run: {:?}", err),
        );
    }
}
