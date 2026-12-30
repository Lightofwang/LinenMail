use linenmail_core::crypto;
use linenmail_core::models::*;
use linenmail_core::MailEngine;
use napi_derive_ohos::napi;
use napi_ohos::bindgen_prelude::*;
use serde::{de::DeserializeOwned, Serialize};
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

#[derive(Clone)]
struct EngineSlot {
    engine: MailEngine,
    data_dir: PathBuf,
}

static ENGINE: OnceLock<Mutex<Option<EngineSlot>>> = OnceLock::new();
static INIT_LOCK: OnceLock<tokio::sync::Mutex<()>> = OnceLock::new();

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct EngineStatusDto {
    initialized: bool,
    data_dir: Option<String>,
    version: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct AttachmentBase64Dto {
    file_name: String,
    base64: String,
}

fn engine_slot() -> &'static Mutex<Option<EngineSlot>> {
    ENGINE.get_or_init(|| Mutex::new(None))
}

fn init_lock() -> &'static tokio::sync::Mutex<()> {
    INIT_LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
}

fn get_engine() -> Result<MailEngine> {
    let guard = engine_slot()
        .lock()
        .map_err(|_| Error::from_reason("引擎状态锁异常"))?;
    guard
        .as_ref()
        .map(|slot| slot.engine.clone())
        .ok_or_else(|| Error::from_reason("LinenMail 引擎尚未初始化，请先调用 initEngine(filesDir)"))
}

fn to_json<T: Serialize>(value: &T) -> Result<String> {
    serde_json::to_string(value)
        .map_err(|e| Error::from_reason(format!("序列化返回数据失败: {}", e)))
}

fn from_json<T: DeserializeOwned>(raw: &str, label: &str) -> Result<T> {
    serde_json::from_str(raw)
        .map_err(|e| Error::from_reason(format!("解析 {} JSON 参数失败: {}", label, e)))
}

async fn run_blocking<T, F>(task_name: &'static str, f: F) -> Result<T>
where
    T: Send + 'static,
    F: FnOnce() -> std::result::Result<T, String> + Send + 'static,
{
    tokio::task::spawn_blocking(f)
        .await
        .map_err(|e| Error::from_reason(format!("{}任务中断: {}", task_name, e)))?
        .map_err(Error::from_reason)
}

// ============================================================================
// 1. Engine Lifecycle & Status
// ============================================================================

/// Initialize the singleton `MailEngine` inside HarmonyOS application sandbox `filesDir`.
/// Serialized with an async mutex so concurrent cold-start calls never race on `.linenmail.key`
/// creation or open duplicate engines.
#[napi]
pub async fn init_engine(files_dir: String) -> Result<()> {
    let trimmed = files_dir.trim().to_string();
    if trimmed.is_empty() {
        return Err(Error::from_reason("filesDir 不能为空"));
    }

    let _init_guard = init_lock().lock().await;
    linenmail_core::install_crypto_provider();
    let target_dir = PathBuf::from(&trimmed);

    // Fast path: compare cached data_dir without acquiring SQLite DB lock
    {
        let guard = engine_slot()
            .lock()
            .map_err(|_| Error::from_reason("引擎状态锁异常"))?;
        if let Some(existing) = guard.as_ref() {
            if existing.data_dir == target_dir {
                return Ok(());
            }
        }
    }

    let slot = run_blocking("初始化本地数据库引擎", move || {
        let engine = MailEngine::open(target_dir.clone(), false)?;
        let resolved_dir = engine.data_dir().unwrap_or(target_dir);
        Ok(EngineSlot {
            engine,
            data_dir: resolved_dir,
        })
    })
    .await?;

    let mut guard = engine_slot()
        .lock()
        .map_err(|_| Error::from_reason("引擎状态锁异常"))?;
    *guard = Some(slot);
    Ok(())
}

/// Inspect current engine initialization status and sandbox data directory without touching DB locks.
#[napi]
pub async fn get_engine_status() -> Result<String> {
    let cached_dir = {
        let guard = engine_slot()
            .lock()
            .map_err(|_| Error::from_reason("引擎状态锁异常"))?;
        guard
            .as_ref()
            .map(|slot| slot.data_dir.to_string_lossy().to_string())
    };

    let status = EngineStatusDto {
        initialized: cached_dir.is_some(),
        data_dir: cached_dir,
        version: env!("CARGO_PKG_VERSION").to_string(),
    };
    to_json(&status)
}

/// Pure helper returning whether the local clock currently falls inside quiet night hours (21:00–08:00).
#[napi]
pub fn is_in_quiet_hours(quiet_night_mode: bool) -> bool {
    linenmail_core::is_in_quiet_hours(quiet_night_mode)
}

// ============================================================================
// 2. Workspace Snapshot & Search
// ============================================================================

#[napi]
pub async fn get_workspace_snapshot() -> Result<String> {
    let engine = get_engine()?;
    let snapshot = run_blocking("加载工作区快照", move || engine.get_workspace_snapshot()).await?;
    to_json(&snapshot)
}

#[napi]
pub async fn search_emails(
    query: String,
    account_id: Option<String>,
    limit: Option<u32>,
) -> Result<String> {
    let engine = get_engine()?;
    let limit_usize = limit.map(|n| n as usize);
    let results = run_blocking("全文检索邮件", move || {
        engine.search_emails(&query, account_id.as_deref(), limit_usize)
    })
    .await?;
    to_json(&results)
}

// ============================================================================
// 3. Account Connection & CRUD
// ============================================================================

#[napi]
pub async fn test_account_connection(input_json: String) -> Result<String> {
    linenmail_core::install_crypto_provider();
    let input: TestConnectionInput = from_json(&input_json, "TestConnectionInput")?;
    let result = MailEngine::test_account_connection(input)
        .await
        .map_err(Error::from_reason)?;
    to_json(&result)
}

#[napi]
pub async fn save_account(input_json: String) -> Result<String> {
    let engine = get_engine()?;
    let input: AccountConfigInput = from_json(&input_json, "AccountConfigInput")?;
    let account = run_blocking("保存邮箱账户", move || engine.save_account(&input)).await?;
    to_json(&account)
}

#[napi]
pub async fn set_default_account(account_id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("切换默认账户", move || engine.set_default_account(&account_id)).await
}

#[napi]
pub async fn delete_account(account_id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("删除邮箱账户", move || engine.delete_account(&account_id)).await
}

// ============================================================================
// 4. Encrypted .linenbackup Cross-Device Backup & Restore
// ============================================================================

#[napi]
pub async fn inspect_encrypted_backup(content: String) -> Result<String> {
    let meta = run_blocking("解析加密备份元信息", move || {
        crypto::inspect_backup_envelope(&content)
    })
    .await?;
    to_json(&meta)
}

#[napi]
pub async fn export_encrypted_backup_text(
    passphrase: String,
    app_version: Option<String>,
) -> Result<String> {
    let engine = get_engine()?;
    let (file_name, encrypted, counts, created_at) = engine
        .export_encrypted_backup_bundle(passphrase, app_version)
        .await
        .map_err(Error::from_reason)?;
    let result = BackupExportResult {
        file_name,
        saved_path: None,
        content: Some(encrypted),
        counts,
        created_at,
    };
    to_json(&result)
}

#[napi]
pub async fn import_encrypted_backup_text(
    content: String,
    passphrase: String,
    mode: String,
) -> Result<String> {
    let engine = get_engine()?;
    let summary = engine
        .import_encrypted_backup_text(content, passphrase, mode)
        .await
        .map_err(Error::from_reason)?;
    to_json(&summary)
}

// ============================================================================
// 5. IMAP Sync, Folders & History Pagination
// ============================================================================

/// Returns `SyncOutcome` JSON (`{ summary, incomingNotifications, notifyEnabled, quietNightMode }`)
/// so the HarmonyOS layer can dispatch `@kit.NotificationKit` / `@kit.LiveViewKit` alerts.
#[napi]
pub async fn sync_all_accounts() -> Result<String> {
    let engine = get_engine()?;
    let outcome = engine
        .sync_all_accounts()
        .await
        .map_err(Error::from_reason)?;
    to_json(&outcome)
}

/// Returns `SyncOutcome` JSON for a single account.
#[napi]
pub async fn sync_account(account_id: String) -> Result<String> {
    let engine = get_engine()?;
    let outcome = engine
        .sync_account(account_id)
        .await
        .map_err(Error::from_reason)?;
    to_json(&outcome)
}

#[napi]
pub async fn load_older_emails(
    batch_size: Option<u32>,
    folder_key: Option<String>,
    account_id: Option<String>,
) -> Result<String> {
    let engine = get_engine()?;
    let res = engine
        .load_older_emails(batch_size.map(|n| n as usize), folder_key, account_id)
        .await
        .map_err(Error::from_reason)?;
    to_json(&res)
}

#[napi]
pub async fn refresh_imap_folders() -> Result<String> {
    let engine = get_engine()?;
    let folders = engine
        .refresh_imap_folders()
        .await
        .map_err(Error::from_reason)?;
    to_json(&folders)
}

#[napi]
pub async fn sync_imap_folder(folder_id: String) -> Result<u32> {
    let engine = get_engine()?;
    let count = engine
        .sync_imap_folder(folder_id)
        .await
        .map_err(Error::from_reason)?;
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

#[napi]
pub async fn create_imap_folder(
    folder_name: String,
    account_id: Option<String>,
) -> Result<String> {
    let engine = get_engine()?;
    let folder = engine
        .create_imap_folder(folder_name, account_id)
        .await
        .map_err(Error::from_reason)?;
    to_json(&folder)
}

#[napi]
pub async fn rename_imap_folder(folder_id: String, new_name: String) -> Result<String> {
    let engine = get_engine()?;
    let folder = engine
        .rename_imap_folder(folder_id, new_name)
        .await
        .map_err(Error::from_reason)?;
    to_json(&folder)
}

#[napi]
pub async fn delete_imap_folder(folder_id: String) -> Result<()> {
    let engine = get_engine()?;
    engine
        .delete_imap_folder(folder_id)
        .await
        .map_err(Error::from_reason)
}

#[napi]
pub async fn move_email_to_folder(email_id: String, target_folder_key: String) -> Result<()> {
    let engine = get_engine()?;
    engine
        .move_email_to_folder(email_id, target_folder_key)
        .await
        .map_err(Error::from_reason)
}

// ============================================================================
// 6. Send, Drafts, Scheduled Queue & Message Operations
// ============================================================================

#[napi]
pub async fn send_email(payload_json: String) -> Result<String> {
    let engine = get_engine()?;
    let payload: SendEmailPayload = from_json(&payload_json, "SendEmailPayload")?;
    let sent = engine
        .send_email(payload)
        .await
        .map_err(Error::from_reason)?;
    to_json(&sent)
}

#[napi]
pub async fn schedule_email(item_json: String) -> Result<String> {
    let engine = get_engine()?;
    let item: ScheduledEmailItem = from_json(&item_json, "ScheduledEmailItem")?;
    let saved = run_blocking("创建定时发信任务", move || engine.schedule_email(item)).await?;
    to_json(&saved)
}

#[napi]
pub async fn cancel_scheduled_email(id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("取消定时发信任务", move || engine.cancel_scheduled_email(&id)).await
}

/// Dispatch all due scheduled emails and return a JSON array of sent scheduled IDs.
#[napi]
pub async fn dispatch_due_scheduled_emails() -> Result<String> {
    let engine = get_engine()?;
    let sent_ids = engine.dispatch_due_scheduled_emails().await;
    to_json(&sent_ids)
}

#[napi]
pub async fn save_draft(draft_json: String) -> Result<String> {
    let engine = get_engine()?;
    let draft: DraftItem = from_json(&draft_json, "DraftItem")?;
    let saved = run_blocking("保存草稿", move || engine.save_draft(draft)).await?;
    to_json(&saved)
}

#[napi]
pub async fn delete_draft(id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("删除草稿", move || engine.delete_draft(&id)).await
}

#[napi]
pub async fn update_email_flags(
    email_id: String,
    unread: Option<bool>,
    starred: Option<bool>,
    archived: Option<bool>,
    tag: Option<String>,
) -> Result<()> {
    let engine = get_engine()?;
    engine
        .update_email_flags(email_id, unread, starred, archived, tag)
        .await
        .map_err(Error::from_reason)
}

#[napi]
pub async fn mark_email_read_and_sync(email_id: String) -> Result<()> {
    let engine = get_engine()?;
    engine
        .mark_email_read_and_sync(email_id)
        .await
        .map_err(Error::from_reason)
}

#[napi]
pub async fn delete_email(email_id: String) -> Result<bool> {
    let engine = get_engine()?;
    engine
        .delete_email(email_id)
        .await
        .map_err(Error::from_reason)
}

#[napi]
pub async fn permanent_delete_email(email_id: String) -> Result<()> {
    let engine = get_engine()?;
    engine
        .permanent_delete_email(email_id)
        .await
        .map_err(Error::from_reason)
}

#[napi]
pub async fn empty_trash(account_id: Option<String>) -> Result<u32> {
    let engine = get_engine()?;
    let count = engine
        .empty_trash(account_id)
        .await
        .map_err(Error::from_reason)?;
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

#[napi]
pub async fn mark_folder_all_read(
    folder_key: String,
    account_id: Option<String>,
) -> Result<u32> {
    let engine = get_engine()?;
    let count = engine
        .mark_folder_all_read(folder_key, account_id)
        .await
        .map_err(Error::from_reason)?;
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

#[napi]
pub async fn batch_operate_emails(
    email_ids: Vec<String>,
    action: String,
    value: Option<String>,
) -> Result<u32> {
    let engine = get_engine()?;
    let count = engine
        .batch_operate_emails(email_ids, action, value)
        .await
        .map_err(Error::from_reason)?;
    Ok(u32::try_from(count).unwrap_or(u32::MAX))
}

#[napi]
pub async fn fetch_email_html(email_id: String) -> Result<Option<String>> {
    let engine = get_engine()?;
    engine
        .fetch_email_html(email_id)
        .await
        .map_err(Error::from_reason)
}

// ============================================================================
// 7. Attachments & Local Cache
// ============================================================================

#[napi]
pub async fn get_attachment_base64(
    attachment_id: String,
    fallback_name: Option<String>,
) -> Result<String> {
    let engine = get_engine()?;
    let (file_name, base64) = engine
        .get_attachment_base64(attachment_id, fallback_name)
        .await
        .map_err(Error::from_reason)?;
    to_json(&AttachmentBase64Dto { file_name, base64 })
}

#[napi]
pub async fn get_cache_stats() -> Result<String> {
    let engine = get_engine()?;
    let stats = run_blocking("统计缓存占用", move || engine.get_cache_stats()).await?;
    to_json(&stats)
}

#[napi]
pub async fn clear_attachment_cache() -> Result<String> {
    let engine = get_engine()?;
    let stats = run_blocking("清理附件缓存", move || engine.clear_attachment_cache()).await?;
    to_json(&stats)
}

// ============================================================================
// 8. Filter Rules, Smart Folders & Personal Labels
// ============================================================================

#[napi]
pub async fn save_filter_rule(rule_json: String, apply_existing: bool) -> Result<u32> {
    let engine = get_engine()?;
    let rule: FilterRuleItem = from_json(&rule_json, "FilterRuleItem")?;
    let matched = engine
        .save_filter_rule(rule, apply_existing)
        .await
        .map_err(Error::from_reason)?;
    Ok(u32::try_from(matched.max(0)).unwrap_or(u32::MAX))
}

#[napi]
pub async fn run_filter_rule(id: String) -> Result<u32> {
    let engine = get_engine()?;
    let matched = engine
        .run_filter_rule(id)
        .await
        .map_err(Error::from_reason)?;
    Ok(u32::try_from(matched.max(0)).unwrap_or(u32::MAX))
}

#[napi]
pub async fn toggle_filter_rule(id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("切换过滤规则状态", move || engine.toggle_filter_rule(&id)).await
}

#[napi]
pub async fn delete_filter_rule(id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("删除过滤规则", move || engine.delete_filter_rule(&id)).await
}

#[napi]
pub async fn save_smart_folder(folder_json: String) -> Result<()> {
    let engine = get_engine()?;
    let folder: SmartFolderItem = from_json(&folder_json, "SmartFolderItem")?;
    run_blocking("保存智能文件夹", move || engine.save_smart_folder(&folder)).await
}

#[napi]
pub async fn toggle_smart_folder(id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("切换智能文件夹状态", move || engine.toggle_smart_folder(&id)).await
}

#[napi]
pub async fn delete_smart_folder(id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("删除智能文件夹", move || engine.delete_smart_folder(&id)).await
}

#[napi]
pub async fn save_label(id: String, name: String, dot_class: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("保存个人标签", move || engine.save_label(&id, &name, &dot_class)).await
}

#[napi]
pub async fn delete_label(id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("删除个人标签", move || engine.delete_label(&id)).await
}

// ============================================================================
// 9. AI LLM Profiles, Chat & Translation / Summary Cache
// ============================================================================

#[napi]
pub async fn save_llm_profile(profile_json: String) -> Result<()> {
    let engine = get_engine()?;
    let profile: LlmProfile = from_json(&profile_json, "LlmProfile")?;
    run_blocking("保存大模型配置", move || engine.save_llm_profile(&profile)).await
}

#[napi]
pub async fn activate_llm_profile(id: String) -> Result<()> {
    let engine = get_engine()?;
    run_blocking("切换默认大模型", move || engine.activate_llm_profile(&id)).await
}

#[napi]
pub async fn delete_llm_profile(id: String) -> Result<Option<String>> {
    let engine = get_engine()?;
    run_blocking("删除大模型配置", move || engine.delete_llm_profile(&id)).await
}

/// Runs AI chat strictly inside Rust memory so API keys never cross into ArkTS.
#[napi]
pub async fn invoke_llm_chat(req_json: String) -> Result<String> {
    let engine = get_engine()?;
    let req: LlmChatRequest = from_json(&req_json, "LlmChatRequest")?;
    engine
        .invoke_llm_chat(req)
        .await
        .map_err(Error::from_reason)
}

#[napi]
pub async fn get_email_translation(
    email_id: String,
    target_lang: Option<String>,
    engine_name: Option<String>,
) -> Result<Option<String>> {
    let engine = get_engine()?;
    let record = run_blocking("读取翻译缓存", move || {
        engine.get_email_translation(
            &email_id,
            target_lang.as_deref(),
            engine_name.as_deref(),
        )
    })
    .await?;
    match record {
        Some(r) => to_json(&r).map(Some),
        None => Ok(None),
    }
}

#[napi]
pub async fn save_email_translation(record_json: String) -> Result<()> {
    let engine = get_engine()?;
    let record: EmailTranslationRecord = from_json(&record_json, "EmailTranslationRecord")?;
    run_blocking("写入翻译缓存", move || engine.save_email_translation(&record)).await
}

#[napi]
pub async fn get_email_summary(cache_key: String) -> Result<Option<String>> {
    let engine = get_engine()?;
    let record = run_blocking("读取摘要缓存", move || engine.get_email_summary(&cache_key)).await?;
    match record {
        Some(r) => to_json(&r).map(Some),
        None => Ok(None),
    }
}

#[napi]
pub async fn save_email_summary(record_json: String) -> Result<()> {
    let engine = get_engine()?;
    let record: EmailSummaryRecord = from_json(&record_json, "EmailSummaryRecord")?;
    run_blocking("写入摘要缓存", move || engine.save_email_summary(&record)).await
}

// ============================================================================
// 10. User Profile, System Settings & Contacts / CardDAV
// ============================================================================

#[napi]
pub async fn save_user_profile(profile_json: String) -> Result<()> {
    let engine = get_engine()?;
    let profile: UserProfile = from_json(&profile_json, "UserProfile")?;
    run_blocking("保存个人资料", move || engine.save_user_profile(&profile)).await
}

#[napi]
pub async fn save_system_settings(settings_json: String) -> Result<()> {
    let engine = get_engine()?;
    let settings: SystemSettingsState = from_json(&settings_json, "SystemSettingsState")?;
    run_blocking("保存系统设置", move || engine.save_system_settings(&settings)).await
}

#[napi]
pub async fn toggle_contact_star(email: String) -> Result<String> {
    let engine = get_engine()?;
    let starred = run_blocking("更新星标联系人", move || engine.toggle_contact_star(&email)).await?;
    to_json(&starred)
}

#[napi]
pub async fn get_carddav_config() -> Result<String> {
    let engine = get_engine()?;
    let cfg = run_blocking("读取 CardDAV 配置", move || engine.get_carddav_config()).await?;
    to_json(&cfg)
}

#[napi]
pub async fn sync_carddav_contacts(input_json: String) -> Result<String> {
    let engine = get_engine()?;
    let input: CardDavConfigInput = from_json(&input_json, "CardDavConfigInput")?;
    let res = engine
        .sync_carddav_contacts(input)
        .await
        .map_err(Error::from_reason)?;
    to_json(&res)
}

#[napi]
pub async fn import_contacts_text(content: String, file_name: String) -> Result<String> {
    let engine = get_engine()?;
    let res = run_blocking("导入通讯录文本", move || {
        engine.import_contacts_text(&content, &file_name)
    })
    .await?;
    to_json(&res)
}
