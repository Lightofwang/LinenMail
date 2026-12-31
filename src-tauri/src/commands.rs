use crate::updater;
use chrono::Local;
use linenmail_core::crypto;
#[cfg(not(desktop))]
use linenmail_core::db::sanitize_filename;
use linenmail_core::mail_protocol::SyncedMailNotification;
use linenmail_core::models::*;
use linenmail_core::{is_in_quiet_hours, MailEngine, SyncOutcome};
use std::fs;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Emitter, Manager, State};
#[cfg(desktop)]
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
#[cfg(desktop)]
use uuid::Uuid;

pub struct AppState {
    pub engine: MailEngine,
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
    state.engine.get_workspace_snapshot()
}

#[tauri::command]
pub fn search_emails(
    state: State<'_, AppState>,
    query: String,
    account_id: Option<String>,
    limit: Option<usize>,
) -> Result<Vec<EmailItem>, String> {
    state
        .engine
        .search_emails(&query, account_id.as_deref(), limit)
}

#[tauri::command]
pub async fn test_account_connection(
    input: TestConnectionInput,
) -> Result<TestConnectionResult, String> {
    MailEngine::test_account_connection(input).await
}

#[tauri::command]
pub fn save_account(
    state: State<'_, AppState>,
    input: AccountConfigInput,
) -> Result<ConnectedAccount, String> {
    state.engine.save_account(&input)
}

#[tauri::command]
pub fn set_default_account(state: State<'_, AppState>, account_id: String) -> Result<(), String> {
    state.engine.set_default_account(&account_id)
}

#[tauri::command]
pub fn delete_account(state: State<'_, AppState>, account_id: String) -> Result<(), String> {
    state.engine.delete_account(&account_id)
}

#[tauri::command]
pub async fn sync_all_accounts(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<SyncSummary, String> {
    let engine = state.engine.clone();
    run_sync_all_internal(&app, engine, true).await
}

#[tauri::command]
pub async fn load_older_emails(
    state: State<'_, AppState>,
    batch_size: Option<usize>,
    folder_key: Option<String>,
    account_id: Option<String>,
) -> Result<LoadOlderResult, String> {
    state
        .engine
        .load_older_emails(batch_size, folder_key, account_id)
        .await
}

#[tauri::command]
pub async fn refresh_imap_folders(
    state: State<'_, AppState>,
) -> Result<Vec<ImapFolderItem>, String> {
    state.engine.refresh_imap_folders().await
}

#[tauri::command]
pub async fn sync_imap_folder(
    state: State<'_, AppState>,
    folder_id: String,
) -> Result<usize, String> {
    state.engine.sync_imap_folder(folder_id).await
}

#[tauri::command]
pub async fn create_imap_folder(
    state: State<'_, AppState>,
    folder_name: String,
    account_id: Option<String>,
) -> Result<ImapFolderItem, String> {
    state
        .engine
        .create_imap_folder(folder_name, account_id)
        .await
}

#[tauri::command]
pub async fn rename_imap_folder(
    state: State<'_, AppState>,
    folder_id: String,
    new_name: String,
) -> Result<ImapFolderItem, String> {
    state
        .engine
        .rename_imap_folder(folder_id, new_name)
        .await
}

#[tauri::command]
pub async fn delete_imap_folder(
    state: State<'_, AppState>,
    folder_id: String,
) -> Result<(), String> {
    state.engine.delete_imap_folder(folder_id).await
}

#[tauri::command]
pub async fn move_email_to_folder(
    state: State<'_, AppState>,
    email_id: String,
    target_folder_key: String,
) -> Result<(), String> {
    state
        .engine
        .move_email_to_folder(email_id, target_folder_key)
        .await
}

fn dispatch_sync_outcome_notifications(app: &AppHandle, engine: &MailEngine, outcome: &SyncOutcome) {
    if outcome.notify_enabled
        && !outcome.incoming_notifications.is_empty()
        && !is_in_quiet_hours(outcome.quiet_night_mode)
    {
        let labels = engine.list_labels().unwrap_or_default();
        deliver_incoming_mail_notifications(app, &outcome.incoming_notifications, &labels);
    }
}

pub async fn run_sync_all_internal(
    app: &AppHandle,
    engine: MailEngine,
    emit_event: bool,
) -> Result<SyncSummary, String> {
    let outcome = engine.sync_all_accounts().await?;
    dispatch_sync_outcome_notifications(app, &engine, &outcome);

    if emit_event {
        let _ = app.emit("linenmail://sync-complete", &outcome.summary);
    }
    Ok(outcome.summary)
}

#[cfg(desktop)]
pub async fn run_sync_account_internal(
    app: &AppHandle,
    engine: MailEngine,
    account_id: String,
    emit_event: bool,
) -> Result<SyncSummary, String> {
    let outcome = engine.sync_account(account_id).await?;
    dispatch_sync_outcome_notifications(app, &engine, &outcome);

    if emit_event && (outcome.summary.fetched_count > 0 || !outcome.summary.errors.is_empty()) {
        let _ = app.emit("linenmail://sync-complete", &outcome.summary);
    }
    Ok(outcome.summary)
}

#[tauri::command]
pub async fn send_email(
    state: State<'_, AppState>,
    payload: SendEmailPayload,
) -> Result<EmailItem, String> {
    state.engine.send_email(payload).await
}

#[tauri::command]
pub fn schedule_email(
    state: State<'_, AppState>,
    item: ScheduledEmailItem,
) -> Result<ScheduledEmailItem, String> {
    state.engine.schedule_email(item)
}

#[tauri::command]
pub fn cancel_scheduled_email(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.cancel_scheduled_email(&id)
}

#[tauri::command]
pub fn save_draft(state: State<'_, AppState>, draft: DraftItem) -> Result<DraftItem, String> {
    state.engine.save_draft(draft)
}

#[tauri::command]
pub fn delete_draft(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.delete_draft(&id)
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
    state
        .engine
        .update_email_flags(email_id, unread, starred, archived, tag)
        .await
}

#[tauri::command]
pub async fn delete_email(state: State<'_, AppState>, email_id: String) -> Result<bool, String> {
    state.engine.delete_email(email_id).await
}

#[tauri::command]
pub async fn permanent_delete_email(
    state: State<'_, AppState>,
    email_id: String,
) -> Result<(), String> {
    state.engine.permanent_delete_email(email_id).await
}

#[tauri::command]
pub async fn empty_trash(
    state: State<'_, AppState>,
    account_id: Option<String>,
) -> Result<usize, String> {
    state.engine.empty_trash(account_id).await
}

#[tauri::command]
pub async fn mark_folder_all_read(
    state: State<'_, AppState>,
    folder_key: String,
    account_id: Option<String>,
) -> Result<usize, String> {
    state
        .engine
        .mark_folder_all_read(folder_key, account_id)
        .await
}

#[tauri::command]
pub async fn batch_operate_emails(
    state: State<'_, AppState>,
    email_ids: Vec<String>,
    action: String,
    value: Option<String>,
) -> Result<usize, String> {
    state
        .engine
        .batch_operate_emails(email_ids, action, value)
        .await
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
            Ok(MailEngine::build_attachments_from_paths(paths))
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
    MailEngine::read_attachment_paths(paths).await
}

#[tauri::command]
pub async fn download_attachment(
    app: AppHandle,
    state: State<'_, AppState>,
    attachment_id: String,
    fallback_name: Option<String>,
) -> Result<Option<String>, String> {
    let engine = state.engine.clone();
    tokio::task::spawn_blocking(move || {
        let (bytes, filename) = engine
            .read_or_refetch_attachment_blocking(&attachment_id, fallback_name.as_deref())?;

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
    state
        .engine
        .get_attachment_base64(attachment_id, fallback_name)
        .await
}

#[tauri::command]
pub fn get_cache_stats(state: State<'_, AppState>) -> Result<CacheStats, String> {
    state.engine.get_cache_stats()
}

#[tauri::command]
pub fn clear_attachment_cache(state: State<'_, AppState>) -> Result<CacheStats, String> {
    state.engine.clear_attachment_cache()
}

#[tauri::command]
pub async fn save_filter_rule(
    state: State<'_, AppState>,
    rule: FilterRuleItem,
    apply_existing: bool,
) -> Result<i64, String> {
    state.engine.save_filter_rule(rule, apply_existing).await
}

#[tauri::command]
pub async fn run_filter_rule(state: State<'_, AppState>, id: String) -> Result<i64, String> {
    state.engine.run_filter_rule(id).await
}

#[tauri::command]
pub fn toggle_filter_rule(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.toggle_filter_rule(&id)
}

#[tauri::command]
pub fn delete_filter_rule(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.delete_filter_rule(&id)
}

#[tauri::command]
pub fn save_smart_folder(state: State<'_, AppState>, folder: SmartFolderItem) -> Result<(), String> {
    state.engine.save_smart_folder(&folder)
}

#[tauri::command]
pub fn toggle_smart_folder(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.toggle_smart_folder(&id)
}

#[tauri::command]
pub fn delete_smart_folder(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.delete_smart_folder(&id)
}

#[tauri::command]
pub fn save_label(
    state: State<'_, AppState>,
    id: String,
    name: String,
    dot_class: String,
) -> Result<(), String> {
    state.engine.save_label(&id, &name, &dot_class)
}

#[tauri::command]
pub fn delete_label(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.delete_label(&id)
}

#[tauri::command]
pub fn save_llm_profile(state: State<'_, AppState>, profile: LlmProfile) -> Result<(), String> {
    state.engine.save_llm_profile(&profile)
}

#[tauri::command]
pub fn activate_llm_profile(state: State<'_, AppState>, id: String) -> Result<(), String> {
    state.engine.activate_llm_profile(&id)
}

#[tauri::command]
pub fn delete_llm_profile(
    state: State<'_, AppState>,
    id: String,
) -> Result<Option<String>, String> {
    state.engine.delete_llm_profile(&id)
}

#[tauri::command]
pub async fn invoke_llm_chat(
    state: State<'_, AppState>,
    req: LlmChatRequest,
) -> Result<String, String> {
    state.engine.invoke_llm_chat(req).await
}

#[tauri::command]
pub fn get_email_translation(
    state: State<'_, AppState>,
    email_id: String,
    target_lang: Option<String>,
    engine: Option<String>,
) -> Result<Option<EmailTranslationRecord>, String> {
    state.engine.get_email_translation(
        &email_id,
        target_lang.as_deref(),
        engine.as_deref(),
    )
}

#[tauri::command]
pub fn save_email_translation(
    state: State<'_, AppState>,
    record: EmailTranslationRecord,
) -> Result<(), String> {
    state.engine.save_email_translation(&record)
}

#[tauri::command]
pub fn get_email_summary(
    state: State<'_, AppState>,
    cache_key: String,
) -> Result<Option<EmailSummaryRecord>, String> {
    state.engine.get_email_summary(&cache_key)
}

#[tauri::command]
pub fn save_email_summary(
    state: State<'_, AppState>,
    record: EmailSummaryRecord,
) -> Result<(), String> {
    state.engine.save_email_summary(&record)
}

#[tauri::command]
pub async fn fetch_email_html(
    state: State<'_, AppState>,
    email_id: String,
) -> Result<Option<String>, String> {
    state.engine.fetch_email_html(email_id).await
}

#[tauri::command]
pub fn save_user_profile(state: State<'_, AppState>, profile: UserProfile) -> Result<(), String> {
    state.engine.save_user_profile(&profile)
}

#[tauri::command]
pub fn save_system_settings(
    state: State<'_, AppState>,
    settings: SystemSettingsState,
) -> Result<(), String> {
    state.engine.save_system_settings(&settings)
}

#[tauri::command]
pub fn toggle_contact_star(
    state: State<'_, AppState>,
    email: String,
) -> Result<Vec<String>, String> {
    state.engine.toggle_contact_star(&email)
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
    n: &SyncedMailNotification,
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
fn incoming_notification_priority(n: &SyncedMailNotification) -> u8 {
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
    notifications: &[SyncedMailNotification],
    max_items: usize,
) -> Vec<&SyncedMailNotification> {
    let mut indexed: Vec<(usize, &SyncedMailNotification)> =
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
    notifications: &[SyncedMailNotification],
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

    state.engine.mark_email_read_and_sync(email_id).await?;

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
    state.engine.get_carddav_config()
}

#[tauri::command]
pub async fn sync_carddav_contacts(
    state: State<'_, AppState>,
    input: CardDavConfigInput,
) -> Result<ContactSyncResult, String> {
    state.engine.sync_carddav_contacts(input).await
}

#[tauri::command]
pub async fn import_contacts_file(
    #[allow(unused_variables)] app: AppHandle,
    #[allow(unused_variables)] state: State<'_, AppState>,
) -> Result<Option<ContactSyncResult>, String> {
    #[cfg(desktop)]
    {
        let engine = state.engine.clone();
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
            engine.import_contacts_file_path(&path).map(Some)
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
    state.engine.import_contacts_text(&content, &file_name)
}

#[tauri::command]
pub fn get_app_version_info(state: State<'_, AppState>) -> Result<AppVersionInfo, String> {
    let portable_mode = state.engine.portable_mode()?;
    Ok(updater::detect_app_version_info(portable_mode))
}

#[tauri::command]
pub async fn check_for_updates(
    state: State<'_, AppState>,
    mirror_url: Option<String>,
) -> Result<UpdateCheckResult, String> {
    let portable_mode = state.engine.portable_mode()?;
    let saved_mirror = state
        .engine
        .get_system_settings()
        .map(|s| s.update_mirror_url)
        .unwrap_or_default();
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

    let data_dir = state.engine.data_dir()?;
    let configured_mirror = state
        .engine
        .get_system_settings()
        .map(|s| s.update_mirror_url)
        .unwrap_or_default();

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
    let db = state.engine.db();
    updater::install_downloaded_update_async(&app, db, downloaded, last_check).await
}

#[tauri::command]
pub fn open_release_page(
    state: State<'_, AppState>,
    url: Option<String>,
) -> Result<String, String> {
    let configured_mirror = state
        .engine
        .get_system_settings()
        .map(|s| s.update_mirror_url)
        .unwrap_or_default();
    updater::open_release_page_validated(url.as_deref().unwrap_or(""), &configured_mirror)
}

#[tauri::command]
pub async fn export_encrypted_backup_text(
    app: AppHandle,
    state: State<'_, AppState>,
    passphrase: String,
) -> Result<BackupExportResult, String> {
    crypto::validate_export_passphrase(&passphrase)?;
    let engine = state.engine.clone();
    let app_for_blocking = app.clone();

    tokio::task::spawn_blocking(move || {
        let (file_name, encrypted, counts, created_at) = engine
            .build_encrypted_backup_bundle_blocking(&passphrase, Some(env!("CARGO_PKG_VERSION")))?;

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
        let engine = state.engine.clone();
        let app_for_blocking = app.clone();

        tokio::task::spawn_blocking(move || {
            let (file_name, encrypted, counts, created_at) = engine
                .build_encrypted_backup_bundle_blocking(
                    &passphrase,
                    Some(env!("CARGO_PKG_VERSION")),
                )?;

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
    state
        .engine
        .import_encrypted_backup_text(content, passphrase, mode)
        .await
}

#[cfg(desktop)]
pub fn restore_and_focus_main_window(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
    }
}

#[cfg(target_os = "windows")]
mod win32_drag {
    use std::ffi::c_void;

    const SM_SWAPBUTTON: i32 = 23;
    const VK_LBUTTON: i32 = 0x01;
    const VK_RBUTTON: i32 = 0x02;
    const WM_NCLBUTTONDOWN: u32 = 0x00A1;
    const HTCAPTION: usize = 2;

    #[repr(C)]
    #[derive(Default)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn ReleaseCapture() -> i32;
        fn GetCursorPos(lp_point: *mut Point) -> i32;
        fn GetAsyncKeyState(v_key: i32) -> i16;
        fn GetSystemMetrics(n_index: i32) -> i32;
        fn PostMessageW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> i32;
    }

    pub fn is_primary_mouse_button_down() -> bool {
        unsafe {
            let primary_vk = if GetSystemMetrics(SM_SWAPBUTTON) != 0 {
                VK_RBUTTON
            } else {
                VK_LBUTTON
            };
            GetAsyncKeyState(primary_vk) < 0
        }
    }

    pub fn pack_lparam(x: i32, y: i32) -> isize {
        let low = (x as i16 as u16) as usize;
        let high = (y as i16 as u16) as usize;
        (low | (high << 16)) as isize
    }

    pub fn start_native_caption_drag(hwnd_raw: usize) -> bool {
        if hwnd_raw == 0 || !is_primary_mouse_button_down() {
            return false;
        }
        unsafe {
            let mut pt = Point::default();
            if GetCursorPos(&mut pt) == 0 {
                return false;
            }
            let lparam = pack_lparam(pt.x, pt.y);
            let _ = ReleaseCapture();
            PostMessageW(hwnd_raw as *mut c_void, WM_NCLBUTTONDOWN, HTCAPTION, lparam) != 0
        }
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

    #[cfg(target_os = "windows")]
    {
        let Some(win) = app.get_webview_window("main") else {
            return Ok(());
        };
        if !win32_drag::is_primary_mouse_button_down() {
            return Ok(());
        }
        if win.is_minimized().unwrap_or(false) {
            let _ = win.unminimize();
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
        let hwnd_raw = win
            .hwnd()
            .map_err(|e| format!("获取窗口句柄失败: {}", e))?
            .0 as usize;
        app.run_on_main_thread(move || {
            let _ = win32_drag::start_native_caption_drag(hwnd_raw);
        })
        .map_err(|e| format!("窗口拖动调度失败: {}", e))?;
        Ok(())
    }

    #[cfg(all(desktop, not(target_os = "windows")))]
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

    #[cfg(target_os = "windows")]
    #[test]
    fn test_win32_drag_pack_lparam_handles_negative_multimonitor_coords() {
        let pos = win32_drag::pack_lparam(640, 120) as usize;
        assert_eq!((pos & 0xFFFF) as u16 as i16 as i32, 640);
        assert_eq!(((pos >> 16) & 0xFFFF) as u16 as i16 as i32, 120);

        let neg = win32_drag::pack_lparam(-500, -120) as usize;
        assert_eq!((neg & 0xFFFF) as u16 as i16 as i32, -500);
        assert_eq!(((neg >> 16) & 0xFFFF) as u16 as i16 as i32, -120);
    }
}
