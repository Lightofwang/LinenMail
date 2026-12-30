use crate::carddav::{parse_csv_contacts, parse_vcards, sync_carddav_contacts_async};
use crate::crypto;
use crate::db::{
    format_bytes, sanitize_filename, AccountSecretRecord, ConfigBackupPayload, Database,
};
use crate::mail_protocol::{
    build_renamed_raw_folder_name, classify_imap_folder, create_imap_folder_blocking,
    decode_imap_utf7, delete_imap_folder_blocking, expunge_email_from_imap_blocking,
    expunge_emails_batch_blocking, fetch_email_full_content_blocking, load_older_emails_blocking,
    mark_mailbox_all_read_blocking, move_email_to_folder_blocking,
    move_emails_to_folder_batch_blocking, refetch_attachment_blocking,
    refresh_imap_folders_blocking, rename_imap_folder_blocking, send_email_blocking,
    sync_account_blocking, sync_flag_to_imap_blocking, sync_flags_batch_to_imap_blocking,
    sync_imap_folder_blocking, test_connection_blocking, SyncedMailNotification,
};
use crate::models::*;
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use chrono::Local;
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use uuid::Uuid;

/// Outcome of an incremental account sync. Platform shells (Tauri / HarmonyOS)
/// inspect `incoming_notifications`, `notify_enabled`, and `quiet_night_mode`
/// to dispatch platform-native toasts or system notifications and emit UI events.
#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncOutcome {
    pub summary: SyncSummary,
    pub incoming_notifications: Vec<SyncedMailNotification>,
    pub notify_enabled: bool,
    pub quiet_night_mode: bool,
}

/// Platform-independent core engine shared by Tauri (Windows/macOS/Android)
/// and future HarmonyOS NEXT (`linenmail-ohos` N-API) shells.
#[derive(Clone)]
pub struct MailEngine {
    db: Arc<Mutex<Database>>,
    sync_lock: Arc<tokio::sync::Mutex<()>>,
}

impl MailEngine {
    pub fn open(data_dir: PathBuf, portable_mode: bool) -> Result<Self, String> {
        let db = Database::open(data_dir, portable_mode)?;
        Ok(Self::from_database(db))
    }

    pub fn initialize_with_dirs(candidate_dirs: Vec<PathBuf>) -> Result<Self, String> {
        let db = Database::initialize_with_dirs(candidate_dirs)?;
        Ok(Self::from_database(db))
    }

    pub fn from_database(db: Database) -> Self {
        Self::from_shared_db(Arc::new(Mutex::new(db)))
    }

    pub fn from_shared_db(db: Arc<Mutex<Database>>) -> Self {
        Self {
            db,
            sync_lock: Arc::new(tokio::sync::Mutex::new(())),
        }
    }

    pub fn db(&self) -> Arc<Mutex<Database>> {
        Arc::clone(&self.db)
    }

    pub fn data_dir(&self) -> Result<PathBuf, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        Ok(db.data_dir.clone())
    }

    pub fn portable_mode(&self) -> Result<bool, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        Ok(db.portable_mode)
    }

    // -------------------------------------------------------------------------
    // Workspace & Search
    // -------------------------------------------------------------------------

    pub fn get_workspace_snapshot(&self) -> Result<WorkspaceSnapshot, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.get_workspace_snapshot()
    }

    pub fn search_emails(
        &self,
        query: &str,
        account_id: Option<&str>,
        limit: Option<usize>,
    ) -> Result<Vec<EmailItem>, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let capped = limit.unwrap_or(200).clamp(1, 500);
        db.search_emails(query, account_id, capped)
    }

    // -------------------------------------------------------------------------
    // Accounts
    // -------------------------------------------------------------------------

    pub async fn test_account_connection(
        input: TestConnectionInput,
    ) -> Result<TestConnectionResult, String> {
        tokio::task::spawn_blocking(move || test_connection_blocking(&input))
            .await
            .map_err(|e| format!("连接测试任务中断: {}", e))
    }

    pub fn save_account(&self, input: &AccountConfigInput) -> Result<ConnectedAccount, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.save_account(input)
    }

    pub fn set_default_account(&self, account_id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.set_default_account(account_id)
    }

    pub fn delete_account(&self, account_id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.delete_account(account_id)
    }

    // -------------------------------------------------------------------------
    // Sync & IMAP Folders
    // -------------------------------------------------------------------------

    pub async fn sync_all_accounts(&self) -> Result<SyncOutcome, String> {
        let _sync_guard = self.sync_lock.lock().await;

        let accounts = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            db.list_accounts_with_secrets()?
        };

        let (notify_enabled, quiet_night_mode) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let settings = db.get_system_settings()?;
            let profile = db.get_user_profile()?;
            (settings.desktop_notifications, profile.quiet_night_mode)
        };

        let db_for_task = Arc::clone(&self.db);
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
        let summary = SyncSummary {
            fetched_count,
            new_unread_count,
            synced_accounts,
            errors,
            synced_at: Local::now().format("%H:%M:%S").to_string(),
        };

        Ok(SyncOutcome {
            summary,
            incoming_notifications: notifications,
            notify_enabled,
            quiet_night_mode,
        })
    }

    pub async fn sync_account(&self, account_id: String) -> Result<SyncOutcome, String> {
        let _sync_guard = self.sync_lock.lock().await;

        let target_account = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            db.list_accounts_with_secrets()?
                .into_iter()
                .find(|a| a.account.id == account_id && a.account.has_credentials)
        };

        let Some(acc) = target_account else {
            return Ok(SyncOutcome {
                summary: SyncSummary {
                    fetched_count: 0,
                    new_unread_count: 0,
                    synced_accounts: 0,
                    errors: vec![],
                    synced_at: Local::now().format("%H:%M:%S").to_string(),
                },
                incoming_notifications: vec![],
                notify_enabled: false,
                quiet_night_mode: false,
            });
        };

        let (notify_enabled, quiet_night_mode) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let settings = db.get_system_settings()?;
            let profile = db.get_user_profile()?;
            (settings.desktop_notifications, profile.quiet_night_mode)
        };

        let db_for_task = Arc::clone(&self.db);
        let (fetched_count, errors, notifications) = tokio::task::spawn_blocking(move || {
            match sync_account_blocking(&db_for_task, &acc) {
                Ok((cnt, ns)) => (cnt, vec![], ns),
                Err(e) => (0, vec![format!("{}: {}", acc.account.email, e)], vec![]),
            }
        })
        .await
        .map_err(|e| format!("实时推送同步任务中断: {}", e))?;

        let new_unread_count = notifications.len();
        let summary = SyncSummary {
            fetched_count,
            new_unread_count,
            synced_accounts: 1,
            errors,
            synced_at: Local::now().format("%H:%M:%S").to_string(),
        };

        Ok(SyncOutcome {
            summary,
            incoming_notifications: notifications,
            notify_enabled,
            quiet_night_mode,
        })
    }

    pub async fn load_older_emails(
        &self,
        batch_size: Option<usize>,
        folder_key: Option<String>,
        account_id: Option<String>,
    ) -> Result<LoadOlderResult, String> {
        let limit = batch_size.unwrap_or(100).clamp(10, 200);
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
                    let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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
                let db_for_task = Arc::clone(&self.db);
                return tokio::task::spawn_blocking(move || -> Result<LoadOlderResult, String> {
                    let mut total_fetched = 0usize;
                    let mut total_remaining = 0usize;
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
                            Ok((fetched, has_more, remaining)) => {
                                total_fetched += fetched;
                                total_remaining += remaining;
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
                        remaining_count: Some(total_remaining),
                    })
                })
                .await
                .map_err(|e| format!("加载历史邮件任务中断: {}", e))?;
            }

            let (acc_opt, folder_opt) = {
                let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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
                    remaining_count: Some(0),
                });
            };
            let db_for_task = Arc::clone(&self.db);
            let (fetched_count, has_more, remaining_count) = tokio::task::spawn_blocking(move || {
                load_older_emails_blocking(
                    &db_for_task,
                    &acc,
                    limit,
                    &folder.folder_key,
                    &folder.raw_name,
                )
            })
            .await
            .map_err(|e| format!("加载历史邮件任务中断: {}", e))??;

            return Ok(LoadOlderResult {
                fetched_count,
                has_more,
                errors: vec![],
                remaining_count: Some(remaining_count),
            });
        }

        let accounts = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            db.list_accounts_with_secrets()?
        };

        let db_for_task = Arc::clone(&self.db);
        let (fetched_count, has_more, remaining_count, errors) = tokio::task::spawn_blocking(move || {
            let mut total_fetched = 0usize;
            let mut total_remaining = 0usize;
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
                    Ok((cnt, more, remaining)) => {
                        total_fetched += cnt;
                        total_remaining += remaining;
                        if more {
                            any_has_more = true;
                        }
                    }
                    Err(e) => errs.push(format!("{}: {}", acc.account.email, e)),
                }
            }
            (total_fetched, any_has_more, total_remaining, errs)
        })
        .await
        .map_err(|e| format!("加载历史邮件任务中断: {}", e))?;

        Ok(LoadOlderResult {
            fetched_count,
            has_more,
            errors,
            remaining_count: Some(remaining_count),
        })
    }

    pub async fn refresh_imap_folders(&self) -> Result<Vec<ImapFolderItem>, String> {
        let accounts = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            db.list_accounts_with_secrets()?
        };
        let db_for_task = Arc::clone(&self.db);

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

    pub async fn sync_imap_folder(&self, folder_id: String) -> Result<usize, String> {
        let (acc, folder) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let folder = db
                .get_imap_folder(&folder_id)?
                .ok_or_else(|| "未找到对应的邮箱文件夹".to_string())?;
            let acc = db
                .get_account_with_secret(Some(&folder.account_id))?
                .ok_or_else(|| "未找到该文件夹所属的邮箱账户".to_string())?;
            (acc, folder)
        };
        let db_for_task = Arc::clone(&self.db);
        tokio::task::spawn_blocking(move || sync_imap_folder_blocking(&db_for_task, &acc, &folder))
            .await
            .map_err(|e| format!("同步文件夹任务中断: {}", e))?
    }

    pub async fn create_imap_folder(
        &self,
        folder_name: String,
        account_id: Option<String>,
    ) -> Result<ImapFolderItem, String> {
        let acc = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            db.get_account_with_secret(account_id.as_deref())?
                .ok_or_else(|| "请先连接一个邮箱账户后再新建文件夹".to_string())?
        };
        let db_for_task = Arc::clone(&self.db);
        tokio::task::spawn_blocking(move || {
            create_imap_folder_blocking(&db_for_task, &acc, &folder_name)
        })
        .await
        .map_err(|e| format!("创建文件夹任务中断: {}", e))?
    }

    pub async fn rename_imap_folder(
        &self,
        folder_id: String,
        new_name: String,
    ) -> Result<ImapFolderItem, String> {
        let clean_new = new_name.trim().to_string();
        if clean_new.is_empty() {
            return Err("新文件夹名称不能为空".into());
        }

        let (folder, acc_opt, preview_raw_name) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let folder = db
                .get_imap_folder(&folder_id)?
                .ok_or_else(|| "未找到对应的邮箱文件夹".to_string())?;
            if folder.kind != "custom" {
                return Err("系统默认文件夹不支持重命名".into());
            }
            let preview_raw =
                build_renamed_raw_folder_name(&folder.raw_name, &folder.delimiter, &clean_new)?;
            if preview_raw == folder.raw_name {
                return Err("新文件夹名称与当前名称相同".into());
            }
            let target_id = format!("{}:{}", folder.account_id, preview_raw);
            if target_id != folder.id && db.get_imap_folder(&target_id)?.is_some() {
                return Err("已存在同名文件夹".into());
            }
            let acc_opt = db.get_account_with_secret(Some(&folder.account_id))?;
            (folder, acc_opt, preview_raw)
        };

        let new_raw_name = if let Some(acc) = acc_opt {
            if acc.account.has_credentials {
                let old_raw = folder.raw_name.clone();
                let delim = folder.delimiter.clone();
                let leaf = clean_new.clone();
                tokio::task::spawn_blocking(move || {
                    rename_imap_folder_blocking(&acc, &old_raw, &delim, &leaf)
                })
                .await
                .map_err(|e| format!("重命名文件夹任务中断: {}", e))??
            } else {
                preview_raw_name
            }
        } else {
            preview_raw_name
        };

        let decoded_new = decode_imap_utf7(&new_raw_name);
        let (_, new_display_name) = classify_imap_folder(&new_raw_name, &decoded_new);
        let final_display = if new_display_name.trim().is_empty() {
            clean_new
        } else {
            new_display_name
        };

        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.rename_imap_folder_local(&folder.id, &new_raw_name, &final_display)
    }

    pub async fn delete_imap_folder(&self, folder_id: String) -> Result<(), String> {
        let (folder, acc_opt) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let folder = db
                .get_imap_folder(&folder_id)?
                .ok_or_else(|| "未找到对应的邮箱文件夹".to_string())?;
            if folder.kind != "custom" {
                return Err("系统默认文件夹不支持删除".into());
            }
            let acc_opt = db.get_account_with_secret(Some(&folder.account_id))?;
            (folder, acc_opt)
        };

        if let Some(acc) = acc_opt {
            if acc.account.has_credentials {
                let raw_name = folder.raw_name.clone();
                tokio::task::spawn_blocking(move || delete_imap_folder_blocking(&acc, &raw_name))
                    .await
                    .map_err(|e| format!("删除文件夹任务中断: {}", e))??;
            }
        }

        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.delete_imap_folder_local(&folder.id)
    }

    pub async fn move_email_to_folder(
        &self,
        email_id: String,
        target_folder_key: String,
    ) -> Result<(), String> {
        let (remote_info, target_mailbox_opt, stored_folder_key, is_archive) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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
            (
                (remote_ref, acc),
                target_mbx,
                resolved_key,
                target_folder_key == "archive",
            )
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

        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.move_email_folder(&email_id, &stored_folder_key, is_archive)
    }

    // -------------------------------------------------------------------------
    // Send, Scheduled Emails & Drafts
    // -------------------------------------------------------------------------

    pub async fn send_email(&self, payload: SendEmailPayload) -> Result<EmailItem, String> {
        let db_arc = Arc::clone(&self.db);
        tokio::task::spawn_blocking(move || send_email_blocking(&db_arc, &payload))
            .await
            .map_err(|e| format!("发信任务中断: {}", e))?
    }

    pub fn schedule_email(&self, item: ScheduledEmailItem) -> Result<ScheduledEmailItem, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let mut record = item;
        if record.id.is_empty() {
            record.id = format!("sched-{}", Uuid::new_v4());
        }
        record.status = "pending".into();
        db.add_scheduled_email(&record)?;
        Ok(record)
    }

    pub fn cancel_scheduled_email(&self, id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.cancel_scheduled_email(id)
    }

    pub async fn dispatch_due_scheduled_emails(&self) -> Vec<String> {
        let due_items = {
            let now_ms = Local::now().timestamp_millis();
            self.db
                .lock()
                .ok()
                .and_then(|db| db.list_due_scheduled_emails(now_ms).ok())
                .unwrap_or_default()
        };

        let mut sent_ids = Vec::new();
        for item in due_items {
            let db_send = Arc::clone(&self.db);
            let payload = SendEmailPayload {
                account_id: item.account_id.clone(),
                recipients: item.recipients.clone(),
                cc: item.cc.clone(),
                subject: item.subject.clone(),
                body: item.body.clone(),
                body_html: item.body_html.clone(),
                attachments: item.attachments.clone(),
                inline_images: item.inline_images.clone(),
                in_reply_to: item.in_reply_to.clone(),
                references: item.references.clone(),
            };
            let send_res =
                tokio::task::spawn_blocking(move || send_email_blocking(&db_send, &payload)).await;
            if let Ok(Ok(_)) = send_res {
                if let Ok(db) = self.db.lock() {
                    let _ = db.mark_scheduled_status(&item.id, "sent");
                }
                sent_ids.push(item.id);
            }
        }
        sent_ids
    }

    pub fn save_draft(&self, draft: DraftItem) -> Result<DraftItem, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let mut d = draft;
        if d.id.is_empty() {
            d.id = format!("draft-{}", Uuid::new_v4());
        }
        d.updated_at = Local::now().format("%H:%M").to_string();
        db.save_draft(&d)?;
        Ok(d)
    }

    pub fn delete_draft(&self, id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.delete_draft(id)
    }

    // -------------------------------------------------------------------------
    // Email Flags, Deletion & Rich HTML Fetch
    // -------------------------------------------------------------------------

    pub async fn update_email_flags(
        &self,
        email_id: String,
        unread: Option<bool>,
        starred: Option<bool>,
        archived: Option<bool>,
        tag: Option<String>,
    ) -> Result<(), String> {
        let remote_info = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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
                cmds.push(if s {
                    "+FLAGS (\\Flagged)"
                } else {
                    "-FLAGS (\\Flagged)"
                });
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

    pub async fn mark_email_read_and_sync(&self, email_id: String) -> Result<(), String> {
        let remote_info = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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
        Ok(())
    }

    pub async fn delete_email(&self, email_id: String) -> Result<bool, String> {
        let (already_in_trash, remote_info, target_trash_mailbox) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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
                        let _ =
                            move_email_to_folder_blocking(&acc, &source_mailbox, uid, &target_mbx);
                    });
                }
            }
        }

        Ok(already_in_trash)
    }

    pub async fn permanent_delete_email(&self, email_id: String) -> Result<(), String> {
        let remote_info = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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

    pub async fn empty_trash(&self, account_id: Option<String>) -> Result<usize, String> {
        let scoped_aid = account_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);
        let (count, grouped_remote) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let trash_items = db.list_trash_emails_for_empty(scoped_aid.as_deref())?;
            if trash_items.is_empty() {
                return Ok(0);
            }
            let ids: Vec<String> = trash_items.iter().map(|(id, _)| id.clone()).collect();
            let mut by_account: HashMap<String, Vec<(u32, String)>> = HashMap::new();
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

    pub async fn mark_folder_all_read(
        &self,
        folder_key: String,
        account_id: Option<String>,
    ) -> Result<usize, String> {
        let clean_folder = folder_key.trim().to_string();
        if clean_folder.is_empty() || clean_folder == "drafts" {
            return Ok(0);
        }
        let scoped_aid = account_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "all")
            .map(str::to_string);

        let (local_updated, remote_targets) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let updated = db.mark_folder_all_read_local(&clean_folder, scoped_aid.as_deref())?;

            let mut targets: Vec<(AccountSecretRecord, String)> = Vec::new();
            let mut seen: std::collections::HashSet<(String, String)> =
                std::collections::HashSet::new();

            if clean_folder.starts_with("imap:") {
                if let Some(folder) = db.get_imap_folder(&clean_folder)? {
                    let matches_scope = scoped_aid
                        .as_deref()
                        .map(|aid| aid == folder.account_id)
                        .unwrap_or(true);
                    if matches_scope {
                        if let Some(acc) = db.get_account_with_secret(Some(&folder.account_id))? {
                            if acc.account.has_credentials
                                && seen.insert((acc.account.id.clone(), folder.raw_name.clone()))
                            {
                                targets.push((acc, folder.raw_name));
                            }
                        }
                    }
                }
            } else if clean_folder == "inbox" {
                for acc in db.list_accounts_with_secrets()? {
                    if !acc.account.has_credentials {
                        continue;
                    }
                    if let Some(ref aid) = scoped_aid {
                        if &acc.account.id != aid {
                            continue;
                        }
                    }
                    if seen.insert((acc.account.id.clone(), "INBOX".to_string())) {
                        targets.push((acc, "INBOX".to_string()));
                    }
                }
            } else if matches!(
                clean_folder.as_str(),
                "sent" | "archive" | "trash" | "junk"
            ) {
                for folder in db.list_imap_folders_by_kind(&clean_folder)? {
                    if let Some(ref aid) = scoped_aid {
                        if &folder.account_id != aid {
                            continue;
                        }
                    }
                    if let Some(acc) = db.get_account_with_secret(Some(&folder.account_id))? {
                        if acc.account.has_credentials
                            && seen.insert((acc.account.id.clone(), folder.raw_name.clone()))
                        {
                            targets.push((acc, folder.raw_name));
                        }
                    }
                }
            }

            (updated, targets)
        };

        let remote_marked = if !remote_targets.is_empty() {
            tokio::task::spawn_blocking(move || {
                let mut total_remote = 0usize;
                for (acc, mailbox) in remote_targets {
                    match mark_mailbox_all_read_blocking(&acc, &mailbox) {
                        Ok(n) => total_remote += n,
                        Err(err) => {
                            eprintln!(
                                "[mark_folder_all_read] {} ({}) failed: {}",
                                acc.account.email, mailbox, err
                            );
                        }
                    }
                }
                total_remote
            })
            .await
            .unwrap_or(0)
        } else {
            0
        };

        Ok(local_updated.max(remote_marked))
    }

    pub async fn batch_operate_emails(
        &self,
        email_ids: Vec<String>,
        action: String,
        value: Option<String>,
    ) -> Result<usize, String> {
        let clean_action = action.trim().to_string();
        if !matches!(
            clean_action.as_str(),
            "mark_read" | "mark_unread" | "archive" | "delete" | "move_folder" | "set_tag"
        ) {
            return Err(format!("不支持的批量操作类型: {}", clean_action));
        }

        let clean_ids: Vec<String> = email_ids
            .into_iter()
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect();
        if clean_ids.is_empty() {
            return Ok(0);
        }

        let (affected, flag_tasks, move_tasks, expunge_tasks) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let remote_refs = db.collect_email_remote_refs(&clean_ids)?;

            let mut acc_cache: HashMap<String, Option<AccountSecretRecord>> = HashMap::new();
            let mut flag_groups: HashMap<String, Vec<(u32, String)>> = HashMap::new();
            let mut move_groups: HashMap<(String, String), Vec<(u32, String)>> = HashMap::new();
            let mut expunge_groups: HashMap<String, Vec<(u32, String)>> = HashMap::new();

            match clean_action.as_str() {
                "mark_read" | "mark_unread" => {
                    for (_, _, remote_opt) in remote_refs {
                        if let Some((aid, uid, mbx)) = remote_opt {
                            flag_groups.entry(aid).or_default().push((uid, mbx));
                        }
                    }
                }
                "archive" => {
                    for (_, _, remote_opt) in remote_refs {
                        if let Some((aid, uid, mbx)) = remote_opt {
                            if let Some(target_folder) = db.get_imap_folder_by_kind(&aid, "archive")? {
                                move_groups
                                    .entry((aid, target_folder.raw_name))
                                    .or_default()
                                    .push((uid, mbx));
                            }
                        }
                    }
                }
                "move_folder" => {
                    let target = value
                        .as_deref()
                        .map(str::trim)
                        .filter(|s| !s.is_empty())
                        .ok_or_else(|| "批量移动缺少目标文件夹".to_string())?;

                    let custom_target = if target.starts_with("imap:") {
                        db.get_imap_folder(target)?
                    } else {
                        None
                    };

                    for (_, _, remote_opt) in remote_refs {
                        if let Some((aid, uid, mbx)) = remote_opt {
                            let target_raw_opt = if target == "inbox" {
                                Some("INBOX".to_string())
                            } else if matches!(target, "sent" | "archive" | "trash" | "junk") {
                                db.get_imap_folder_by_kind(&aid, target)?
                                    .map(|f| f.raw_name)
                            } else if let Some(ref cf) = custom_target {
                                if cf.account_id == aid {
                                    Some(cf.raw_name.clone())
                                } else {
                                    None
                                }
                            } else {
                                None
                            };

                            if let Some(target_raw) = target_raw_opt {
                                move_groups
                                    .entry((aid, target_raw))
                                    .or_default()
                                    .push((uid, mbx));
                            }
                        }
                    }
                }
                "delete" => {
                    for (_, current_folder, remote_opt) in remote_refs {
                        let Some((aid, uid, mbx)) = remote_opt else {
                            continue;
                        };
                        if db.is_trash_folder_key(&current_folder) {
                            expunge_groups.entry(aid).or_default().push((uid, mbx));
                        } else if let Some(trash_folder) = db.get_imap_folder_by_kind(&aid, "trash")? {
                            move_groups
                                .entry((aid, trash_folder.raw_name))
                                .or_default()
                                .push((uid, mbx));
                        }
                    }
                }
                _ => {}
            }

            let mut resolved_flags: Vec<(AccountSecretRecord, Vec<(u32, String)>)> = Vec::new();
            for (aid, items) in flag_groups {
                let acc_opt = match acc_cache.get(&aid) {
                    Some(v) => v.clone(),
                    None => {
                        let fetched = db.get_account_with_secret(Some(&aid))?;
                        acc_cache.insert(aid, fetched.clone());
                        fetched
                    }
                };
                if let Some(acc) = acc_opt {
                    if acc.account.has_credentials && !items.is_empty() {
                        resolved_flags.push((acc, items));
                    }
                }
            }

            let mut resolved_moves: Vec<(AccountSecretRecord, Vec<(u32, String)>, String)> =
                Vec::new();
            for ((aid, target_raw), items) in move_groups {
                let acc_opt = match acc_cache.get(&aid) {
                    Some(v) => v.clone(),
                    None => {
                        let fetched = db.get_account_with_secret(Some(&aid))?;
                        acc_cache.insert(aid, fetched.clone());
                        fetched
                    }
                };
                if let Some(acc) = acc_opt {
                    if acc.account.has_credentials && !items.is_empty() {
                        resolved_moves.push((acc, items, target_raw));
                    }
                }
            }

            let mut resolved_expunges: Vec<(AccountSecretRecord, Vec<(u32, String)>)> = Vec::new();
            for (aid, items) in expunge_groups {
                let acc_opt = match acc_cache.get(&aid) {
                    Some(v) => v.clone(),
                    None => {
                        let fetched = db.get_account_with_secret(Some(&aid))?;
                        acc_cache.insert(aid, fetched.clone());
                        fetched
                    }
                };
                if let Some(acc) = acc_opt {
                    if acc.account.has_credentials && !items.is_empty() {
                        resolved_expunges.push((acc, items));
                    }
                }
            }

            let affected =
                db.batch_update_emails_local(&clean_ids, &clean_action, value.as_deref())?;
            (affected, resolved_flags, resolved_moves, resolved_expunges)
        };

        if !flag_tasks.is_empty() || !move_tasks.is_empty() || !expunge_tasks.is_empty() {
            let is_mark_read = clean_action == "mark_read";
            let _ = tokio::task::spawn_blocking(move || {
                for (acc, items) in flag_tasks {
                    let res = if is_mark_read {
                        sync_flags_batch_to_imap_blocking(&acc, &items, &["\\Seen"], &[])
                    } else {
                        sync_flags_batch_to_imap_blocking(&acc, &items, &[], &["\\Seen"])
                    };
                    if let Err(err) = res {
                        eprintln!(
                            "[batch_operate_emails] flag sync for {} failed: {}",
                            acc.account.email, err
                        );
                    }
                }
                for (acc, items, target_raw) in move_tasks {
                    if let Err(err) = move_emails_to_folder_batch_blocking(&acc, &items, &target_raw)
                    {
                        eprintln!(
                            "[batch_operate_emails] move sync for {} -> {} failed: {}",
                            acc.account.email, target_raw, err
                        );
                    }
                }
                for (acc, items) in expunge_tasks {
                    if let Err(err) = expunge_emails_batch_blocking(&acc, &items) {
                        eprintln!(
                            "[batch_operate_emails] expunge sync for {} failed: {}",
                            acc.account.email, err
                        );
                    }
                }
            })
            .await;
        }

        Ok(affected)
    }

    pub async fn fetch_email_html(&self, email_id: String) -> Result<Option<String>, String> {
        let (cached, remote_info) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            match db.get_email_hydration_state(&email_id)? {
                Some((Some(existing), false)) => (Some(existing), None),
                _ => {
                    let remote = if let Some((aid, uid, mailbox)) =
                        db.get_email_remote_ref(&email_id)?
                    {
                        db.get_account_with_secret(Some(&aid))?
                            .map(|acc| (acc, mailbox, uid))
                    } else {
                        None
                    };
                    (None, remote)
                }
            }
        };

        if let Some(existing) = cached {
            return Ok(Some(existing));
        }

        let Some((acc, mailbox, uid)) = remote_info else {
            return Ok(None);
        };

        let db_for_task = Arc::clone(&self.db);
        let hydrated = tokio::task::spawn_blocking(move || {
            fetch_email_full_content_blocking(&db_for_task, &acc, &mailbox, uid)
        })
        .await
        .map_err(|e| format!("按需水合邮件正文任务中断: {}", e))??;

        {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            db.hydrate_email_content(
                &email_id,
                &hydrated.preview,
                &hydrated.paragraphs,
                &hydrated.body_html,
                &hydrated.signoff,
                &hydrated.attachments,
            )?;
        }

        Ok(Some(hydrated.body_html))
    }

    // -------------------------------------------------------------------------
    // Attachments & Cache
    // -------------------------------------------------------------------------

    pub fn build_attachments_from_paths(paths: Vec<PathBuf>) -> Vec<EmailAttachment> {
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

    pub async fn read_attachment_paths(paths: Vec<String>) -> Result<Vec<EmailAttachment>, String> {
        tokio::task::spawn_blocking(move || {
            let path_bufs: Vec<PathBuf> = paths
                .into_iter()
                .map(|p| PathBuf::from(p.trim()))
                .collect();
            Ok(Self::build_attachments_from_paths(path_bufs))
        })
        .await
        .map_err(|e| format!("读取拖拽附件失败: {}", e))?
    }

    pub fn read_or_refetch_attachment_blocking(
        &self,
        attachment_id: &str,
        fallback_name: Option<&str>,
    ) -> Result<(Vec<u8>, String), String> {
        let (att_id, att_name, part_index, remote_fetch) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            let Some(att_rec) = db.get_attachment_record(attachment_id)? else {
                let name = sanitize_filename(fallback_name.unwrap_or("attachment.txt"));
                return Err(format!("本地数据库中未找到附件「{}」的二进制缓存", name));
            };

            if let Some(ref rel) = att_rec.cache_rel_path {
                if let Ok(path) = db.safe_cache_path(rel) {
                    if path.exists() {
                        if let Ok(bytes) = fs::read(path) {
                            return Ok((bytes, sanitize_filename(&att_rec.name)));
                        }
                    }
                }
            }

            let Some((aid, uid, mailbox)) = db.get_email_remote_ref(&att_rec.email_id)? else {
                return Err("该附件未在本地缓存，且无关联的远端邮件记录".into());
            };
            let Some(acc) = db.get_account_with_secret(Some(&aid))? else {
                return Err("未找到所属邮箱账户，无法下载附件".into());
            };
            (
                att_rec.id,
                att_rec.name,
                att_rec.part_index,
                (acc, mailbox, uid),
            )
        };

        let (acc, mailbox, uid) = remote_fetch;
        let refetched = refetch_attachment_blocking(&acc, &mailbox, uid, part_index)?;
        if let Ok(db) = self.db.lock() {
            if let Ok(rel) = db.write_attachment_to_cache(&att_id, &att_name, &refetched) {
                let _ = db.update_attachment_cache_path(&att_id, &rel);
            }
        }
        Ok((refetched, sanitize_filename(&att_name)))
    }

    pub async fn get_attachment_base64(
        &self,
        attachment_id: String,
        fallback_name: Option<String>,
    ) -> Result<(String, String), String> {
        let engine = self.clone();
        tokio::task::spawn_blocking(move || {
            let (bytes, filename) = engine
                .read_or_refetch_attachment_blocking(&attachment_id, fallback_name.as_deref())?;
            Ok((filename, B64.encode(bytes)))
        })
        .await
        .map_err(|e| format!("读取附件任务中断: {}", e))?
    }

    pub fn get_cache_stats(&self) -> Result<CacheStats, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        Ok(db.get_cache_stats())
    }

    pub fn clear_attachment_cache(&self) -> Result<CacheStats, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.clear_attachment_cache()
    }

    // -------------------------------------------------------------------------
    // Filter Rules, Smart Folders & Labels
    // -------------------------------------------------------------------------

    pub async fn save_filter_rule(
        &self,
        rule: FilterRuleItem,
        apply_existing: bool,
    ) -> Result<i64, String> {
        let remote_moves = if apply_existing {
            if let Some(ref target_key) = rule.action_folder {
                let tf = target_key.trim();
                if tf.starts_with("imap:") {
                    let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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

    pub async fn run_filter_rule(&self, id: String) -> Result<i64, String> {
        let (rule, remote_moves) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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

    pub fn toggle_filter_rule(&self, id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.toggle_filter_rule(id)
    }

    pub fn delete_filter_rule(&self, id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.delete_filter_rule(id)
    }

    pub fn save_smart_folder(&self, folder: &SmartFolderItem) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.save_smart_folder(folder)
    }

    pub fn toggle_smart_folder(&self, id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.toggle_smart_folder(id)
    }

    pub fn delete_smart_folder(&self, id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.delete_smart_folder(id)
    }

    pub fn save_label(&self, id: &str, name: &str, dot_class: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.save_label(id, name, dot_class)
    }

    pub fn delete_label(&self, id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.delete_label(id)
    }

    pub fn list_labels(&self) -> Result<Vec<LabelItem>, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.list_labels(&[])
    }

    // -------------------------------------------------------------------------
    // AI LLM Profiles, Chat & Translation / Summary Cache
    // -------------------------------------------------------------------------

    pub fn save_llm_profile(&self, profile: &LlmProfile) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.save_llm_profile(profile)
    }

    pub fn activate_llm_profile(&self, id: &str) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.activate_llm_profile(id)
    }

    pub fn delete_llm_profile(&self, id: &str) -> Result<Option<String>, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.delete_llm_profile(id)
    }

    pub async fn invoke_llm_chat(&self, req: LlmChatRequest) -> Result<String, String> {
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
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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
            return Err(format!(
                "AI 接口返回错误 {}：{}",
                status,
                err_snippet.trim()
            ));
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

    pub fn get_email_translation(
        &self,
        email_id: &str,
        target_lang: Option<&str>,
        engine: Option<&str>,
    ) -> Result<Option<EmailTranslationRecord>, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        if let (Some(lang), Some(eng)) = (target_lang, engine) {
            db.get_email_translation(email_id, lang, eng)
        } else {
            db.get_latest_email_translation(email_id)
        }
    }

    pub fn save_email_translation(&self, record: &EmailTranslationRecord) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.save_email_translation(record)
    }

    pub fn get_email_summary(
        &self,
        cache_key: &str,
    ) -> Result<Option<EmailSummaryRecord>, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.get_email_summary(cache_key)
    }

    pub fn save_email_summary(&self, record: &EmailSummaryRecord) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.save_email_summary(record)
    }

    // -------------------------------------------------------------------------
    // User Profile, System Settings & Contacts / CardDAV
    // -------------------------------------------------------------------------

    pub fn save_user_profile(&self, profile: &UserProfile) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.set_kv("user_profile", profile)
    }

    pub fn save_system_settings(&self, settings: &SystemSettingsState) -> Result<(), String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.set_kv("system_settings", settings)
    }

    pub fn get_system_settings(&self) -> Result<SystemSettingsState, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.get_system_settings()
    }

    pub fn toggle_contact_star(&self, email: &str) -> Result<Vec<String>, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.toggle_contact_star(email)
    }

    pub fn get_carddav_config(&self) -> Result<CardDavConfigState, String> {
        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        db.get_carddav_config_state()
    }

    pub async fn sync_carddav_contacts(
        &self,
        input: CardDavConfigInput,
    ) -> Result<ContactSyncResult, String> {
        let server_url = input.server_url.trim().to_string();
        if server_url.is_empty() {
            return Err("请填写 CardDAV 服务器地址".into());
        }

        let (resolved_user, resolved_pass) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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

        let contacts =
            sync_carddav_contacts_async(&server_url, &resolved_user, &resolved_pass).await?;

        let (imported_count, total_directory_count) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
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

    pub fn import_contacts_text(
        &self,
        content: &str,
        file_name: &str,
    ) -> Result<ContactSyncResult, String> {
        let ext = file_name
            .rsplit('.')
            .next()
            .unwrap_or("")
            .to_lowercase();
        let contacts =
            if ext == "csv" || (!content.contains("BEGIN:VCARD") && content.contains(',')) {
                parse_csv_contacts(content, "import")
            } else {
                parse_vcards(content, "import")
            };

        if contacts.is_empty() {
            return Err(
                "未在文件中解析到有效联系人邮箱，请确认文件为标准 UTF-8 编码的 .vcf 或 .csv 格式"
                    .into(),
            );
        }

        let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let imported_count = db.upsert_directory_contacts_batch(&contacts)?;
        let total_directory_count = db.list_directory_contacts()?.len();
        let clean_name = if file_name.trim().is_empty() {
            "通讯录文件".to_string()
        } else {
            file_name.to_string()
        };

        Ok(ContactSyncResult {
            imported_count,
            total_directory_count,
            source_label: clean_name.clone(),
            message: format!("已从「{}」导入 {} 位联系人", clean_name, imported_count),
        })
    }

    pub fn import_contacts_file_path(&self, path: &Path) -> Result<ContactSyncResult, String> {
        let bytes = fs::read(path).map_err(|e| format!("读取通讯录文件失败: {}", e))?;
        let raw_text = String::from_utf8_lossy(&bytes).to_string();
        let file_name = path
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("通讯录文件");
        self.import_contacts_text(&raw_text, file_name)
    }

    // -------------------------------------------------------------------------
    // Encrypted .linenbackup Export & Import
    // -------------------------------------------------------------------------

    pub fn build_encrypted_backup_bundle_blocking(
        &self,
        passphrase: &str,
        app_version: Option<&str>,
    ) -> Result<(String, String, BackupCounts, String), String> {
        crypto::validate_export_passphrase(passphrase)?;
        let (payload, counts) = {
            let db = self.db.lock().map_err(|_| "数据库锁异常".to_string())?;
            db.export_config_backup_payload()?
        };
        let plaintext = serde_json::to_string(&payload)
            .map_err(|e| format!("序列化配置数据失败: {}", e))?;
        let now = Local::now();
        let created_at = now.to_rfc3339();
        let file_name = format!(
            "linenmail-backup-{}.linenbackup",
            now.format("%Y%m%d-%H%M%S")
        );
        let version = app_version
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(env!("CARGO_PKG_VERSION"));
        let encrypted =
            crypto::encrypt_backup_envelope(&plaintext, passphrase, &created_at, version)?;
        Ok((file_name, encrypted, counts, created_at))
    }

    pub async fn export_encrypted_backup_bundle(
        &self,
        passphrase: String,
        app_version: Option<String>,
    ) -> Result<(String, String, BackupCounts, String), String> {
        crypto::validate_export_passphrase(&passphrase)?;
        let engine = self.clone();
        tokio::task::spawn_blocking(move || {
            engine.build_encrypted_backup_bundle_blocking(&passphrase, app_version.as_deref())
        })
        .await
        .map_err(|e| format!("加密配置备份任务异常: {}", e))?
    }

    pub async fn import_encrypted_backup_text(
        &self,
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

        let db_arc = Arc::clone(&self.db);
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
}

pub fn validate_llm_endpoint(raw: &str) -> Result<(), String> {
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

pub fn guess_mime(filename: &str) -> String {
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

pub fn is_in_quiet_hours(quiet_night_mode: bool) -> bool {
    if !quiet_night_mode {
        return false;
    }
    use chrono::Timelike;
    let hour = Local::now().hour();
    hour >= 21 || hour < 8
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_temp_engine_dir(prefix: &str) -> PathBuf {
        std::env::temp_dir().join(format!("linenmail-core-{}-{}", prefix, Uuid::new_v4()))
    }

    #[test]
    fn test_validate_llm_endpoint_security() {
        assert!(validate_llm_endpoint("https://api.openai.com/v1").is_ok());
        assert!(validate_llm_endpoint("http://localhost:11434/v1").is_ok());
        assert!(validate_llm_endpoint("http://127.0.0.1:8080/v1").is_ok());
        assert!(validate_llm_endpoint("http://example.com/v1").is_err());
        assert!(validate_llm_endpoint("ftp://api.example.com").is_err());
    }

    #[test]
    fn test_guess_mime_common_extensions() {
        assert_eq!(guess_mime("report.PDF"), "application/pdf");
        assert_eq!(guess_mime("photo.jpg"), "image/jpeg");
        assert_eq!(guess_mime("contacts.csv"), "text/csv");
        assert_eq!(guess_mime("archive.zip"), "application/zip");
        assert_eq!(guess_mime("unknown.bin"), "application/octet-stream");
    }

    #[test]
    fn test_mail_engine_open_draft_and_backup_roundtrip() {
        let dir_a = make_temp_engine_dir("engine-a");
        let dir_b = make_temp_engine_dir("engine-b");

        let engine_a = MailEngine::open(dir_a.clone(), false).expect("open engine_a");
        let saved_draft = engine_a
            .save_draft(DraftItem {
                id: String::new(),
                recipients: vec!["partner@example.com".into()],
                cc: String::new(),
                subject: "跨端核心引擎验证草稿".into(),
                body: "来自 linenmail-core 的纯 Rust 测试正文".into(),
                body_html: None,
                attachments: vec![],
                inline_images: vec![],
                in_reply_to: None,
                references: vec![],
                updated_at: String::new(),
            })
            .expect("save draft");
        assert!(saved_draft.id.starts_with("draft-"));

        engine_a
            .save_label("lbl-core", "核心引擎", "bg-light-secondary")
            .expect("save label");
        let snapshot_a = engine_a.get_workspace_snapshot().expect("snapshot a");
        assert!(snapshot_a.drafts.iter().any(|d| d.id == saved_draft.id));
        assert!(snapshot_a.labels.iter().any(|l| l.id == "lbl-core"));

        let (_file_name, encrypted, counts, _created_at) = engine_a
            .build_encrypted_backup_bundle_blocking("LinenCore#2026!", Some("1.0.1"))
            .expect("export backup");
        assert!(counts.labels_count >= 1);

        let engine_b = MailEngine::open(dir_b.clone(), false).expect("open engine_b");
        let rt = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("build runtime");
        let import_res = rt
            .block_on(engine_b.import_encrypted_backup_text(
                encrypted,
                "LinenCore#2026!".into(),
                "merge".into(),
            ))
            .expect("import backup");
        assert!(import_res.labels_count >= 1);

        drop(engine_a);
        drop(engine_b);
        let _ = fs::remove_dir_all(&dir_a);
        let _ = fs::remove_dir_all(&dir_b);
    }
}
