use crate::carddav::{parse_csv_contacts, parse_vcards, sync_carddav_contacts_async};
use crate::crypto;
use crate::db::{format_bytes, sanitize_filename, ConfigBackupPayload, Database};
use crate::mail_protocol::{
    create_imap_folder_blocking, expunge_email_from_imap_blocking, expunge_emails_batch_blocking,
    fetch_email_html_blocking, load_older_emails_blocking, move_email_to_folder_blocking,
    move_emails_to_folder_batch_blocking, refetch_attachment_blocking,
    refresh_imap_folders_blocking, send_email_blocking, sync_account_blocking,
    sync_flag_to_imap_blocking, sync_imap_folder_blocking, test_connection_blocking,
};
use crate::models::*;
use crate::updater;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Local;
use std::fs;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use uuid::Uuid;

pub struct AppState {
    pub db: Arc<Mutex<Database>>,
    pub toast_queue: Arc<Mutex<Vec<FilterToastItem>>>,
    pub active_download_cancel: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    pub last_update_check: Arc<Mutex<Option<UpdateCheckResult>>>,
    pub last_downloaded_update: Arc<Mutex<Option<UpdateDownloadResult>>>,
}

struct ActiveDownloadGuard {
    slot: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    token: Arc<AtomicBool>,
}

impl Drop for ActiveDownloadGuard {
    fn drop(&mut self) {
        if let Ok(mut guard) = self.slot.lock() {
            if guard
                .as_ref()
                .map(|cur| Arc::ptr_eq(cur, &self.token))
                .unwrap_or(false)
            {
                *guard = None;
            }
        }
    }
}

#[tauri::command]
pub fn get_workspace(state: State<'_, AppState>) -> Result<WorkspaceSnapshot, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.get_workspace_snapshot()
}

#[tauri::command]
pub fn search_emails(
    state: State<'_, AppState>,
    query: String,
    account_id: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<EmailItem>, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    let capped = limit.unwrap_or(200).clamp(1, 500);
    db.search_emails(&query, account_id.as_deref(), capped)
}

#[tauri::command]
pub async fn test_account_connection(
    input: TestConnectionInput,
) -> Result<TestConnectionResult, String> {
    tokio::task::spawn_blocking(move || test_connection_blocking(&input))
        .await
        .map_err(|e| format!("连接测试任务中断: {}", e))
}

#[tauri::command]
pub fn save_account(
    state: State<'_, AppState>,
    input: AccountConfigInput,
) -> Result<ConnectedAccount, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.save_account(&input)
}

#[tauri::command]
pub fn set_default_account(state: State<'_, AppState>, account_id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.set_default_account(&account_id)
}

#[tauri::command]
pub fn delete_account(state: State<'_, AppState>, account_id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.delete_account(&account_id)
}

#[tauri::command]
pub async fn sync_all_accounts(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SyncSummary, String> {
    let db_arc = Arc::clone(&state.db);
    let summary = run_sync_all_internal(&app, db_arc, true).await?;
    Ok(summary)
}

#[tauri::command]
pub async fn load_older_emails(
    state: State<'_, AppState>,
    batch_size: Option<usize>,
    folder_key: Option<String>,
    account_id: Option<String>,
) -> Result<LoadOlderResult, String> {
    let limit = batch_size.unwrap_or(50).clamp(10, 100);
    let target_key = folder_key
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "inbox".to_string());
    let scoped_account_id = account_id
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());

    if target_key != "inbox" {
        if matches!(
            target_key.as_str(),
            "sent" | "trash" | "junk" | "archive" | "drafts"
        ) {
            let folder_accounts = {
                let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
                let folders = db.list_imap_folders_by_kind(&target_key)?;
                let mut pairs = Vec::new();
                for f in folders {
                    if let Some(ref aid) = scoped_account_id {
                        if &f.account_id != aid {
                            continue;
                        }
                    }
                    if let Some(acc) = db.get_account_with_secret(Some(&f.account_id))? {
                        if acc.account.has_credentials {
                            pairs.push((acc, f));
                        }
                    }
                }
                pairs
            };
            let db_for_task = Arc::clone(&state.db);
            return tokio::task::spawn_blocking(move || -> Result<LoadOlderResult, String> {
                let mut total_fetched = 0usize;
                let mut any_more = false;
                let mut errors = Vec::new();
                for (acc, folder) in folder_accounts {
                    match load_older_emails_blocking(
                        &db_for_task,
                        &acc,
                        limit,
                        &folder.folder_key,
                        &folder.raw_name,
                    ) {
                        Ok((fetched, has_more)) => {
                            total_fetched += fetched;
                            if has_more {
                                any_more = true;
                            }
                        }
                        Err(err) => errors.push(err),
                    }
                }
                Ok(LoadOlderResult {
                    fetched_count: total_fetched,
                    has_more: any_more,
                    errors,
                })
            })
            .await
            .map_err(|e| format!("加载历史邮件任务中断: {}", e))?;
        }

        let (acc_opt, folder_opt) = {
            let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let folder = db.get_imap_folder(&target_key)?;
            let acc = match &folder {
                Some(f) => db.get_account_with_secret(Some(&f.account_id))?,
                None => None,
            };
            (acc, folder)
        };
        let (Some(acc), Some(folder)) = (acc_opt, folder_opt) else {
            return Ok(LoadOlderResult {
                fetched_count: 0,
                has_more: false,
                errors: vec![],
            });
        };
        let db_for_task = Arc::clone(&state.db);
        let (fetched_count, has_more) = tokio::task::spawn_blocking(move || {
            load_older_emails_blocking(&db_for_task, &acc, limit, &folder.folder_key, &folder.raw_name)
        })
        .await
        .map_err(|e| format!("加载历史邮件任务中断: {}", e))??;

        return Ok(LoadOlderResult {
            fetched_count,
            has_more,
            errors: vec![],
        });
    }

    let accounts = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.list_accounts_with_secrets()?
    };

    let db_for_task = Arc::clone(&state.db);

    let (fetched_count, has_more, errors) = tokio::task::spawn_blocking(move || {
        let mut total_fetched = 0usize;
        let mut any_has_more = false;
        let mut errs = Vec::new();

        for acc in accounts {
            if !acc.account.has_credentials {
                continue;
            }
            if let Some(ref aid) = scoped_account_id {
                if &acc.account.id != aid {
                    continue;
                }
            }
            match load_older_emails_blocking(&db_for_task, &acc, limit, "inbox", "INBOX") {
                Ok((cnt, more)) => {
                    total_fetched += cnt;
                    if more {
                        any_has_more = true;
                    }
                }
                Err(e) => errs.push(format!("{}: {}", acc.account.email, e)),
            }
        }
        (total_fetched, any_has_more, errs)
    })
    .await
    .map_err(|e| format!("加载历史邮件任务中断: {}", e))?;

    Ok(LoadOlderResult {
        fetched_count,
        has_more,
        errors,
    })
}

#[tauri::command]
pub async fn refresh_imap_folders(
    state: State<'_, AppState>,
) -> Result<Vec<ImapFolderItem>, String> {
    let accounts = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.list_accounts_with_secrets()?
    };
    let db_for_task = Arc::clone(&state.db);

    tokio::task::spawn_blocking(move || -> Result<Vec<ImapFolderItem>, String> {
        for acc in accounts {
            if !acc.account.has_credentials {
                continue;
            }
            let _ = refresh_imap_folders_blocking(&db_for_task, &acc);
        }
        let db = db_for_task.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.list_imap_folders()
    })
    .await
    .map_err(|e| format!("刷新文件夹列表任务中断: {}", e))?
}

#[tauri::command]
pub async fn sync_imap_folder(
    state: State<'_, AppState>,
    folder_id: String,
) -> Result<usize, String> {
    let (acc, folder) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let folder = db
            .get_imap_folder(&folder_id)?
            .ok_or_else(|| "未找到对应的邮箱文件夹".to_string())?;
        let acc = db
            .get_account_with_secret(Some(&folder.account_id))?
            .ok_or_else(|| "未找到该文件夹所属的邮箱账户".to_string())?;
        (acc, folder)
    };
    let db_for_task = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || sync_imap_folder_blocking(&db_for_task, &acc, &folder))
        .await
        .map_err(|e| format!("同步文件夹任务中断: {}", e))?
}

#[tauri::command]
pub async fn create_imap_folder(
    state: State<'_, AppState>,
    folder_name: String,
    account_id: Option<String>,
) -> Result<ImapFolderItem, String> {
    let acc = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.get_account_with_secret(account_id.as_deref())?
            .ok_or_else(|| "请先连接一个邮箱账户后再新建文件夹".to_string())?
    };
    let db_for_task = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        create_imap_folder_blocking(&db_for_task, &acc, &folder_name)
    })
    .await
    .map_err(|e| format!("创建文件夹任务中断: {}", e))?
}

#[tauri::command]
pub async fn move_email_to_folder(
    state: State<'_, AppState>,
    email_id: String,
    target_folder_key: String,
) -> Result<(), String> {
    let (remote_info, target_mailbox_opt, stored_folder_key, is_archive) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let remote_ref = db.get_email_remote_ref(&email_id)?;
        let account_id_opt = remote_ref.as_ref().map(|(aid, _, _)| aid.clone()).or_else(|| {
            db.get_email_folder_and_account(&email_id)
                .ok()
                .flatten()
                .and_then(|(aid, _)| aid)
        });

        let (target_mbx, resolved_key) = if target_folder_key == "inbox" {
            (Some("INBOX".to_string()), "inbox".to_string())
        } else if matches!(
            target_folder_key.as_str(),
            "trash" | "junk" | "archive" | "sent"
        ) {
            if let Some(ref aid) = account_id_opt {
                if let Some(f) = db.get_imap_folder_by_kind(aid, &target_folder_key)? {
                    (Some(f.raw_name), f.folder_key)
                } else {
                    (None, target_folder_key.clone())
                }
            } else {
                (None, target_folder_key.clone())
            }
        } else if target_folder_key.starts_with("imap:") {
            let mbx = db.get_imap_folder(&target_folder_key)?.map(|f| f.raw_name);
            (mbx, target_folder_key.clone())
        } else {
            (None, target_folder_key.clone())
        };

        let acc = match &remote_ref {
            Some((aid, _, _)) => db.get_account_with_secret(Some(aid))?,
            None => None,
        };
        ((remote_ref, acc), target_mbx, resolved_key, target_folder_key == "archive")
    };

    if let ((Some((_, uid, source_mailbox)), Some(acc)), Some(target_mailbox)) =
        (remote_info, target_mailbox_opt)
    {
        if acc.account.has_credentials {
            tokio::task::spawn_blocking(move || {
                move_email_to_folder_blocking(&acc, &source_mailbox, uid, &target_mailbox)
            })
            .await
            .map_err(|e| format!("移动远端邮件任务中断: {}", e))??;
        }
    }

    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.move_email_folder(&email_id, &stored_folder_key, is_archive)
}

fn sync_mutex() -> &'static tokio::sync::Mutex<()> {
    static LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

pub async fn run_sync_all_internal(
    app: &AppHandle,
    db_arc: Arc<Mutex<Database>>,
    emit_event: bool,
) -> Result<SyncSummary, String> {
    let _sync_guard = sync_mutex().lock().await;

    let accounts = {
        let db = db_arc.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.list_accounts_with_secrets()?
    };

    let (notify_enabled, quiet_night) = {
        let db = db_arc.lock().map_err(|_| "数据库锁异常".to_string())?;
        let settings = db.get_system_settings()?;
        let profile = db.get_user_profile()?;
        (settings.desktop_notifications, profile.quiet_night_mode)
    };

    let db_for_task = Arc::clone(&db_arc);
    let (fetched_count, synced_accounts, errors, notifications) =
        tokio::task::spawn_blocking(move || {
            let mut total_fetched = 0usize;
            let mut synced_cnt = 0usize;
            let mut errs = Vec::new();
            let mut notifs = Vec::new();

            for acc in accounts {
                if !acc.account.has_credentials {
                    continue;
                }
                synced_cnt += 1;
                match sync_account_blocking(&db_for_task, &acc) {
                    Ok((cnt, mut ns)) => {
                        total_fetched += cnt;
                        notifs.append(&mut ns);
                    }
                    Err(e) => errs.push(format!("{}: {}", acc.account.email, e)),
                }
            }
            (total_fetched, synced_cnt, errs, notifs)
        })
        .await
        .map_err(|e| format!("同步任务中断: {}", e))?;

    let new_unread_count = notifications.len();

    // Deliver new unread mail alerts (styled bottom-right overlay on desktop, native notification on mobile)
    if notify_enabled && new_unread_count > 0 && !is_in_quiet_hours(quiet_night) {
        let labels = db_arc
            .lock()
            .ok()
            .and_then(|db| db.list_labels(&[]).ok())
            .unwrap_or_default();
        deliver_incoming_mail_notifications(app, &notifications, &labels);
    }

    let summary = SyncSummary {
        fetched_count,
        new_unread_count,
        synced_accounts,
        errors,
        synced_at: Local::now().format("%H:%M:%S").to_string(),
    };

    if emit_event {
        let _ = app.emit("linenmail://sync-complete", &summary);
    }
    Ok(summary)
}

#[cfg(desktop)]
pub async fn run_sync_account_internal(
    app: &AppHandle,
    db_arc: Arc<Mutex<Database>>,
    account_id: String,
    emit_event: bool,
) -> Result<SyncSummary, String> {
    let _sync_guard = sync_mutex().lock().await;

    let target_account = {
        let db = db_arc.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.list_accounts_with_secrets()?
            .into_iter()
            .find(|a| a.account.id == account_id && a.account.has_credentials)
    };

    let Some(acc) = target_account else {
        return Ok(SyncSummary {
            fetched_count: 0,
            new_unread_count: 0,
            synced_accounts: 0,
            errors: vec![],
            synced_at: Local::now().format("%H:%M:%S").to_string(),
        });
    };

    let (notify_enabled, quiet_night) = {
        let db = db_arc.lock().map_err(|_| "数据库锁异常".to_string())?;
        let settings = db.get_system_settings()?;
        let profile = db.get_user_profile()?;
        (settings.desktop_notifications, profile.quiet_night_mode)
    };

    let db_for_task = Arc::clone(&db_arc);
    let (fetched_count, errors, notifications) = tokio::task::spawn_blocking(move || {
        match sync_account_blocking(&db_for_task, &acc) {
            Ok((cnt, ns)) => (cnt, vec![], ns),
            Err(e) => (0, vec![format!("{}: {}", acc.account.email, e)], vec![]),
        }
    })
    .await
    .map_err(|e| format!("实时推送同步任务中断: {}", e))?;

    let new_unread_count = notifications.len();

    if notify_enabled && new_unread_count > 0 && !is_in_quiet_hours(quiet_night) {
        let labels = db_arc
            .lock()
            .ok()
            .and_then(|db| db.list_labels(&[]).ok())
            .unwrap_or_default();
        deliver_incoming_mail_notifications(app, &notifications, &labels);
    }

    let summary = SyncSummary {
        fetched_count,
        new_unread_count,
        synced_accounts: 1,
        errors,
        synced_at: Local::now().format("%H:%M:%S").to_string(),
    };

    if emit_event && (fetched_count > 0 || !summary.errors.is_empty()) {
        let _ = app.emit("linenmail://sync-complete", &summary);
    }
    Ok(summary)
}

#[tauri::command]
pub async fn send_email(
    state: State<'_, AppState>,
    payload: SendEmailPayload,
) -> Result<EmailItem, String> {
    let db_arc = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || send_email_blocking(&db_arc, &payload))
        .await
        .map_err(|e| format!("发信任务中断: {}", e))?
}

#[tauri::command]
pub fn schedule_email(
    state: State<'_, AppState>,
    item: ScheduledEmailItem,
) -> Result<ScheduledEmailItem, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    let mut record = item;
    if record.id.is_empty() {
        record.id = format!("sched-{}", Uuid::new_v4());
    }
    record.status = "pending".into();
    db.add_scheduled_email(&record)?;
    Ok(record)
}

#[tauri::command]
pub fn cancel_scheduled_email(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.cancel_scheduled_email(&id)
}

#[tauri::command]
pub fn save_draft(state: State<'_, AppState>, draft: DraftItem) -> Result<DraftItem, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    let mut d = draft;
    if d.id.is_empty() {
        d.id = format!("draft-{}", Uuid::new_v4());
    }
    d.updated_at = Local::now().format("%H:%M").to_string();
    db.save_draft(&d)?;
    Ok(d)
}

#[tauri::command]
pub fn delete_draft(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.delete_draft(&id)
}

#[tauri::command]
pub async fn update_email_flags(
    state: State<'_, AppState>,
    email_id: String,
    unread: Option<bool>,
    starred: Option<bool>,
    archived: Option<bool>,
    tag: Option<String>,
) -> Result<(), String> {
    let remote_info = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.update_email_flags(&email_id, unread, starred, archived, tag)?;
        if unread.is_some() || starred.is_some() {
            if let Some((aid, uid, mailbox)) = db.get_email_remote_ref(&email_id)? {
                db.get_account_with_secret(Some(&aid))?
                    .map(|acc| (acc, uid, mailbox))
            } else {
                None
            }
        } else {
            None
        }
    };

    // Best-effort sync flags back to remote IMAP server in background
    if let Some((acc, uid, mailbox)) = remote_info {
        let mut cmds = Vec::new();
        if let Some(u) = unread {
            cmds.push(if u { "-FLAGS (\\Seen)" } else { "+FLAGS (\\Seen)" });
        }
        if let Some(s) = starred {
            cmds.push(if s { "+FLAGS (\\Flagged)" } else { "-FLAGS (\\Flagged)" });
        }
        if !cmds.is_empty() {
            tokio::task::spawn_blocking(move || {
                for cmd in cmds {
                    let _ = sync_flag_to_imap_blocking(&acc, &mailbox, uid, cmd);
                }
            });
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn delete_email(state: State<'_, AppState>, email_id: String) -> Result<bool, String> {
    let (already_in_trash, remote_info, target_trash_mailbox) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let (acc_id_opt, current_folder) = db
            .get_email_folder_and_account(&email_id)?
            .unwrap_or((None, String::new()));
        let in_trash = db.is_trash_folder_key(&current_folder);

        let remote_ref = db.get_email_remote_ref(&email_id)?;
        let acc = match &remote_ref {
            Some((aid, _, _)) => db.get_account_with_secret(Some(aid))?,
            None => None,
        };

        if in_trash {
            db.delete_email(&email_id)?;
            (true, remote_ref.zip(acc), None)
        } else {
            let trash_folder = match acc_id_opt.as_deref() {
                Some(aid) => db.get_imap_folder_by_kind(aid, "trash")?,
                None => None,
            };
            let target_key = trash_folder
                .as_ref()
                .map(|f| f.folder_key.clone())
                .unwrap_or_else(|| "trash".to_string());
            let target_mbx = trash_folder.map(|f| f.raw_name);
            db.move_email_folder(&email_id, &target_key, false)?;
            (false, remote_ref.zip(acc), target_mbx)
        }
    };

    if let Some(((_, uid, source_mailbox), acc)) = remote_info {
        if acc.account.has_credentials {
            if already_in_trash {
                tokio::task::spawn_blocking(move || {
                    let _ = expunge_email_from_imap_blocking(&acc, &source_mailbox, uid);
                });
            } else if let Some(target_mbx) = target_trash_mailbox {
                tokio::task::spawn_blocking(move || {
                    let _ = move_email_to_folder_blocking(&acc, &source_mailbox, uid, &target_mbx);
                });
            }
        }
    }

    Ok(already_in_trash)
}

#[tauri::command]
pub async fn permanent_delete_email(
    state: State<'_, AppState>,
    email_id: String,
) -> Result<(), String> {
    let remote_info = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let info = if let Some((aid, uid, mailbox)) = db.get_email_remote_ref(&email_id)? {
            db.get_account_with_secret(Some(&aid))?
                .map(|acc| (acc, uid, mailbox))
        } else {
            None
        };
        db.delete_email(&email_id)?;
        info
    };

    if let Some((acc, uid, mailbox)) = remote_info {
        if acc.account.has_credentials {
            tokio::task::spawn_blocking(move || {
                let _ = expunge_email_from_imap_blocking(&acc, &mailbox, uid);
            });
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn empty_trash(
    state: State<'_, AppState>,
    account_id: Option<String>,
) -> Result<usize, String> {
    let scoped_aid = account_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let (count, grouped_remote) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let trash_items = db.list_trash_emails_for_empty(scoped_aid.as_deref())?;
        if trash_items.is_empty() {
            return Ok(0);
        }
        let ids: Vec<String> = trash_items.iter().map(|(id, _)| id.clone()).collect();
        let mut by_account: std::collections::HashMap<String, Vec<(u32, String)>> =
            std::collections::HashMap::new();
        for (_, remote_opt) in trash_items {
            if let Some((aid, uid, mbx)) = remote_opt {
                by_account.entry(aid).or_default().push((uid, mbx));
            }
        }

        let mut tasks = Vec::new();
        for (aid, items) in by_account {
            if let Some(acc) = db.get_account_with_secret(Some(&aid))? {
                if acc.account.has_credentials {
                    tasks.push((acc, items));
                }
            }
        }

        db.mark_emails_permanently_deleted(&ids)?;
        (ids.len(), tasks)
    };

    if !grouped_remote.is_empty() {
        tokio::task::spawn_blocking(move || {
            for (acc, items) in grouped_remote {
                let _ = expunge_emails_batch_blocking(&acc, &items);
            }
        });
    }

    Ok(count)
}

fn build_attachments_from_paths(paths: Vec<std::path::PathBuf>) -> Vec<EmailAttachment> {
    let mut result = Vec::new();
    for path in paths {
        let Ok(meta) = fs::metadata(&path) else {
            continue;
        };
        if !meta.is_file() {
            continue;
        }
        let name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("attachment.bin")
            .to_string();
        let size_bytes = meta.len() as i64;
        result.push(EmailAttachment {
            id: format!("att-{}", Uuid::new_v4()),
            name: sanitize_filename(&name),
            size: format_bytes(size_bytes),
            size_bytes,
            mime_type: guess_mime(&name),
            local_path: Some(path.to_string_lossy().to_string()),
            cached: true,
            content_base64: None,
        });
    }
    result
}

#[tauri::command]
pub async fn pick_attachment_files(
    #[allow(unused_variables)] app: AppHandle,
) -> Result<Vec<EmailAttachment>, String> {
    #[cfg(desktop)]
    {
        tokio::task::spawn_blocking(move || {
            let Some(files) = app
                .dialog()
                .file()
                .set_title("选择要添加的邮件附件")
                .blocking_pick_files()
            else {
                return Ok(vec![]);
            };
            let paths: Vec<std::path::PathBuf> = files
                .into_iter()
                .filter_map(|fp| fp.into_path().ok())
                .collect();
            Ok(build_attachments_from_paths(paths))
        })
        .await
        .map_err(|e| format!("打开文件选择框失败: {}", e))?
    }
    #[cfg(not(desktop))]
    {
        Ok(vec![])
    }
}

#[tauri::command]
pub async fn read_attachment_paths(paths: Vec<String>) -> Result<Vec<EmailAttachment>, String> {
    tokio::task::spawn_blocking(move || {
        let path_bufs: Vec<std::path::PathBuf> = paths
            .into_iter()
            .map(|p| std::path::PathBuf::from(p.trim()))
            .collect();
        Ok(build_attachments_from_paths(path_bufs))
    })
    .await
    .map_err(|e| format!("读取拖拽附件失败: {}", e))?
}

#[tauri::command]
pub async fn download_attachment(
    app: AppHandle,
    state: State<'_, AppState>,
    attachment_id: String,
    fallback_name: Option<String>,
) -> Result<Option<String>, String> {
    let db_arc = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        let (bytes, filename) = {
            let db = db_arc.lock().map_err(|_| "数据库锁异常".to_string())?;
            let rec = db.get_attachment_record(&attachment_id)?;
            if let Some(att_rec) = rec {
                let mut cached_bytes: Option<Vec<u8>> = None;
                if let Some(ref rel) = att_rec.cache_rel_path {
                    if let Ok(path) = db.safe_cache_path(rel) {
                        if path.exists() {
                            cached_bytes = fs::read(path).ok();
                        }
                    }
                }

                let data = if let Some(b) = cached_bytes {
                    b
                } else {
                    // On-demand IMAP refetch if local cache was cleaned
                    let remote = db.get_email_remote_ref(&att_rec.email_id)?;
                    if let Some((aid, uid, mailbox)) = remote {
                        if let Some(acc) = db.get_account_with_secret(Some(&aid))? {
                            let refetched =
                                refetch_attachment_blocking(&acc, &mailbox, uid, att_rec.part_index)?;
                            if let Ok(rel) = db.write_attachment_to_cache(&att_rec.id, &att_rec.name, &refetched) {
                                let _ = db.update_attachment_cache_path(&att_rec.id, &rel);
                            }
                            refetched
                        } else {
                            return Err("未找到所属邮箱账户，无法下载附件".into());
                        }
                    } else {
                        return Err("该附件未在本地缓存，且无关联的远端邮件记录".into());
                    }
                };
                (data, sanitize_filename(&att_rec.name))
            } else {
                let name = sanitize_filename(fallback_name.as_deref().unwrap_or("attachment.txt"));
                return Err(format!("本地数据库中未找到附件「{}」的二进制缓存", name));
            }
        };

        #[cfg(desktop)]
        {
            let Some(target) = app
                .dialog()
                .file()
                .set_title("保存邮件附件")
                .set_file_name(&filename)
                .blocking_save_file()
            else {
                return Ok(None);
            };

            let target_path = target
                .into_path()
                .map_err(|_| "所选保存路径不受支持".to_string())?;
            fs::write(&target_path, &bytes).map_err(|e| format!("保存附件文件失败: {}", e))?;
            Ok(Some(target_path.to_string_lossy().to_string()))
        }

        #[cfg(not(desktop))]
        {
            let base_dir = app
                .path()
                .download_dir()
                .or_else(|_| app.path().app_cache_dir())
                .or_else(|_| app.path().app_data_dir())
                .map_err(|e| format!("无法获取下载目录: {}", e))?;
            let _ = fs::create_dir_all(&base_dir);
            let target_path = base_dir.join(&filename);
            fs::write(&target_path, &bytes).map_err(|e| format!("保存附件文件失败: {}", e))?;
            Ok(Some(target_path.to_string_lossy().to_string()))
        }
    })
    .await
    .map_err(|e| format!("下载附件任务中断: {}", e))?
}

#[tauri::command]
pub async fn get_attachment_base64(
    state: State<'_, AppState>,
    attachment_id: String,
    fallback_name: Option<String>,
) -> Result<(String, String), String> {
    let db_arc = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        let db = db_arc.lock().map_err(|_| "数据库锁异常".to_string())?;
        let rec = db.get_attachment_record(&attachment_id)?;
        if let Some(att_rec) = rec {
            let mut cached_bytes: Option<Vec<u8>> = None;
            if let Some(ref rel) = att_rec.cache_rel_path {
                if let Ok(path) = db.safe_cache_path(rel) {
                    if path.exists() {
                        cached_bytes = fs::read(path).ok();
                    }
                }
            }

            let data = if let Some(b) = cached_bytes {
                b
            } else {
                let remote = db.get_email_remote_ref(&att_rec.email_id)?;
                if let Some((aid, uid, mailbox)) = remote {
                    if let Some(acc) = db.get_account_with_secret(Some(&aid))? {
                        let refetched =
                            refetch_attachment_blocking(&acc, &mailbox, uid, att_rec.part_index)?;
                        if let Ok(rel) =
                            db.write_attachment_to_cache(&att_rec.id, &att_rec.name, &refetched)
                        {
                            let _ = db.update_attachment_cache_path(&att_rec.id, &rel);
                        }
                        refetched
                    } else {
                        return Err("未找到所属邮箱账户，无法下载附件".into());
                    }
                } else {
                    return Err("该附件未在本地缓存，且无关联的远端邮件记录".into());
                }
            };
            Ok((sanitize_filename(&att_rec.name), B64.encode(data)))
        } else {
            let name = sanitize_filename(fallback_name.as_deref().unwrap_or("attachment.txt"));
            Err(format!("本地数据库中未找到附件「{}」的二进制缓存", name))
        }
    })
    .await
    .map_err(|e| format!("读取附件任务中断: {}", e))?
}

#[tauri::command]
pub fn get_cache_stats(state: State<'_, AppState>) -> Result<CacheStats, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    Ok(db.get_cache_stats())
}

#[tauri::command]
pub fn clear_attachment_cache(state: State<'_, AppState>) -> Result<CacheStats, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.clear_attachment_cache()
}

#[tauri::command]
pub async fn save_filter_rule(
    state: State<'_, AppState>,
    rule: FilterRuleItem,
    apply_existing: bool,
) -> Result<i64, String> {
    let remote_moves = if apply_existing {
        if let Some(ref target_key) = rule.action_folder {
            let tf = target_key.trim();
            if tf.starts_with("imap:") {
                let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
                if let Some(target_folder) = db.get_imap_folder(tf)? {
                    let refs = db.list_matching_remote_refs_for_rule(&rule, tf)?;
                    let acc = db.get_account_with_secret(Some(&target_folder.account_id))?;
                    acc.filter(|a| a.account.has_credentials).map(|a| {
                        let filtered: Vec<(u32, String)> = refs
                            .into_iter()
                            .filter(|(aid, _, _)| aid == &target_folder.account_id)
                            .map(|(_, uid, src)| (uid, src))
                            .collect();
                        (a, target_folder.raw_name, filtered)
                    })
                } else {
                    None
                }
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };

    let matched = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.save_filter_rule(&rule, apply_existing)?
    };

    if let Some((acc, target_raw, items)) = remote_moves {
        if !items.is_empty() {
            let _ = tokio::task::spawn_blocking(move || {
                let _ = move_emails_to_folder_batch_blocking(&acc, &items, &target_raw);
            })
            .await;
        }
    }

    Ok(matched)
}

#[tauri::command]
pub async fn run_filter_rule(state: State<'_, AppState>, id: String) -> Result<i64, String> {
    let (rule, remote_moves) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let Some(rule) = db.get_filter_rule(&id)? else {
            return Err("未找到对应的过滤规则".into());
        };
        let moves = if let Some(ref target_key) = rule.action_folder {
            let tf = target_key.trim();
            if tf.starts_with("imap:") {
                if let Some(target_folder) = db.get_imap_folder(tf)? {
                    let refs = db.list_matching_remote_refs_for_rule(&rule, tf)?;
                    let acc = db.get_account_with_secret(Some(&target_folder.account_id))?;
                    acc.filter(|a| a.account.has_credentials).map(|a| {
                        let filtered: Vec<(u32, String)> = refs
                            .into_iter()
                            .filter(|(aid, _, _)| aid == &target_folder.account_id)
                            .map(|(_, uid, src)| (uid, src))
                            .collect();
                        (a, target_folder.raw_name, filtered)
                    })
                } else {
                    None
                }
            } else {
                None
            }
        } else {
            None
        };
        (rule, moves)
    };

    let matched = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.apply_rule_to_existing_emails(&rule)?
    };

    if let Some((acc, target_raw, items)) = remote_moves {
        if !items.is_empty() {
            let _ = tokio::task::spawn_blocking(move || {
                let _ = move_emails_to_folder_batch_blocking(&acc, &items, &target_raw);
            })
            .await;
        }
    }

    Ok(matched)
}

#[tauri::command]
pub fn toggle_filter_rule(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.toggle_filter_rule(&id)
}

#[tauri::command]
pub fn delete_filter_rule(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.delete_filter_rule(&id)
}

#[tauri::command]
pub fn save_smart_folder(state: State<'_, AppState>, folder: SmartFolderItem) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.save_smart_folder(&folder)
}

#[tauri::command]
pub fn toggle_smart_folder(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.toggle_smart_folder(&id)
}

#[tauri::command]
pub fn delete_smart_folder(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.delete_smart_folder(&id)
}

#[tauri::command]
pub fn save_label(
    state: State<'_, AppState>,
    id: String,
    name: String,
    dot_class: String,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.save_label(&id, &name, &dot_class)
}

#[tauri::command]
pub fn delete_label(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.delete_label(&id)
}

#[tauri::command]
pub fn save_llm_profile(state: State<'_, AppState>, profile: LlmProfile) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.save_llm_profile(&profile)
}

#[tauri::command]
pub fn activate_llm_profile(state: State<'_, AppState>, id: String) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.activate_llm_profile(&id)
}

#[tauri::command]
pub fn delete_llm_profile(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<String>, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.delete_llm_profile(&id)
}

#[tauri::command]
pub async fn invoke_llm_chat(
    state: State<'_, AppState>,
    req: LlmChatRequest,
) -> Result<String, String> {
    let explicit_profile_id = req
        .profile_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let has_explicit_profile_id = explicit_profile_id.is_some();
    let has_custom_base_url = req
        .base_url
        .as_deref()
        .map(|s| !s.trim().is_empty())
        .unwrap_or(false);

    let (base_url, api_key, model, temperature, api_format) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        // Only fall back to a stored profile secret when either:
        // (1) caller explicitly targeted a profile_id (e.g. editing an existing profile with empty key), OR
        // (2) caller did not provide a custom base_url (normal runtime chat using the active profile).
        // When testing a brand-new custom base_url without profile_id, NEVER borrow another profile's key.
        let stored = if has_explicit_profile_id || !has_custom_base_url {
            db.get_llm_profile_secret(explicit_profile_id)?
        } else {
            None
        };
        let (s_url, s_key, s_model, s_temp, s_fmt) = match stored {
            Some((p, k)) => (p.base_url, k, p.model, p.temperature, p.api_format),
            None => (
                String::new(),
                String::new(),
                String::new(),
                0.3,
                None,
            ),
        };
        (
            req.base_url.filter(|s| !s.trim().is_empty()).unwrap_or(s_url),
            req.api_key.filter(|s| !s.trim().is_empty()).unwrap_or(s_key),
            req.model.filter(|s| !s.trim().is_empty()).unwrap_or(s_model),
            req.temperature.unwrap_or(s_temp),
            req.api_format.filter(|s| !s.trim().is_empty()).or(s_fmt),
        )
    };

    if base_url.trim().is_empty() {
        return Err("尚未配置 AI 模型接口地址，请先在系统设置中添加模型".to_string());
    }
    if model.trim().is_empty() {
        return Err("尚未配置模型名称 (Model ID)".to_string());
    }

    validate_llm_endpoint(&base_url)?;
    let trimmed_base = base_url.trim().trim_end_matches('/');
    let lower_base = trimmed_base.to_lowercase();
    let use_anthropic = match api_format.as_deref().map(|s| s.trim().to_lowercase()) {
        Some(ref f) if f == "anthropic" || f == "claude" => true,
        Some(ref f) if f == "openai" => false,
        _ => lower_base.contains("anthropic") || lower_base.ends_with("/messages"),
    };

    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(45))
        .build()
        .map_err(|e| format!("初始化 HTTP 客户端失败: {}", e))?;

    let resp = if use_anthropic {
        let endpoint = if lower_base.ends_with("/messages") {
            trimmed_base.to_string()
        } else if lower_base.ends_with("/v1") {
            format!("{}/messages", trimmed_base)
        } else if lower_base.contains("anthropic.com") && !lower_base.contains("/v1/") {
            format!("{}/v1/messages", trimmed_base)
        } else {
            format!("{}/messages", trimmed_base)
        };

        let mut system_parts: Vec<String> = Vec::new();
        let mut chat_messages: Vec<serde_json::Value> = Vec::new();
        for msg in &req.messages {
            if msg.role.eq_ignore_ascii_case("system") {
                if !msg.content.trim().is_empty() {
                    system_parts.push(msg.content.clone());
                }
            } else {
                let role = if msg.role.eq_ignore_ascii_case("assistant") {
                    "assistant"
                } else {
                    "user"
                };
                chat_messages.push(serde_json::json!({
                    "role": role,
                    "content": msg.content,
                }));
            }
        }
        if chat_messages.is_empty() {
            chat_messages.push(serde_json::json!({
                "role": "user",
                "content": "ping",
            }));
        }

        let clamped_temp = temperature.clamp(0.0, 1.0);
        let mut payload = serde_json::json!({
            "model": model,
            "max_tokens": 4096,
            "temperature": clamped_temp,
            "messages": chat_messages,
        });
        if !system_parts.is_empty() {
            if let Some(obj) = payload.as_object_mut() {
                obj.insert(
                    "system".to_string(),
                    serde_json::Value::String(system_parts.join("\n\n")),
                );
            }
        }

        let mut request_builder = client
            .post(&endpoint)
            .header("anthropic-version", "2023-06-01")
            .json(&payload);
        if !api_key.is_empty() {
            request_builder = request_builder.header("x-api-key", &api_key);
        }

        request_builder
            .send()
            .await
            .map_err(|e| format!("请求 Claude 接口失败: {}", e))?
    } else {
        let endpoint = if lower_base.ends_with("/chat/completions") {
            trimmed_base.to_string()
        } else {
            format!("{}/chat/completions", trimmed_base)
        };

        let mut request_builder = client.post(&endpoint).json(&serde_json::json!({
            "model": model,
            "temperature": temperature,
            "messages": req.messages,
        }));
        if !api_key.is_empty() {
            request_builder = request_builder.bearer_auth(&api_key);
        }

        request_builder
            .send()
            .await
            .map_err(|e| format!("请求 AI 接口失败: {}", e))?
    };

    if !resp.status().is_success() {
        let status = resp.status();
        let err_snippet: String = resp
            .text()
            .await
            .unwrap_or_default()
            .chars()
            .take(160)
            .collect();
        if err_snippet.trim().is_empty() {
            return Err(format!("AI 接口返回错误状态码 {}", status));
        }
        return Err(format!("AI 接口返回错误 {}：{}", status, err_snippet.trim()));
    }

    let body: serde_json::Value = resp
        .json()
        .await
        .map_err(|e| format!("解析 AI 响应失败: {}", e))?;

    if use_anthropic {
        if let Some(blocks) = body["content"].as_array() {
            let text = blocks
                .iter()
                .filter_map(|b| b["text"].as_str())
                .collect::<Vec<_>>()
                .join("\n");
            if !text.trim().is_empty() {
                return Ok(text);
            }
        }
        if let Some(fallback) = body["choices"][0]["message"]["content"].as_str() {
            if !fallback.trim().is_empty() {
                return Ok(fallback.to_string());
            }
        }
        return Err("Claude 返回内容为空".to_string());
    }

    if let Some(content) = body["choices"][0]["message"]["content"].as_str() {
        return Ok(content.to_string());
    }
    if let Some(blocks) = body["content"].as_array() {
        let text = blocks
            .iter()
            .filter_map(|b| b["text"].as_str())
            .collect::<Vec<_>>()
            .join("\n");
        if !text.trim().is_empty() {
            return Ok(text);
        }
    }
    Err("AI 返回内容为空".to_string())
}

#[tauri::command]
pub fn get_email_translation(
    state: State<'_, AppState>,
    email_id: String,
    target_lang: Option<String>,
    engine: Option<String>,
) -> Result<Option<EmailTranslationRecord>, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    if let (Some(lang), Some(eng)) = (target_lang, engine) {
        db.get_email_translation(&email_id, &lang, &eng)
    } else {
        db.get_latest_email_translation(&email_id)
    }
}

#[tauri::command]
pub fn save_email_translation(
    state: State<'_, AppState>,
    record: EmailTranslationRecord,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.save_email_translation(&record)
}

#[tauri::command]
pub fn get_email_summary(
    state: State<'_, AppState>,
    cache_key: String,
) -> Result<Option<EmailSummaryRecord>, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.get_email_summary(&cache_key)
}

#[tauri::command]
pub fn save_email_summary(
    state: State<'_, AppState>,
    record: EmailSummaryRecord,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.save_email_summary(&record)
}

#[tauri::command]
pub async fn fetch_email_html(
    state: State<'_, AppState>,
    email_id: String,
) -> Result<Option<String>, String> {
    let (cached, remote_info) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        if let Some(existing) = db.get_email_html(&email_id)? {
            (Some(existing), None)
        } else {
            let remote = if let Some((aid, uid, mailbox)) = db.get_email_remote_ref(&email_id)? {
                db.get_account_with_secret(Some(&aid))?
                    .map(|acc| (acc, mailbox, uid))
            } else {
                None
            };
            (None, remote)
        }
    };

    if let Some(existing) = cached {
        return Ok(Some(existing));
    }

    let Some((acc, mailbox, uid)) = remote_info else {
        return Ok(None);
    };

    let html = tokio::task::spawn_blocking(move || fetch_email_html_blocking(&acc, &mailbox, uid))
        .await
        .map_err(|e| format!("拉取富文本正文任务中断: {}", e))??;

    {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let _ = db.update_email_html(&email_id, &html);
    }

    Ok(Some(html))
}

#[tauri::command]
pub fn save_user_profile(state: State<'_, AppState>, profile: UserProfile) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.set_kv("user_profile", &profile)
}

#[tauri::command]
pub fn save_system_settings(
    state: State<'_, AppState>,
    settings: SystemSettingsState,
) -> Result<(), String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.set_kv("system_settings", &settings)
}

#[tauri::command]
pub fn toggle_contact_star(
    state: State<'_, AppState>,
    email: String,
) -> Result<Vec<String>, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.toggle_contact_star(&email)
}

#[cfg(desktop)]
pub fn ensure_toast_window(app: &AppHandle) -> Result<tauri::WebviewWindow, String> {
    if let Some(existing) = app.get_webview_window("mail-toast") {
        return Ok(existing);
    }

    let builder = tauri::WebviewWindowBuilder::new(
        app,
        "mail-toast",
        tauri::WebviewUrl::App("index.html?window=toast".into()),
    )
    .title("素笺新邮件提醒")
    .inner_size(408.0, 184.0)
    .decorations(false)
    .resizable(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .focused(false)
    .visible(false)
    .shadow(false);

    #[cfg(not(target_os = "macos"))]
    let builder = builder.transparent(true);

    let win = builder
        .build()
        .map_err(|e| format!("创建桌面右下角提醒窗口失败: {}", e))?;

    position_toast_window_bottom_right(app, &win, 184.0);
    Ok(win)
}

#[cfg(desktop)]
fn position_toast_window_bottom_right(
    app: &AppHandle,
    win: &tauri::WebviewWindow,
    logical_height: f64,
) {
    let width_logical = 408.0_f64;
    let clamped_h = logical_height.clamp(84.0, 580.0);
    let _ = win.set_size(tauri::Size::Logical(tauri::LogicalSize::new(
        width_logical,
        clamped_h,
    )));
    if let Ok(Some(monitor)) = app.primary_monitor() {
        let work = monitor.work_area();
        let scale = monitor.scale_factor();
        let margin = (16.0 * scale).round() as i32;
        let phys_w = (width_logical * scale).round() as i32;
        let phys_h = (clamped_h * scale).round() as i32;
        let x = work.position.x + (work.size.width as i32) - phys_w - margin;
        let y = work.position.y + (work.size.height as i32) - phys_h - margin;
        let _ = win.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(
            x, y,
        )));
    }
}

#[cfg(desktop)]
fn dispatch_desktop_toasts(
    app: &AppHandle,
    new_items: Vec<FilterToastItem>,
) -> Result<(), String> {
    if new_items.is_empty() {
        return Ok(());
    }

    let snapshot = {
        let state = app.state::<AppState>();
        let mut queue = state
            .toast_queue
            .lock()
            .map_err(|_| "提醒队列锁异常".to_string())?;
        for item in new_items {
            if !item.is_preview {
                queue.retain(|q| q.email_id != item.email_id);
            }
            queue.push(item);
        }
        if queue.len() > 4 {
            let overflow = queue.len() - 4;
            queue.drain(0..overflow);
        }
        queue.clone()
    };

    let win = ensure_toast_window(app)?;
    let estimated_height: f64 = snapshot
        .iter()
        .map(|it| match it.notify_style.as_str() {
            "minimal" => 100.0,
            "urgent" => 168.0,
            _ => 154.0,
        })
        .sum::<f64>()
        + 24.0;
    position_toast_window_bottom_right(app, &win, estimated_height);
    let _ = win.emit("linenmail://toast-queue", &snapshot);
    let _ = win.show();
    Ok(())
}

#[cfg(any(desktop, test))]
const FIXED_DEFAULT_NOTIFY_COLOR: &str = "terracotta";
#[cfg(any(desktop, test))]
const FIXED_DEFAULT_NOTIFY_STYLE: &str = "minimal";
#[cfg(any(desktop, test))]
const LABEL_TAG_NOTIFY_STYLE: &str = "letterpress";

#[cfg(any(desktop, test))]
fn map_label_dot_class_to_notify_color(dot_class: &str) -> &'static str {
    match dot_class.trim() {
        "bg-light-secondary" | "bg-emerald-600" => "jade",
        "bg-amber-500" | "bg-amber-600" => "amber",
        "bg-light-tertiary" => "cobalt",
        "bg-purple-600" => "obsidian",
        "bg-rose-600" | "bg-red-600" => "crimson",
        _ => FIXED_DEFAULT_NOTIFY_COLOR,
    }
}

#[cfg(any(desktop, test))]
fn resolve_label_notify_color(tag: Option<&str>, labels: &[LabelItem]) -> Option<&'static str> {
    let clean_tag = tag.map(str::trim).filter(|s| !s.is_empty())?;
    let matched = labels
        .iter()
        .find(|lbl| lbl.name.trim().eq_ignore_ascii_case(clean_tag));
    Some(
        matched
            .map(|lbl| map_label_dot_class_to_notify_color(&lbl.dot_class))
            .unwrap_or(FIXED_DEFAULT_NOTIFY_COLOR),
    )
}

#[cfg(any(desktop, test))]
fn resolve_incoming_toast_appearance(
    n: &crate::mail_protocol::SyncedMailNotification,
    labels: &[LabelItem],
) -> (String, String) {
    let custom_color = n
        .notify_color
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let custom_style = n
        .notify_style
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    // Tier 1: Filter rule explicitly specifies custom notify_color or notify_style
    if custom_color.is_some() || custom_style.is_some() {
        let color = custom_color
            .or_else(|| resolve_label_notify_color(n.tag.as_deref(), labels))
            .unwrap_or(FIXED_DEFAULT_NOTIFY_COLOR);
        let style = custom_style.unwrap_or(LABEL_TAG_NOTIFY_STYLE);
        return (color.to_string(), style.to_string());
    }

    // Tier 2: Email carries a personal label -> map label dot_class to vivid color + letterpress
    if let Some(label_color) = resolve_label_notify_color(n.tag.as_deref(), labels) {
        return (label_color.to_string(), LABEL_TAG_NOTIFY_STYLE.to_string());
    }

    // Tier 3: Ordinary unclassified incoming mail -> fixed low-key terracotta + minimal
    (
        FIXED_DEFAULT_NOTIFY_COLOR.to_string(),
        FIXED_DEFAULT_NOTIFY_STYLE.to_string(),
    )
}

#[cfg(any(desktop, test))]
fn incoming_notification_priority(
    n: &crate::mail_protocol::SyncedMailNotification,
) -> u8 {
    let custom_color = n
        .notify_color
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let custom_style = n
        .notify_style
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let has_custom = custom_color.is_some() || custom_style.is_some();
    let has_tag = n
        .tag
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_some();

    if has_custom {
        match custom_style {
            Some("urgent") => 5,
            Some("wax-seal") => 4,
            _ => 3,
        }
    } else if n.rule_id.is_some() || has_tag {
        2
    } else {
        1
    }
}

#[cfg(any(desktop, test))]
fn select_top_incoming_notifications(
    notifications: &[crate::mail_protocol::SyncedMailNotification],
    max_items: usize,
) -> Vec<&crate::mail_protocol::SyncedMailNotification> {
    let mut indexed: Vec<(usize, &crate::mail_protocol::SyncedMailNotification)> =
        notifications.iter().enumerate().collect();
    indexed.sort_by(|(idx_a, a), (idx_b, b)| {
        incoming_notification_priority(b)
            .cmp(&incoming_notification_priority(a))
            .then_with(|| idx_b.cmp(idx_a))
    });
    indexed.truncate(max_items);
    indexed.into_iter().map(|(_, item)| item).collect()
}

fn deliver_incoming_mail_notifications(
    app: &AppHandle,
    notifications: &[crate::mail_protocol::SyncedMailNotification],
    #[allow(unused_variables)] labels: &[LabelItem],
) {
    if notifications.is_empty() {
        return;
    }

    #[cfg(desktop)]
    {
        let selected = select_top_incoming_notifications(notifications, 3);
        let toasts: Vec<FilterToastItem> = selected
            .into_iter()
            .map(|n| {
                let (notify_color, notify_style) = resolve_incoming_toast_appearance(n, labels);
                FilterToastItem {
                    id: format!("toast-{}", Uuid::new_v4()),
                    email_id: n.email_id.clone(),
                    account_id: n.account_id.clone(),
                    sender: n.sender.clone(),
                    sender_email: n.sender_email.clone(),
                    initials: n.initials.clone(),
                    subject: n.subject.clone(),
                    preview: n.preview.clone(),
                    time_label: n.time_label.clone(),
                    rule_id: n.rule_id.clone(),
                    rule_name: n.rule_name.clone(),
                    tag: n.tag.clone(),
                    folder: n.folder.clone(),
                    notify_color,
                    notify_style,
                    has_attachment: n.has_attachment,
                    is_preview: false,
                }
            })
            .collect();

        if dispatch_desktop_toasts(app, toasts).is_ok() {
            return;
        }
    }

    let new_unread_count = notifications.len();
    let (title, body) = if new_unread_count == 1 {
        let n = &notifications[0];
        let prefix = n
            .rule_name
            .as_deref()
            .map(|r| format!("【{}】", r))
            .unwrap_or_default();
        (format!("{}新邮件 · {}", prefix, n.sender), n.subject.clone())
    } else {
        let first = &notifications[0];
        (
            format!("收到 {} 封新邮件", new_unread_count),
            format!("{}：{}", first.sender, first.subject),
        )
    };
    let _ = app.notification().builder().title(&title).body(&body).show();
}

#[tauri::command]
pub fn get_pending_toasts(state: State<'_, AppState>) -> Result<Vec<FilterToastItem>, String> {
    let queue = state
        .toast_queue
        .lock()
        .map_err(|_| "提醒队列锁异常".to_string())?;
    Ok(queue.clone())
}

#[tauri::command]
pub fn dismiss_toast(
    #[allow(unused_variables)] app: AppHandle,
    state: State<'_, AppState>,
    toast_id: Option<String>,
) -> Result<(), String> {
    #[allow(unused_variables)]
    let remaining = {
        let mut queue = state
            .toast_queue
            .lock()
            .map_err(|_| "提醒队列锁异常".to_string())?;
        match toast_id {
            Some(id) => queue.retain(|item| item.id != id),
            None => queue.clear(),
        }
        queue.clone()
    };

    #[cfg(desktop)]
    {
        if let Some(win) = app.get_webview_window("mail-toast") {
            let _ = win.emit("linenmail://toast-queue", &remaining);
            if remaining.is_empty() {
                let _ = win.hide();
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn resize_toast_window(
    #[allow(unused_variables)] app: AppHandle,
    #[allow(unused_variables)] height: f64,
) -> Result<(), String> {
    #[cfg(desktop)]
    {
        if let Some(win) = app.get_webview_window("mail-toast") {
            if height <= 4.0 {
                let _ = win.hide();
            } else {
                position_toast_window_bottom_right(&app, &win, height);
            }
        }
    }
    Ok(())
}

#[tauri::command]
pub fn open_email_from_toast(
    app: AppHandle,
    state: State<'_, AppState>,
    email_id: String,
    toast_id: String,
    is_preview: bool,
) -> Result<(), String> {
    #[allow(unused_variables)]
    let remaining = {
        let mut queue = state
            .toast_queue
            .lock()
            .map_err(|_| "提醒队列锁异常".to_string())?;
        queue.retain(|item| item.id != toast_id);
        queue.clone()
    };

    #[cfg(desktop)]
    {
        if let Some(toast_win) = app.get_webview_window("mail-toast") {
            let _ = toast_win.emit("linenmail://toast-queue", &remaining);
            if remaining.is_empty() {
                let _ = toast_win.hide();
            }
        }
        restore_and_focus_main_window(&app);
    }

    if !is_preview && !email_id.trim().is_empty() {
        let _ = app.emit("linenmail://open-email", &email_id);
    }
    Ok(())
}

#[tauri::command]
pub async fn mark_read_from_toast(
    app: AppHandle,
    state: State<'_, AppState>,
    email_id: String,
    toast_id: String,
) -> Result<(), String> {
    #[allow(unused_variables)]
    let remaining = {
        let mut queue = state
            .toast_queue
            .lock()
            .map_err(|_| "提醒队列锁异常".to_string())?;
        queue.retain(|item| item.id != toast_id);
        queue.clone()
    };

    #[cfg(desktop)]
    {
        if let Some(toast_win) = app.get_webview_window("mail-toast") {
            let _ = toast_win.emit("linenmail://toast-queue", &remaining);
            if remaining.is_empty() {
                let _ = toast_win.hide();
            }
        }
    }

    if email_id.trim().is_empty() || email_id.starts_with("preview-") {
        return Ok(());
    }

    let remote_info = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.update_email_flags(&email_id, Some(false), None, None, None)?;
        let r = db.get_email_remote_ref(&email_id)?;
        let acc = match &r {
            Some((aid, _, _)) => db.get_account_with_secret(Some(aid))?,
            None => None,
        };
        (r, acc)
    };

    if let (Some((_, uid, mailbox)), Some(acc)) = remote_info {
        if acc.account.has_credentials {
            let _ = tokio::task::spawn_blocking(move || {
                let _ = sync_flag_to_imap_blocking(&acc, &mailbox, uid, "+FLAGS.SILENT (\\Seen)");
            })
            .await;
        }
    }

    let summary = SyncSummary {
        fetched_count: 0,
        new_unread_count: 0,
        synced_accounts: 0,
        errors: vec![],
        synced_at: Local::now().format("%H:%M:%S").to_string(),
    };
    let _ = app.emit("linenmail://sync-complete", &summary);
    Ok(())
}

#[tauri::command]
pub fn preview_filter_toast(
    #[allow(unused_variables)] app: AppHandle,
    #[allow(unused_variables)] payload: FilterToastItem,
) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let mut item = payload;
        if item.id.trim().is_empty() {
            item.id = format!("preview-{}", Uuid::new_v4());
        }
        item.is_preview = true;
        dispatch_desktop_toasts(&app, vec![item])?;
    }
    Ok(())
}

#[tauri::command]
pub fn send_test_notification(
    app: AppHandle,
    #[allow(unused_variables)] state: State<'_, AppState>,
) -> Result<(), String> {
    #[cfg(desktop)]
    {
        let toast = FilterToastItem {
            id: format!("preview-{}", Uuid::new_v4()),
            email_id: "preview-default-test".into(),
            account_id: None,
            sender: "素笺 LinenMail".into(),
            sender_email: "notify@linenmail.cn".into(),
            initials: "素".into(),
            subject: "普通新邮件默认提醒（极简微笺）".into(),
            preview: "普通未读新邮件统一采用低调轻巧的默认样式；命中带个人标签或专属样式的过滤规则时，将自动弹出高辨识度卡片提醒。".into(),
            time_label: Local::now().format("%H:%M").to_string(),
            rule_id: None,
            rule_name: None,
            tag: None,
            folder: "inbox".into(),
            notify_color: FIXED_DEFAULT_NOTIFY_COLOR.to_string(),
            notify_style: FIXED_DEFAULT_NOTIFY_STYLE.to_string(),
            has_attachment: false,
            is_preview: true,
        };
        return dispatch_desktop_toasts(&app, vec![toast]);
    }

    #[cfg(not(desktop))]
    {
        app.notification()
            .builder()
            .title("素笺 LinenMail")
            .body("新邮件提醒已就绪，后台同步时将自动通知。")
            .show()
            .map_err(|e| format!("发送通知失败: {}", e))
    }
}

#[tauri::command]
pub fn get_carddav_config(state: State<'_, AppState>) -> Result<CardDavConfigState, String> {
    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    db.get_carddav_config_state()
}

#[tauri::command]
pub async fn sync_carddav_contacts(
    state: State<'_, AppState>,
    input: CardDavConfigInput,
) -> Result<ContactSyncResult, String> {
    let server_url = input.server_url.trim().to_string();
    if server_url.is_empty() {
        return Err("请填写 CardDAV 服务器地址".into());
    }

    let (resolved_user, resolved_pass) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let mut user = input.username.trim().to_string();
        let mut pass = input.password.trim().to_string();

        if input.use_default_account && (user.is_empty() || pass.is_empty()) {
            if let Some(acc) = db.get_account_with_secret(None)? {
                if user.is_empty() {
                    user = acc.account.email.clone();
                }
                if pass.is_empty() {
                    pass = acc.auth_code.clone();
                }
            }
        }

        if pass.is_empty() {
            pass = db.get_carddav_stored_password()?;
        }

        (user, pass)
    };

    if resolved_user.is_empty() || resolved_pass.is_empty() {
        return Err("缺少 CardDAV 登录账号或授权码，请先连接邮箱或手动填写".into());
    }

    let contacts = sync_carddav_contacts_async(&server_url, &resolved_user, &resolved_pass).await?;

    let (imported_count, total_directory_count) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let imported = db.upsert_directory_contacts_batch(&contacts)?;
        let _ = db.save_carddav_config(&input, Some(imported));
        let total = db.list_directory_contacts()?.len();
        (imported, total)
    };

    let msg = if imported_count > 0 {
        format!("已从 CardDAV 同步 {} 位企业通讯录联系人", imported_count)
    } else {
        "连接成功，但服务器未返回带邮箱地址的联系人".into()
    };

    Ok(ContactSyncResult {
        imported_count,
        total_directory_count,
        source_label: "CardDAV 企业通讯录".into(),
        message: msg,
    })
}

#[tauri::command]
pub async fn import_contacts_file(
    #[allow(unused_variables)] app: AppHandle,
    #[allow(unused_variables)] state: State<'_, AppState>,
) -> Result<Option<ContactSyncResult>, String> {
    #[cfg(desktop)]
    {
        let db_arc = Arc::clone(&state.db);
        tokio::task::spawn_blocking(move || {
            let Some(picked) = app
                .dialog()
                .file()
                .set_title("导入通讯录文件（vCard / CSV）")
                .add_filter("通讯录文件 (vCard / CSV)", &["vcf", "csv"])
                .blocking_pick_file()
            else {
                return Ok(None);
            };

            let path = picked
                .into_path()
                .map_err(|_| "所选文件路径不受支持".to_string())?;
            let bytes = fs::read(&path).map_err(|e| format!("读取通讯录文件失败: {}", e))?;
            let raw_text = String::from_utf8_lossy(&bytes).to_string();

            let ext = path
                .extension()
                .and_then(|s| s.to_str())
                .unwrap_or("")
                .to_lowercase();

            let contacts =
                if ext == "csv" || (!raw_text.contains("BEGIN:VCARD") && raw_text.contains(',')) {
                    parse_csv_contacts(&raw_text, "import")
                } else {
                    parse_vcards(&raw_text, "import")
                };

            if contacts.is_empty() {
                return Err(
                    "未在文件中解析到有效联系人邮箱，请确认文件为标准 UTF-8 编码的 .vcf 或 .csv 格式"
                        .into(),
                );
            }

            let db = db_arc.lock().map_err(|_| "数据库锁异常".to_string())?;
            let imported_count = db.upsert_directory_contacts_batch(&contacts)?;
            let total_directory_count = db.list_directory_contacts()?.len();

            let file_name = path
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("通讯录文件")
                .to_string();

            Ok(Some(ContactSyncResult {
                imported_count,
                total_directory_count,
                source_label: file_name.clone(),
                message: format!("已从「{}」导入 {} 位联系人", file_name, imported_count),
            }))
        })
        .await
        .map_err(|e| format!("导入通讯录任务中断: {}", e))?
    }
    #[cfg(not(desktop))]
    {
        Ok(None)
    }
}

#[tauri::command]
pub fn import_contacts_text(
    state: State<'_, AppState>,
    content: String,
    file_name: String,
) -> Result<ContactSyncResult, String> {
    let ext = file_name
        .rsplit('.')
        .next()
        .unwrap_or("")
        .to_lowercase();
    let contacts = if ext == "csv" || (!content.contains("BEGIN:VCARD") && content.contains(',')) {
        parse_csv_contacts(&content, "import")
    } else {
        parse_vcards(&content, "import")
    };

    if contacts.is_empty() {
        return Err(
            "未在文件中解析到有效联系人邮箱，请确认文件为标准 UTF-8 编码的 .vcf 或 .csv 格式"
                .into(),
        );
    }

    let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
    let imported_count = db.upsert_directory_contacts_batch(&contacts)?;
    let total_directory_count = db.list_directory_contacts()?.len();
    let clean_name = if file_name.trim().is_empty() {
        "通讯录文件".to_string()
    } else {
        file_name
    };

    Ok(ContactSyncResult {
        imported_count,
        total_directory_count,
        source_label: clean_name.clone(),
        message: format!("已从「{}」导入 {} 位联系人", clean_name, imported_count),
    })
}

fn validate_llm_endpoint(raw: &str) -> Result<(), String> {
    let trimmed = raw.trim().to_lowercase();
    if trimmed.starts_with("https://") {
        return Ok(());
    }
    if trimmed.starts_with("http://localhost:")
        || trimmed.starts_with("http://127.0.0.1:")
        || trimmed == "http://localhost"
        || trimmed == "http://127.0.0.1"
    {
        return Ok(());
    }
    Err("出于安全考虑，仅支持 HTTPS 协议或本地 localhost/127.0.0.1 大模型接口".into())
}

fn guess_mime(filename: &str) -> String {
    let lower = filename.to_lowercase();
    if lower.ends_with(".pdf") {
        "application/pdf".into()
    } else if lower.ends_with(".png") {
        "image/png".into()
    } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
        "image/jpeg".into()
    } else if lower.ends_with(".csv") {
        "text/csv".into()
    } else if lower.ends_with(".txt") || lower.ends_with(".md") {
        "text/plain".into()
    } else if lower.ends_with(".zip") {
        "application/zip".into()
    } else {
        "application/octet-stream".into()
    }
}

fn is_in_quiet_hours(quiet_night_mode: bool) -> bool {
    if !quiet_night_mode {
        return false;
    }
    use chrono::Timelike;
    let hour = Local::now().hour();
    hour >= 21 || hour < 8
}

#[tauri::command]
pub fn get_app_version_info(state: State<'_, AppState>) -> Result<AppVersionInfo, String> {
    let portable_mode = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.portable_mode
    };
    Ok(updater::detect_app_version_info(portable_mode))
}

#[tauri::command]
pub async fn check_for_updates(
    state: State<'_, AppState>,
    mirror_url: Option<String>,
) -> Result<UpdateCheckResult, String> {
    let (portable_mode, saved_mirror) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let mirror = db
            .get_system_settings()
            .map(|s| s.update_mirror_url)
            .unwrap_or_default();
        (db.portable_mode, mirror)
    };
    let effective_mirror = mirror_url.unwrap_or(saved_mirror);
    let result = updater::check_for_updates_async(portable_mode, &effective_mirror).await?;

    if let Ok(mut check_slot) = state.last_update_check.lock() {
        *check_slot = Some(result.clone());
    }
    if let Ok(mut dl_slot) = state.last_downloaded_update.lock() {
        let should_clear = match dl_slot.as_ref() {
            Some(cached) => {
                !result.has_update
                    || cached.version != result.latest_version
                    || cached.sha256 != result.sha256
                    || cached.channel != result.channel
            }
            None => false,
        };
        if should_clear {
            *dl_slot = None;
        }
    }

    Ok(result)
}

#[tauri::command]
pub async fn download_update_package(
    app: AppHandle,
    state: State<'_, AppState>,
    version: String,
) -> Result<UpdateDownloadResult, String> {
    let trusted_check = {
        let guard = state
            .last_update_check
            .lock()
            .map_err(|_| "更新状态锁异常".to_string())?;
        guard.clone()
    }
    .ok_or_else(|| "尚未完成更新检查，请先点击「立即检查更新」".to_string())?;

    if !trusted_check.has_update || trusted_check.download_url.trim().is_empty() {
        return Err("当前没有可下载的新版本更新包".to_string());
    }
    if trusted_check.latest_version.trim() != version.trim() {
        return Err("请求下载的版本与最新检查结果不一致，请重新检查更新".to_string());
    }

    let task_cancel = {
        let mut slot = state
            .active_download_cancel
            .lock()
            .map_err(|_| "下载状态锁异常".to_string())?;
        if slot.is_some() {
            return Err("已有更新包正在下载，请等待或先取消".to_string());
        }
        let token = Arc::new(AtomicBool::new(false));
        *slot = Some(Arc::clone(&token));
        token
    };
    let _download_guard = ActiveDownloadGuard {
        slot: Arc::clone(&state.active_download_cancel),
        token: Arc::clone(&task_cancel),
    };

    let (data_dir, configured_mirror) = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let mirror = db
            .get_system_settings()
            .map(|s| s.update_mirror_url)
            .unwrap_or_default();
        (db.data_dir.clone(), mirror)
    };

    let downloaded = updater::download_update_package_async(
        &app,
        data_dir,
        task_cancel,
        trusted_check.download_url,
        trusted_check.latest_version,
        trusted_check.channel,
        trusted_check.file_name,
        trusted_check.sha256,
        trusted_check.size,
        configured_mirror,
    )
    .await?;

    if let Ok(mut dl_slot) = state.last_downloaded_update.lock() {
        *dl_slot = Some(downloaded.clone());
    }

    Ok(downloaded)
}

#[tauri::command]
pub fn cancel_update_download(state: State<'_, AppState>) -> Result<(), String> {
    if let Ok(slot) = state.active_download_cancel.lock() {
        if let Some(flag) = slot.as_ref() {
            flag.store(true, Ordering::SeqCst);
        }
    }
    Ok(())
}

#[tauri::command]
pub async fn install_downloaded_update(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<InstallUpdateResult, String> {
    let downloaded = {
        let guard = state
            .last_downloaded_update
            .lock()
            .map_err(|_| "下载缓存锁异常".to_string())?;
        guard.clone()
    };
    let last_check = {
        let guard = state
            .last_update_check
            .lock()
            .map_err(|_| "更新检查锁异常".to_string())?;
        guard.clone()
    };
    let db = Arc::clone(&state.db);
    updater::install_downloaded_update_async(&app, db, downloaded, last_check).await
}

#[tauri::command]
pub fn open_release_page(
    state: State<'_, AppState>,
    url: Option<String>,
) -> Result<String, String> {
    let configured_mirror = {
        let db = state.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.get_system_settings()
            .map(|s| s.update_mirror_url)
            .unwrap_or_default()
    };
    updater::open_release_page_validated(url.as_deref().unwrap_or(""), &configured_mirror)
}

fn build_encrypted_backup_bundle(
    db_arc: Arc<Mutex<Database>>,
    passphrase: String,
) -> Result<(String, String, BackupCounts, String), String> {
    crypto::validate_export_passphrase(&passphrase)?;
    let (payload, counts) = {
        let db = db_arc.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.export_config_backup_payload()?
    };
    let plaintext = serde_json::to_string(&payload)
        .map_err(|e| format!("序列化配置数据失败: {}", e))?;
    let now = Local::now();
    let created_at = now.to_rfc3339();
    let file_name = format!("linenmail-backup-{}.linenbackup", now.format("%Y%m%d-%H%M%S"));
    let encrypted = crypto::encrypt_backup_envelope(
        &plaintext,
        &passphrase,
        &created_at,
        env!("CARGO_PKG_VERSION"),
    )?;
    Ok((file_name, encrypted, counts, created_at))
}

#[tauri::command]
pub async fn export_encrypted_backup_text(
    app: AppHandle,
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<BackupExportResult, String> {
    crypto::validate_export_passphrase(&passphrase)?;
    let db_arc = Arc::clone(&state.db);
    let app_for_blocking = app.clone();

    tokio::task::spawn_blocking(move || {
        let (file_name, encrypted, counts, created_at) =
            build_encrypted_backup_bundle(db_arc, passphrase)?;

        #[cfg(not(desktop))]
        let saved_path: Option<String> = {
            let safe_name = sanitize_filename(&file_name);
            let target_dir = app_for_blocking
                .path()
                .download_dir()
                .ok()
                .or_else(|| {
                    app_for_blocking
                        .path()
                        .app_data_dir()
                        .ok()
                        .map(|d| d.join("backups"))
                });
            if let Some(dir) = target_dir {
                if fs::create_dir_all(&dir).is_ok() {
                    let candidate = dir.join(&safe_name);
                    if fs::write(&candidate, encrypted.as_bytes()).is_ok() {
                        Some(candidate.to_string_lossy().to_string())
                    } else {
                        None
                    }
                } else {
                    None
                }
            } else {
                None
            }
        };

        #[cfg(desktop)]
        let saved_path: Option<String> = {
            let _ = &app_for_blocking;
            None
        };

        Ok(BackupExportResult {
            file_name,
            saved_path,
            content: Some(encrypted),
            counts,
            created_at,
        })
    })
    .await
    .map_err(|e| format!("加密配置备份任务异常: {}", e))?
}

#[tauri::command]
pub async fn export_encrypted_backup_desktop(
    app: AppHandle,
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<Option<BackupExportResult>, String> {
    #[cfg(not(desktop))]
    {
        export_encrypted_backup_text(app, state, passphrase)
            .await
            .map(Some)
    }

    #[cfg(desktop)]
    {
        crypto::validate_export_passphrase(&passphrase)?;
        let db_arc = Arc::clone(&state.db);
        let app_for_blocking = app.clone();

        tokio::task::spawn_blocking(move || {
            let (file_name, encrypted, counts, created_at) =
                build_encrypted_backup_bundle(db_arc, passphrase)?;

            let picked = app_for_blocking
                .dialog()
                .file()
                .set_title("导出素笺加密配置备份")
                .set_file_name(&file_name)
                .add_filter("素笺加密备份", &["linenbackup", "json"])
                .blocking_save_file();

            let Some(file_path) = picked else {
                return Ok(None);
            };
            let path = file_path
                .into_path()
                .map_err(|e| format!("无法解析备份保存路径: {}", e))?;
            fs::write(&path, encrypted.as_bytes())
                .map_err(|e| format!("写入加密备份文件失败: {}", e))?;

            let actual_file_name = path
                .file_name()
                .and_then(|s| s.to_str())
                .map(|s| s.to_string())
                .unwrap_or(file_name);

            Ok(Some(BackupExportResult {
                file_name: actual_file_name,
                saved_path: Some(path.to_string_lossy().to_string()),
                content: None,
                counts,
                created_at,
            }))
        })
        .await
        .map_err(|e| format!("导出加密备份任务异常: {}", e))?
    }
}

#[tauri::command]
pub async fn pick_encrypted_backup_desktop(
    app: AppHandle,
) -> Result<Option<PickedBackupFile>, String> {
    #[cfg(not(desktop))]
    {
        let _ = app;
        Err("MOBILE_USE_NATIVE_PICKER".to_string())
    }

    #[cfg(desktop)]
    {
        let app_for_blocking = app.clone();
        tokio::task::spawn_blocking(move || {
            let picked = app_for_blocking
                .dialog()
                .file()
                .set_title("选择素笺加密配置备份")
                .add_filter("素笺加密备份", &["linenbackup", "json", "txt"])
                .blocking_pick_file();

            let Some(file_path) = picked else {
                return Ok(None);
            };
            let path = file_path
                .into_path()
                .map_err(|e| format!("无法解析所选备份文件路径: {}", e))?;

            let meta_fs = fs::metadata(&path)
                .map_err(|e| format!("无法读取备份文件信息: {}", e))?;
            if meta_fs.len() > crypto::BACKUP_MAX_RAW_BYTES as u64 {
                return Err("备份文件体积超过 16 MB 上限，已拒绝读取".to_string());
            }

            let content = fs::read_to_string(&path)
                .map_err(|e| format!("读取备份文件失败（请确认为 UTF-8 编码）: {}", e))?;
            let meta = crypto::inspect_backup_envelope(&content)?;
            let file_name = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("backup.linenbackup")
                .to_string();

            Ok(Some(PickedBackupFile {
                file_name,
                content,
                created_at: meta.created_at,
                app_version: meta.app_version,
            }))
        })
        .await
        .map_err(|e| format!("读取备份文件任务异常: {}", e))?
    }
}

#[tauri::command]
pub async fn import_encrypted_backup_text(
    state: State<'_, AppState>,
    content: String,
    passphrase: String,
    mode: String,
) -> Result<BackupImportSummary, String> {
    let normalized_mode = mode.trim().to_string();
    if normalized_mode != "merge" && normalized_mode != "replace" {
        return Err("不支持的恢复策略（仅允许 merge 或 replace）".to_string());
    }
    if passphrase.is_empty() {
        return Err("请输入备份解密口令".to_string());
    }

    let db_arc = Arc::clone(&state.db);
    tokio::task::spawn_blocking(move || {
        let (plaintext, meta) = crypto::decrypt_backup_envelope(&content, &passphrase)?;
        let payload: ConfigBackupPayload = serde_json::from_str(&plaintext)
            .map_err(|_| "备份内容结构无效或已损坏，无法恢复配置".to_string())?;
        let db = db_arc.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.import_config_backup_payload(
            &payload,
            &normalized_mode,
            &meta.created_at,
            &meta.app_version,
        )
    })
    .await
    .map_err(|e| format!("恢复加密备份任务异常: {}", e))?
}

#[cfg(desktop)]
pub fn restore_and_focus_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[tauri::command]
pub fn start_window_drag(
    app: AppHandle,
    unmaximize_if_needed: Option<bool>,
    cursor_x_ratio: Option<f64>,
) -> Result<(), String> {
    #[cfg(not(desktop))]
    {
        let _ = (app, unmaximize_if_needed, cursor_x_ratio);
        Ok(())
    }

    #[cfg(desktop)]
    {
        let Some(win) = app.get_webview_window("main") else {
            return Ok(());
        };
        if win.is_minimized().unwrap_or(false) {
            let _ = win.unminimize();
        }
        if !win.is_focused().unwrap_or(true) {
            let _ = win.set_focus();
        }
        if unmaximize_if_needed.unwrap_or(false) && win.is_maximized().unwrap_or(false) {
            let cursor_pos = win.cursor_position().ok();
            let _ = win.unmaximize();
            let outer_size = win.outer_size().ok();
            if let (Some(cursor_pos), Some(outer_size)) = (cursor_pos, outer_size) {
                let ratio = cursor_x_ratio
                    .filter(|v| v.is_finite())
                    .unwrap_or(0.5)
                    .clamp(0.15, 0.85);
                let monitor_top = win
                    .current_monitor()
                    .ok()
                    .flatten()
                    .map(|m| m.position().y as f64)
                    .unwrap_or(0.0);
                let target_x = (cursor_pos.x - (outer_size.width as f64) * ratio).round() as i32;
                let target_y = (cursor_pos.y - 16.0).round().max(monitor_top) as i32;
                let _ = win.set_position(tauri::Position::Physical(
                    tauri::PhysicalPosition::new(target_x, target_y),
                ));
            }
        }
        win.start_dragging()
            .map_err(|e| format!("窗口拖动启动失败: {}", e))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mail_protocol::SyncedMailNotification;

    fn make_notif(
        email_id: &str,
        rule_id: Option<&str>,
        notify_color: Option<&str>,
        notify_style: Option<&str>,
    ) -> SyncedMailNotification {
        SyncedMailNotification {
            email_id: email_id.to_string(),
            account_id: None,
            sender: "测试发件人".to_string(),
            sender_email: "test@example.com".to_string(),
            initials: "测".to_string(),
            subject: email_id.to_string(),
            preview: "preview".to_string(),
            time_label: "10:00".to_string(),
            folder: "inbox".to_string(),
            tag: None,
            has_attachment: false,
            rule_id: rule_id.map(str::to_string),
            rule_name: rule_id.map(str::to_string),
            notify_color: notify_color.map(str::to_string),
            notify_style: notify_style.map(str::to_string),
        }
    }

    fn make_label(name: &str, dot_class: &str) -> LabelItem {
        LabelItem {
            id: format!("lbl-{}", name),
            name: name.to_string(),
            count: 0,
            dot_class: dot_class.to_string(),
        }
    }

    #[test]
    fn test_map_label_dot_class_to_notify_color() {
        assert_eq!(map_label_dot_class_to_notify_color("bg-light-secondary"), "jade");
        assert_eq!(map_label_dot_class_to_notify_color("bg-emerald-600"), "jade");
        assert_eq!(map_label_dot_class_to_notify_color("bg-amber-500"), "amber");
        assert_eq!(map_label_dot_class_to_notify_color("bg-amber-600"), "amber");
        assert_eq!(map_label_dot_class_to_notify_color("bg-light-tertiary"), "cobalt");
        assert_eq!(map_label_dot_class_to_notify_color("bg-purple-600"), "obsidian");
        assert_eq!(map_label_dot_class_to_notify_color("bg-rose-600"), "crimson");
        assert_eq!(map_label_dot_class_to_notify_color("bg-red-600"), "crimson");
        assert_eq!(map_label_dot_class_to_notify_color("bg-light-primary"), "terracotta");
        assert_eq!(map_label_dot_class_to_notify_color("unknown-class"), "terracotta");
    }

    #[test]
    fn test_resolve_incoming_toast_appearance_three_tiers() {
        let labels = vec![
            make_label("财务发票", "bg-emerald-600"),
            make_label("法务公函", "bg-light-tertiary"),
            make_label("VIP 客户", "bg-purple-600"),
        ];

        // Tier 1: Explicit custom filter rule style takes precedence
        let mut custom = make_notif("m1", Some("r1"), Some("crimson"), Some("urgent"));
        custom.tag = Some("财务发票".to_string());
        assert_eq!(
            resolve_incoming_toast_appearance(&custom, &labels),
            ("crimson".to_string(), "urgent".to_string())
        );

        // Tier 1 partial: custom style only + tag falls back to label color
        let mut custom_style_only = make_notif("m1b", Some("r1b"), None, Some("wax-seal"));
        custom_style_only.tag = Some("财务发票".to_string());
        assert_eq!(
            resolve_incoming_toast_appearance(&custom_style_only, &labels),
            ("jade".to_string(), "wax-seal".to_string())
        );

        // Tier 2: Personal label without custom style maps dot_class -> color + letterpress
        let mut tagged_cobalt = make_notif("m2", Some("r2"), None, None);
        tagged_cobalt.tag = Some("法务公函".to_string());
        assert_eq!(
            resolve_incoming_toast_appearance(&tagged_cobalt, &labels),
            ("cobalt".to_string(), "letterpress".to_string())
        );

        let mut tagged_obsidian = make_notif("m2b", None, None, None);
        tagged_obsidian.tag = Some("VIP 客户".to_string());
        assert_eq!(
            resolve_incoming_toast_appearance(&tagged_obsidian, &labels),
            ("obsidian".to_string(), "letterpress".to_string())
        );

        let mut tagged_unknown = make_notif("m2c", None, None, None);
        tagged_unknown.tag = Some("未配置标签".to_string());
        assert_eq!(
            resolve_incoming_toast_appearance(&tagged_unknown, &labels),
            ("terracotta".to_string(), "letterpress".to_string())
        );

        // Tier 3: Ordinary incoming mail uses fixed low-key terracotta + minimal
        let normal = make_notif("m3", None, None, None);
        assert_eq!(
            resolve_incoming_toast_appearance(&normal, &labels),
            ("terracotta".to_string(), "minimal".to_string())
        );
    }

    #[test]
    fn test_select_top_incoming_notifications_preserves_urgent_over_normal() {
        let items = vec![
            make_notif("m0-urgent", Some("r1"), Some("crimson"), Some("urgent")),
            make_notif("m1-normal-old", None, None, None),
            make_notif("m2-wax", Some("r2"), Some("amber"), Some("wax-seal")),
            make_notif("m3-normal-mid", None, None, None),
            make_notif("m4-follow-default", Some("r3"), None, None),
            make_notif("m5-normal-latest", None, None, None),
        ];

        let top = select_top_incoming_notifications(&items, 3);
        let ids: Vec<&str> = top.into_iter().map(|n| n.email_id.as_str()).collect();
        assert_eq!(ids, vec!["m0-urgent", "m2-wax", "m4-follow-default"]);
    }

    #[test]
    fn test_select_top_incoming_notifications_prioritizes_tagged_mail_over_normal() {
        let mut tagged = make_notif("m-tagged", None, None, None);
        tagged.tag = Some("财务发票".to_string());
        let items = vec![
            tagged,
            make_notif("m1-normal", None, None, None),
            make_notif("m2-normal", None, None, None),
            make_notif("m3-normal", None, None, None),
        ];

        let top = select_top_incoming_notifications(&items, 3);
        let ids: Vec<&str> = top.into_iter().map(|n| n.email_id.as_str()).collect();
        assert_eq!(ids, vec!["m-tagged", "m3-normal", "m2-normal"]);
    }

    #[test]
    fn test_select_top_incoming_notifications_keeps_latest_within_same_tier() {
        let items = vec![
            make_notif("n0", None, None, None),
            make_notif("n1", None, None, None),
            make_notif("n2", None, None, None),
            make_notif("n3", None, None, None),
        ];

        let top = select_top_incoming_notifications(&items, 3);
        let ids: Vec<&str> = top.into_iter().map(|n| n.email_id.as_str()).collect();
        assert_eq!(ids, vec!["n3", "n2", "n1"]);
    }
}
