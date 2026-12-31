use crate::crypto::LocalCipher;
use crate::models::*;
use chrono::{DateTime, Datelike, Local, TimeZone};
use rusqlite::{params, params_from_iter, types::Value, Connection, OptionalExtension};
use std::fs;
use std::path::{Path, PathBuf};
use uuid::Uuid;

#[derive(Clone)]
pub struct AccountSecretRecord {
    pub account: ConnectedAccount,
    pub auth_code: String,
    pub last_uid: u32,
}

pub struct AttachmentCacheRecord {
    pub id: String,
    pub email_id: String,
    pub name: String,
    pub mime_type: String,
    pub size_bytes: i64,
    pub cache_rel_path: Option<String>,
    pub part_index: usize,
}

#[derive(Debug, Default, Clone)]
pub struct IncomingFilterOutcome {
    pub blocked: bool,
    pub matched_rule_id: Option<String>,
    pub matched_rule_name: Option<String>,
    pub notify_muted: bool,
    pub notify_color: Option<String>,
    pub notify_style: Option<String>,
}

pub struct Database {
    conn: Connection,
    cipher: LocalCipher,
    pub data_dir: PathBuf,
    pub attachments_dir: PathBuf,
    pub db_path: PathBuf,
    pub portable_mode: bool,
}

impl Database {
    #[allow(dead_code)]
    pub fn initialize() -> Result<Self, String> {
        Self::initialize_with_dirs(vec![])
    }

    #[allow(dead_code)]
    pub fn initialize_with_dir(app_data_dir: Option<PathBuf>) -> Result<Self, String> {
        let candidates = app_data_dir.into_iter().collect();
        Self::initialize_with_dirs(candidates)
    }

    pub fn initialize_with_dirs(candidate_dirs: Vec<PathBuf>) -> Result<Self, String> {
        let (data_dir, portable_mode) = resolve_data_dir_candidates(candidate_dirs)?;
        Self::open(data_dir, portable_mode)
    }

    pub fn open(data_dir: PathBuf, portable_mode: bool) -> Result<Self, String> {
        fs::create_dir_all(&data_dir).map_err(|e| format!("无法创建数据目录 ({}): {}", data_dir.display(), e))?;

        let attachments_dir = data_dir.join("attachments");
        fs::create_dir_all(&attachments_dir).map_err(|e| format!("无法创建附件目录: {}", e))?;

        let cipher = LocalCipher::load_or_create(&data_dir)?;
        let db_path = data_dir.join("linenmail.db");

        let conn = Connection::open(&db_path).map_err(|e| format!("无法打开本地 SQLite 数据库: {}", e))?;
        // Wait up to 8s when another instance (e.g. hidden system tray process) or antivirus touches the DB
        let _ = conn.busy_timeout(std::time::Duration::from_secs(8));
        let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
        // WAL & synchronous pragmas are best-effort so transient locks or mobile FS quirks never crash startup
        let _ = conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;",
        );

        let mut db = Self {
            conn,
            cipher,
            data_dir,
            attachments_dir,
            db_path,
            portable_mode,
        };

        let mut last_mig_err: Option<String> = None;
        for attempt in 0..4 {
            match db.run_migrations() {
                Ok(()) => {
                    last_mig_err = None;
                    break;
                }
                Err(e) => {
                    last_mig_err = Some(e);
                    if attempt < 3 {
                        std::thread::sleep(std::time::Duration::from_millis(300));
                    }
                }
            }
        }

        if let Some(err) = last_mig_err {
            let err_lower = err.to_lowercase();
            let looks_corrupt = err_lower.contains("malformed")
                || err_lower.contains("corrupt")
                || err_lower.contains("not a database")
                || err_lower.contains("disk i/o error");
            if looks_corrupt {
                let data_dir_ref = db.data_dir.clone();
                let db_path_ref = db.db_path.clone();
                let attachments_dir_ref = db.attachments_dir.clone();
                let portable_flag = db.portable_mode;
                append_startup_warning(
                    &data_dir_ref,
                    &format!("Detected corrupted SQLite DB ({}); backing up and recreating", err),
                );
                drop(db);

                let stamp = Local::now().format("%Y%m%d_%H%M%S").to_string();
                let _ = fs::rename(
                    &db_path_ref,
                    data_dir_ref.join(format!("linenmail.db.corrupt-{}", stamp)),
                );
                let _ = fs::remove_file(data_dir_ref.join("linenmail.db-wal"));
                let _ = fs::remove_file(data_dir_ref.join("linenmail.db-shm"));

                let fresh_cipher = LocalCipher::load_or_create(&data_dir_ref)?;
                let fresh_conn = Connection::open(&db_path_ref)
                    .map_err(|e| format!("重建本地 SQLite 数据库失败: {}", e))?;
                let _ = fresh_conn.busy_timeout(std::time::Duration::from_secs(8));
                let _ = fresh_conn.execute_batch("PRAGMA foreign_keys = ON;");
                let _ = fresh_conn.execute_batch(
                    "PRAGMA journal_mode = WAL;
                     PRAGMA synchronous = NORMAL;",
                );
                db = Self {
                    conn: fresh_conn,
                    cipher: fresh_cipher,
                    data_dir: data_dir_ref,
                    attachments_dir: attachments_dir_ref,
                    db_path: db_path_ref,
                    portable_mode: portable_flag,
                };
                db.run_migrations()?;
            } else {
                return Err(err);
            }
        }

        // Startup defaults & one-time cleanup migrations should never brick app launch
        if let Err(e) = db.seed_defaults_if_empty() {
            append_startup_warning(&db.data_dir, &format!("seed_defaults_if_empty: {}", e));
        }
        if let Err(e) = db.cleanup_legacy_seed_data() {
            append_startup_warning(&db.data_dir, &format!("cleanup_legacy_seed_data: {}", e));
        }
        if let Err(e) = db.cleanup_stored_html_entities() {
            append_startup_warning(&db.data_dir, &format!("cleanup_stored_html_entities: {}", e));
        }
        if let Err(e) = db.cleanup_css_in_stored_previews() {
            append_startup_warning(&db.data_dir, &format!("cleanup_css_in_stored_previews: {}", e));
        }
        if let Err(e) = db.cleanup_unconfigured_default_llm_profiles() {
            append_startup_warning(
                &db.data_dir,
                &format!("cleanup_unconfigured_default_llm_profiles: {}", e),
            );
        }
        if let Err(e) = db.backfill_directory_contacts() {
            append_startup_warning(&db.data_dir, &format!("backfill_directory_contacts: {}", e));
        }

        Ok(db)
    }

    fn run_migrations(&self) -> Result<(), String> {
        self.conn
            .execute_batch(
                "
                CREATE TABLE IF NOT EXISTS accounts (
                    id TEXT PRIMARY KEY,
                    email TEXT NOT NULL UNIQUE,
                    badge_char TEXT NOT NULL,
                    description TEXT NOT NULL,
                    is_default INTEGER NOT NULL DEFAULT 0,
                    provider TEXT NOT NULL DEFAULT '自定义 IMAP',
                    imap_host TEXT NOT NULL DEFAULT '',
                    imap_port INTEGER NOT NULL DEFAULT 993,
                    smtp_host TEXT NOT NULL DEFAULT '',
                    smtp_port INTEGER NOT NULL DEFAULT 465,
                    auth_code_enc TEXT NOT NULL DEFAULT '',
                    last_uid INTEGER NOT NULL DEFAULT 0,
                    last_sync_at TEXT
                );

                CREATE TABLE IF NOT EXISTS emails (
                    id TEXT PRIMARY KEY,
                    account_id TEXT,
                    remote_uid INTEGER,
                    message_id TEXT,
                    sender TEXT NOT NULL,
                    email TEXT NOT NULL,
                    recipient TEXT,
                    cc TEXT,
                    avatar_img TEXT,
                    initials TEXT NOT NULL,
                    subject TEXT NOT NULL,
                    preview TEXT NOT NULL,
                    time_label TEXT NOT NULL,
                    full_time TEXT NOT NULL,
                    timestamp_ms INTEGER NOT NULL,
                    unread INTEGER NOT NULL DEFAULT 1,
                    starred INTEGER NOT NULL DEFAULT 0,
                    archived INTEGER NOT NULL DEFAULT 0,
                    deleted INTEGER NOT NULL DEFAULT 0,
                    folder TEXT NOT NULL DEFAULT 'inbox',
                    tag TEXT NOT NULL DEFAULT '',
                    paragraphs_json TEXT NOT NULL,
                    body_html TEXT,
                    signoff TEXT NOT NULL DEFAULT ''
                );

                CREATE INDEX IF NOT EXISTS idx_emails_folder_time ON emails(folder, deleted, timestamp_ms DESC);
                CREATE INDEX IF NOT EXISTS idx_emails_account_uid ON emails(account_id, remote_uid);
                CREATE INDEX IF NOT EXISTS idx_emails_message_id ON emails(message_id);

                CREATE TABLE IF NOT EXISTS attachments (
                    id TEXT PRIMARY KEY,
                    email_id TEXT NOT NULL,
                    name TEXT NOT NULL,
                    mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
                    size_bytes INTEGER NOT NULL DEFAULT 0,
                    size_label TEXT NOT NULL,
                    cache_rel_path TEXT,
                    part_index INTEGER NOT NULL DEFAULT 0,
                    FOREIGN KEY(email_id) REFERENCES emails(id) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_attachments_email ON attachments(email_id);

                CREATE TABLE IF NOT EXISTS smart_folders (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    icon TEXT NOT NULL,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    conditions_json TEXT NOT NULL,
                    action_text TEXT NOT NULL,
                    tag TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS labels (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL UNIQUE,
                    dot_class TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS filter_rules (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    condition_text TEXT NOT NULL,
                    action_text TEXT NOT NULL,
                    hits INTEGER NOT NULL DEFAULT 0,
                    enabled INTEGER NOT NULL DEFAULT 1,
                    logic TEXT,
                    conditions_json TEXT,
                    has_attachment INTEGER,
                    action_tag TEXT,
                    action_folder TEXT,
                    action_folder_name TEXT,
                    action_archive INTEGER,
                    action_mark_read INTEGER,
                    action_star INTEGER,
                    notify_enabled INTEGER,
                    notify_color TEXT,
                    notify_style TEXT
                );

                CREATE TABLE IF NOT EXISTS llm_profiles (
                    id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    base_url TEXT NOT NULL,
                    api_key_enc TEXT NOT NULL DEFAULT '',
                    model TEXT NOT NULL,
                    temperature REAL NOT NULL DEFAULT 0.3,
                    active INTEGER NOT NULL DEFAULT 0,
                    enable_translate INTEGER NOT NULL DEFAULT 1,
                    enable_polish INTEGER NOT NULL DEFAULT 1
                );

                CREATE TABLE IF NOT EXISTS drafts (
                    id TEXT PRIMARY KEY,
                    recipients_json TEXT NOT NULL,
                    cc TEXT NOT NULL DEFAULT '',
                    subject TEXT NOT NULL DEFAULT '',
                    body TEXT NOT NULL DEFAULT '',
                    attachments_json TEXT NOT NULL DEFAULT '[]',
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS scheduled_emails (
                    id TEXT PRIMARY KEY,
                    account_id TEXT,
                    recipients_json TEXT NOT NULL,
                    cc TEXT NOT NULL DEFAULT '',
                    subject TEXT NOT NULL,
                    body TEXT NOT NULL,
                    attachments_json TEXT NOT NULL DEFAULT '[]',
                    scheduled_at_ms INTEGER NOT NULL,
                    scheduled_label TEXT NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending'
                );

                CREATE TABLE IF NOT EXISTS kv_store (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS directory_contacts (
                    email TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    role TEXT NOT NULL DEFAULT '',
                    department TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL DEFAULT 'email',
                    updated_at TEXT NOT NULL
                );

                CREATE TABLE IF NOT EXISTS imap_folders (
                    id TEXT PRIMARY KEY,
                    account_id TEXT NOT NULL,
                    raw_name TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    folder_key TEXT NOT NULL,
                    delimiter TEXT NOT NULL DEFAULT '/',
                    kind TEXT NOT NULL DEFAULT 'custom',
                    last_uid INTEGER NOT NULL DEFAULT 0,
                    synced_at TEXT
                );

                CREATE INDEX IF NOT EXISTS idx_imap_folders_account ON imap_folders(account_id);

                CREATE TABLE IF NOT EXISTS email_translations (
                    email_id TEXT NOT NULL,
                    target_lang TEXT NOT NULL,
                    engine TEXT NOT NULL,
                    subject TEXT NOT NULL,
                    paragraphs_json TEXT NOT NULL,
                    provider_label TEXT NOT NULL,
                    updated_at TEXT NOT NULL,
                    PRIMARY KEY (email_id, target_lang, engine)
                );

                CREATE INDEX IF NOT EXISTS idx_email_translations_email ON email_translations(email_id);

                CREATE TABLE IF NOT EXISTS email_summaries (
                    cache_key TEXT PRIMARY KEY,
                    email_id TEXT NOT NULL,
                    scope TEXT NOT NULL DEFAULT 'single',
                    content_hash TEXT NOT NULL DEFAULT '',
                    conclusion TEXT NOT NULL,
                    action_items_json TEXT NOT NULL DEFAULT '[]',
                    deadline TEXT,
                    provider_label TEXT NOT NULL DEFAULT '',
                    updated_at TEXT NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_email_summaries_email ON email_summaries(email_id);
                ",
            )
            .map_err(|e| format!("数据库表结构迁移失败: {}", e))?;

        // Idempotent column migrations for existing databases
        let _ = self
            .conn
            .execute("ALTER TABLE filter_rules ADD COLUMN action_folder TEXT", []);
        let _ = self
            .conn
            .execute("ALTER TABLE filter_rules ADD COLUMN action_folder_name TEXT", []);
        let _ = self
            .conn
            .execute("ALTER TABLE emails ADD COLUMN body_html TEXT", []);
        let _ = self.conn.execute(
            "ALTER TABLE llm_profiles ADD COLUMN api_format TEXT NOT NULL DEFAULT ''",
            [],
        );
        let _ = self
            .conn
            .execute("ALTER TABLE filter_rules ADD COLUMN notify_enabled INTEGER", []);
        let _ = self
            .conn
            .execute("ALTER TABLE filter_rules ADD COLUMN notify_color TEXT", []);
        let _ = self
            .conn
            .execute("ALTER TABLE filter_rules ADD COLUMN notify_style TEXT", []);
        let _ = self
            .conn
            .execute("ALTER TABLE drafts ADD COLUMN body_html TEXT", []);
        let _ = self.conn.execute(
            "ALTER TABLE drafts ADD COLUMN inline_images_json TEXT NOT NULL DEFAULT '[]'",
            [],
        );
        let _ = self
            .conn
            .execute("ALTER TABLE scheduled_emails ADD COLUMN body_html TEXT", []);
        let _ = self.conn.execute(
            "ALTER TABLE scheduled_emails ADD COLUMN inline_images_json TEXT NOT NULL DEFAULT '[]'",
            [],
        );
        let _ = self
            .conn
            .execute("ALTER TABLE emails ADD COLUMN in_reply_to TEXT", []);
        let _ = self.conn.execute(
            "ALTER TABLE emails ADD COLUMN references_json TEXT NOT NULL DEFAULT '[]'",
            [],
        );
        let _ = self.conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_emails_in_reply_to ON emails(in_reply_to)",
            [],
        );
        let _ = self
            .conn
            .execute("ALTER TABLE drafts ADD COLUMN in_reply_to TEXT", []);
        let _ = self.conn.execute(
            "ALTER TABLE drafts ADD COLUMN references_json TEXT NOT NULL DEFAULT '[]'",
            [],
        );
        let _ = self
            .conn
            .execute("ALTER TABLE scheduled_emails ADD COLUMN in_reply_to TEXT", []);
        let _ = self.conn.execute(
            "ALTER TABLE scheduled_emails ADD COLUMN references_json TEXT NOT NULL DEFAULT '[]'",
            [],
        );
        Ok(())
    }

    fn seed_defaults_if_empty(&self) -> Result<(), String> {
        if self.get_kv::<UserProfile>("user_profile").ok().flatten().is_none() {
            let _ = self.set_kv("user_profile", &UserProfile::default());
        }

        if self
            .get_kv::<SystemSettingsState>("system_settings")
            .ok()
            .flatten()
            .is_none()
        {
            let _ = self.set_kv("system_settings", &SystemSettingsState::default());
        }

        Ok(())
    }

    /// One-time migration to remove legacy unconfigured default LLM profiles (`llm-1`, `llm-2`)
    /// when they have no API key saved, without affecting any user-configured models.
    fn cleanup_unconfigured_default_llm_profiles(&self) -> Result<(), String> {
        if self
            .get_kv::<bool>("cleaned_default_llm_v1")
            .ok()
            .flatten()
            .unwrap_or(false)
        {
            return Ok(());
        }

        let _ = self.conn.execute(
            "DELETE FROM llm_profiles WHERE id IN ('llm-1', 'llm-2') AND TRIM(COALESCE(api_key_enc, '')) = ''",
            [],
        );

        let _ = self.set_kv("cleaned_default_llm_v1", &true);
        Ok(())
    }

    /// One-time migration to remove legacy demo/seed records from databases created in v1.0.0
    /// without touching any user-created folders, labels, accounts, or real synced emails.
    fn cleanup_legacy_seed_data(&self) -> Result<(), String> {
        if self
            .get_kv::<bool>("cleaned_seed_data_v1")
            .ok()
            .flatten()
            .unwrap_or(false)
        {
            return Ok(());
        }

        let _ = self.conn.execute(
            "DELETE FROM smart_folders WHERE id IN ('sf-1', 'sf-2', 'sf-3', 'sf-4')",
            [],
        );
        let _ = self.conn.execute(
            "DELETE FROM labels WHERE id IN ('lbl-1', 'lbl-2', 'lbl-3', 'lbl-4', 'lbl-5', 'lbl-6')",
            [],
        );
        let _ = self.conn.execute(
            "DELETE FROM filter_rules WHERE id IN ('flt-1', 'flt-2', 'flt-3')",
            [],
        );
        let _ = self.conn.execute("DELETE FROM emails WHERE id = 'mail-welcome-1'", []);
        let _ = self.conn.execute(
            "UPDATE emails SET tag = '' WHERE tag IN ('设计评审', '品牌合作', '工程研发', '精选订阅', '日程通知', '财务票据')",
            [],
        );

        if let Ok(Some(mut settings)) = self.get_kv::<SystemSettingsState>("system_settings") {
            let orig_len = settings.blocklist.len();
            settings
                .blocklist
                .retain(|b| b != "promo@ads-network.cn" && b != "@spam-digest.io");
            if settings.blocklist.len() != orig_len {
                let _ = self.set_kv("system_settings", &settings);
            }
        }

        let _ = self.set_kv("cleaned_seed_data_v1", &true);
        Ok(())
    }

    /// One-time migration to decode legacy HTML entities (e.g. &nbsp; / &amp;nbsp;)
    /// stored in previously synced emails in SQLite.
    fn cleanup_stored_html_entities(&self) -> Result<(), String> {
        if self
            .get_kv::<bool>("cleaned_html_entities_v1")
            .ok()
            .flatten()
            .unwrap_or(false)
        {
            return Ok(());
        }

        let rows: Vec<(String, String, String, String, String)> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id, subject, preview, paragraphs_json, signoff FROM emails")
                .map_err(|e| format!("查询历史邮件失败: {}", e))?;
            let iter = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                    ))
                })
                .map_err(|e| format!("读取历史邮件失败: {}", e))?;
            iter.flatten().collect()
        };

        let tx_started = !rows.is_empty() && self.conn.execute_batch("BEGIN IMMEDIATE;").is_ok();
        for (id, subject, preview, paragraphs_json, signoff) in rows {
            let needs_clean = subject.contains('&')
                || preview.contains('&')
                || paragraphs_json.contains('&')
                || signoff.contains('&')
                || paragraphs_json.contains('\u{00a0}');
            if !needs_clean {
                continue;
            }
            let clean_subject = crate::mail_protocol::decode_html_entities(&subject);
            let clean_preview = crate::mail_protocol::decode_html_entities(&preview)
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ");
            let clean_signoff = crate::mail_protocol::decode_html_entities(&signoff);
            let parsed_paras: Vec<String> =
                serde_json::from_str(&paragraphs_json).unwrap_or_default();
            let clean_paras: Vec<String> = parsed_paras
                .into_iter()
                .map(|p| {
                    crate::mail_protocol::decode_html_entities(&p)
                        .trim()
                        .to_string()
                })
                .filter(|p| !p.is_empty())
                .collect();
            let new_paras_json =
                serde_json::to_string(&clean_paras).unwrap_or(paragraphs_json);

            let _ = self.conn.execute(
                "UPDATE emails SET subject = ?1, preview = ?2, paragraphs_json = ?3, signoff = ?4 WHERE id = ?5",
                params![clean_subject, clean_preview, new_paras_json, clean_signoff, id],
            );
        }
        if tx_started {
            let _ = self.conn.execute_batch("COMMIT;");
        }

        let _ = self.set_kv("cleaned_html_entities_v1", &true);
        Ok(())
    }

    /// One-time migration to regenerate clean previews & plain paragraphs for previously synced
    /// HTML emails whose stored preview leaked raw `<style>` CSS selectors (e.g. `.fix_media`).
    fn cleanup_css_in_stored_previews(&self) -> Result<(), String> {
        if self
            .get_kv::<bool>("cleaned_css_previews_v1")
            .ok()
            .flatten()
            .unwrap_or(false)
        {
            return Ok(());
        }

        let rows: Vec<(String, String, String, Option<String>)> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id, preview, paragraphs_json, body_html FROM emails")
                .map_err(|e| format!("查询历史邮件摘要失败: {}", e))?;
            let iter = stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, String>(2)?,
                        r.get::<_, Option<String>>(3)?,
                    ))
                })
                .map_err(|e| format!("读取历史邮件摘要失败: {}", e))?;
            iter.flatten().collect()
        };

        let mut updates: Vec<(String, String, String)> = Vec::new();
        for (id, preview, paragraphs_json, body_html) in rows {
            let parsed_paras: Vec<String> =
                serde_json::from_str(&paragraphs_json).unwrap_or_default();
            let first_para_bad = parsed_paras
                .first()
                .map(|p| crate::mail_protocol::looks_like_css_or_html_line(p))
                .unwrap_or(false);
            let preview_bad = crate::mail_protocol::looks_like_css_or_html_line(&preview)
                || crate::mail_protocol::looks_like_css_or_html_blob(&preview);
            if !preview_bad && !first_para_bad {
                continue;
            }

            let mut clean_paras: Vec<String> = if let Some(ref html) = body_html {
                if !html.trim().is_empty() {
                    crate::mail_protocol::strip_html_safely(html)
                        .lines()
                        .map(|l| l.trim().to_string())
                        .filter(|l| !l.is_empty() && !crate::mail_protocol::looks_like_css_or_html_line(l))
                        .collect()
                } else {
                    Vec::new()
                }
            } else {
                Vec::new()
            };

            if clean_paras.is_empty() {
                clean_paras = parsed_paras
                    .into_iter()
                    .filter(|p| !p.trim().is_empty() && !crate::mail_protocol::looks_like_css_or_html_line(p))
                    .collect();
            }
            if clean_paras.is_empty() {
                clean_paras.push("（此邮件为图文内容，请点击查看详情）".into());
            }

            let new_preview: String = clean_paras
                .iter()
                .take(3)
                .map(|s| s.as_str())
                .collect::<Vec<_>>()
                .join(" ")
                .split_whitespace()
                .collect::<Vec<_>>()
                .join(" ")
                .chars()
                .take(110)
                .collect();

            if let Ok(new_paras_json) = serde_json::to_string(&clean_paras) {
                updates.push((id, new_preview, new_paras_json));
            }
        }

        if !updates.is_empty() {
            let tx_started = self.conn.execute_batch("BEGIN IMMEDIATE;").is_ok();
            for (id, new_preview, new_paras_json) in updates {
                let _ = self.conn.execute(
                    "UPDATE emails SET preview = ?1, paragraphs_json = ?2 WHERE id = ?3",
                    params![new_preview, new_paras_json, id],
                );
            }
            if tx_started {
                let _ = self.conn.execute_batch("COMMIT;");
            }
        }

        let _ = self.set_kv("cleaned_css_previews_v1", &true);
        Ok(())
    }

    pub fn get_kv<T: serde::de::DeserializeOwned>(&self, key: &str) -> Result<Option<T>, String> {
        let raw: Option<String> = self
            .conn
            .query_row(
                "SELECT value_json FROM kv_store WHERE key = ?1",
                params![key],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("读取配置失败: {}", e))?;
        match raw {
            Some(s) => serde_json::from_str(&s)
                .map(Some)
                .map_err(|e| format!("解析配置失败: {}", e)),
            None => Ok(None),
        }
    }

    pub fn set_kv<T: serde::Serialize>(&self, key: &str, value: &T) -> Result<(), String> {
        let json = serde_json::to_string(value).map_err(|e| format!("序列化配置失败: {}", e))?;
        self.conn
            .execute(
                "INSERT INTO kv_store (key, value_json) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
                params![key, json],
            )
            .map_err(|e| format!("保存配置失败: {}", e))?;
        Ok(())
    }

    pub fn get_user_profile(&self) -> Result<UserProfile, String> {
        Ok(self
            .get_kv::<UserProfile>("user_profile")
            .ok()
            .flatten()
            .unwrap_or_default())
    }

    pub fn get_system_settings(&self) -> Result<SystemSettingsState, String> {
        let mut settings = self
            .get_kv::<SystemSettingsState>("system_settings")
            .ok()
            .flatten()
            .unwrap_or_default();
        let stats = self.get_cache_stats();
        settings.cache_bytes = stats.cache_bytes;
        settings.db_size_bytes = stats.db_size_bytes;
        settings.cache_text = stats.cache_text;
        Ok(settings)
    }

    pub fn get_email_translation(
        &self,
        email_id: &str,
        target_lang: &str,
        engine: &str,
    ) -> Result<Option<EmailTranslationRecord>, String> {
        self.conn
            .query_row(
                "SELECT email_id, target_lang, engine, subject, paragraphs_json, provider_label, updated_at
                 FROM email_translations
                 WHERE email_id = ?1 AND target_lang = ?2 AND engine = ?3",
                params![email_id, target_lang, engine],
                |row| {
                    let p_json: String = row.get(4)?;
                    let paragraphs: Vec<String> =
                        serde_json::from_str(&p_json).unwrap_or_default();
                    Ok(EmailTranslationRecord {
                        email_id: row.get(0)?,
                        target_lang: row.get(1)?,
                        engine: row.get(2)?,
                        subject: row.get(3)?,
                        paragraphs,
                        provider_label: row.get(5)?,
                        updated_at: row.get(6)?,
                    })
                },
            )
            .optional()
            .map_err(|e| format!("读取本地译文缓存失败: {}", e))
    }

    pub fn get_latest_email_translation(
        &self,
        email_id: &str,
    ) -> Result<Option<EmailTranslationRecord>, String> {
        self.conn
            .query_row(
                "SELECT email_id, target_lang, engine, subject, paragraphs_json, provider_label, updated_at
                 FROM email_translations
                 WHERE email_id = ?1
                 ORDER BY updated_at DESC
                 LIMIT 1",
                params![email_id],
                |row| {
                    let p_json: String = row.get(4)?;
                    let paragraphs: Vec<String> =
                        serde_json::from_str(&p_json).unwrap_or_default();
                    Ok(EmailTranslationRecord {
                        email_id: row.get(0)?,
                        target_lang: row.get(1)?,
                        engine: row.get(2)?,
                        subject: row.get(3)?,
                        paragraphs,
                        provider_label: row.get(5)?,
                        updated_at: row.get(6)?,
                    })
                },
            )
            .optional()
            .map_err(|e| format!("读取最近译文缓存失败: {}", e))
    }

    pub fn save_email_translation(&self, rec: &EmailTranslationRecord) -> Result<(), String> {
        let p_json = serde_json::to_string(&rec.paragraphs).unwrap_or_else(|_| "[]".into());
        let ts = if rec.updated_at.trim().is_empty() {
            Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
        } else {
            rec.updated_at.clone()
        };
        self.conn
            .execute(
                "INSERT OR REPLACE INTO email_translations
                 (email_id, target_lang, engine, subject, paragraphs_json, provider_label, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    rec.email_id,
                    rec.target_lang,
                    rec.engine,
                    rec.subject,
                    p_json,
                    rec.provider_label,
                    ts,
                ],
            )
            .map_err(|e| format!("保存本地译文缓存失败: {}", e))?;
        Ok(())
    }

    pub fn get_email_summary(
        &self,
        cache_key: &str,
    ) -> Result<Option<EmailSummaryRecord>, String> {
        self.conn
            .query_row(
                "SELECT cache_key, email_id, scope, content_hash, conclusion, action_items_json, deadline, provider_label, updated_at
                 FROM email_summaries
                 WHERE cache_key = ?1",
                params![cache_key],
                |row| {
                    let items_json: String = row.get(5)?;
                    let action_items: Vec<String> =
                        serde_json::from_str(&items_json).unwrap_or_default();
                    let raw_deadline: Option<String> = row.get(6)?;
                    let deadline = raw_deadline
                        .map(|s| s.trim().to_string())
                        .filter(|s| !s.is_empty());
                    Ok(EmailSummaryRecord {
                        cache_key: row.get(0)?,
                        email_id: row.get(1)?,
                        scope: row.get(2)?,
                        content_hash: row.get(3)?,
                        conclusion: row.get(4)?,
                        action_items,
                        deadline,
                        provider_label: row.get(7)?,
                        updated_at: row.get(8)?,
                    })
                },
            )
            .optional()
            .map_err(|e| format!("读取本地要点提炼缓存失败: {}", e))
    }

    pub fn save_email_summary(&self, rec: &EmailSummaryRecord) -> Result<(), String> {
        let items_json =
            serde_json::to_string(&rec.action_items).unwrap_or_else(|_| "[]".into());
        let scope = if rec.scope.trim().is_empty() {
            "single"
        } else {
            rec.scope.trim()
        };
        let deadline = rec
            .deadline
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());
        let ts = if rec.updated_at.trim().is_empty() {
            Local::now().format("%Y-%m-%d %H:%M:%S").to_string()
        } else {
            rec.updated_at.clone()
        };
        self.conn
            .execute(
                "INSERT OR REPLACE INTO email_summaries
                 (cache_key, email_id, scope, content_hash, conclusion, action_items_json, deadline, provider_label, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    rec.cache_key,
                    rec.email_id,
                    scope,
                    rec.content_hash,
                    rec.conclusion,
                    items_json,
                    deadline,
                    rec.provider_label,
                    ts,
                ],
            )
            .map_err(|e| format!("保存本地要点提炼缓存失败: {}", e))?;
        Ok(())
    }

    pub fn get_cache_stats(&self) -> CacheStats {
        let mut cache_bytes: i64 = 0;
        let mut cached_files: usize = 0;
        if let Ok(entries) = fs::read_dir(&self.attachments_dir) {
            for entry in entries.flatten() {
                if let Ok(meta) = entry.metadata() {
                    if meta.is_file() {
                        cache_bytes += meta.len() as i64;
                        cached_files += 1;
                    }
                }
            }
        }
        let db_size_bytes = fs::metadata(&self.db_path)
            .map(|m| m.len() as i64)
            .unwrap_or(0);

        let cache_text = format!(
            "已缓存 {} 个附件（占用 {}） · 本地数据库 {}",
            cached_files,
            format_bytes(cache_bytes),
            format_bytes(db_size_bytes)
        );

        CacheStats {
            cache_bytes,
            db_size_bytes,
            cached_files,
            cache_text,
            data_dir: self.data_dir.to_string_lossy().to_string(),
            portable_mode: self.portable_mode,
        }
    }

    pub fn clear_attachment_cache(&self) -> Result<CacheStats, String> {
        if let Ok(entries) = fs::read_dir(&self.attachments_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() {
                    let _ = fs::remove_file(path);
                }
            }
        }
        self.conn
            .execute("UPDATE attachments SET cache_rel_path = NULL", [])
            .map_err(|e| format!("更新附件缓存状态失败: {}", e))?;
        Ok(self.get_cache_stats())
    }

    pub fn write_attachment_to_cache(&self, att_id: &str, orig_name: &str, data: &[u8]) -> Result<String, String> {
        let clean = sanitize_filename(orig_name);
        let rel = format!("{}_{}", att_id, clean);
        let target = self.safe_cache_path(&rel)?;
        fs::write(&target, data).map_err(|e| format!("写入附件缓存失败: {}", e))?;
        Ok(rel)
    }

    pub fn safe_cache_path(&self, rel_name: &str) -> Result<PathBuf, String> {
        if rel_name.is_empty()
            || rel_name.contains('/')
            || rel_name.contains('\\')
            || rel_name.contains("..")
            || rel_name.contains('\0')
        {
            return Err("非法的附件缓存路径".into());
        }
        let candidate = self.attachments_dir.join(rel_name);
        let base_canon = self
            .attachments_dir
            .canonicalize()
            .unwrap_or_else(|_| self.attachments_dir.clone());
        let parent_canon = candidate
            .parent()
            .and_then(|p| p.canonicalize().ok())
            .unwrap_or_else(|| self.attachments_dir.clone());
        if parent_canon != base_canon {
            return Err("附件路径越界被拒绝".into());
        }
        Ok(candidate)
    }

    pub fn save_account(&self, input: &AccountConfigInput) -> Result<ConnectedAccount, String> {
        let email = input.email.trim().to_lowercase();
        if email.is_empty() || !email.contains('@') {
            return Err("请输入有效的邮箱地址".into());
        }

        let existing_id: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM accounts WHERE lower(email) = ?1",
                params![email],
                |r| r.get(0),
            )
            .optional()
            .map_err(|e| format!("查询账户失败: {}", e))?;

        let id = input
            .id
            .clone()
            .or(existing_id)
            .unwrap_or_else(|| format!("acc-{}", Uuid::new_v4()));

        let total_accounts: i64 = self
            .conn
            .query_row("SELECT COUNT(*) FROM accounts", [], |r| r.get(0))
            .unwrap_or(0);
        let is_default = input.is_default || total_accounts == 0;

        if is_default {
            let _ = self.conn.execute("UPDATE accounts SET is_default = 0", []);
        }

        let label = input
            .label
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(input.provider.as_str());
        let badge = input
            .badge_char
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| label.chars().next().map(|c| c.to_string()).unwrap_or_else(|| "邮".into()));
        let description = format!("{} · IMAP/SMTP 已连接", label);

        let encrypted_auth = if !input.auth_code.trim().is_empty() {
            self.cipher.encrypt(input.auth_code.trim())?
        } else {
            self.conn
                .query_row(
                    "SELECT auth_code_enc FROM accounts WHERE id = ?1",
                    params![id],
                    |r| r.get::<_, String>(0),
                )
                .unwrap_or_default()
        };

        self.conn
            .execute(
                "INSERT INTO accounts
                 (id, email, badge_char, description, is_default, provider, imap_host, imap_port, smtp_host, smtp_port, auth_code_enc)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
                 ON CONFLICT(id) DO UPDATE SET
                   email = excluded.email,
                   badge_char = excluded.badge_char,
                   description = excluded.description,
                   is_default = CASE WHEN excluded.is_default = 1 THEN 1 ELSE accounts.is_default END,
                   provider = excluded.provider,
                   imap_host = excluded.imap_host,
                   imap_port = excluded.imap_port,
                   smtp_host = excluded.smtp_host,
                   smtp_port = excluded.smtp_port,
                   auth_code_enc = excluded.auth_code_enc",
                params![
                    id,
                    email,
                    badge,
                    description,
                    if is_default { 1 } else { 0 },
                    input.provider,
                    input.imap_host.trim(),
                    input.imap_port as i64,
                    input.smtp_host.trim(),
                    input.smtp_port as i64,
                    encrypted_auth
                ],
            )
            .map_err(|e| format!("保存邮箱账户失败: {}", e))?;

        self.list_accounts()?
            .into_iter()
            .find(|a| a.id == id)
            .ok_or_else(|| "保存账户后未找到记录".into())
    }

    pub fn list_accounts(&self) -> Result<Vec<ConnectedAccount>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, email, badge_char, description, is_default, provider, imap_host, imap_port, smtp_host, smtp_port, auth_code_enc, last_sync_at
                 FROM accounts ORDER BY is_default DESC, rowid ASC",
            )
            .map_err(|e| format!("查询账户列表失败: {}", e))?;
        let rows = stmt
            .query_map([], |row| {
                let enc: String = row.get(10)?;
                Ok(ConnectedAccount {
                    id: row.get(0)?,
                    email: row.get(1)?,
                    badge_char: row.get(2)?,
                    description: row.get(3)?,
                    is_default: row.get::<_, i64>(4)? != 0,
                    provider: row.get(5)?,
                    imap_host: row.get(6)?,
                    imap_port: Some(row.get::<_, i64>(7)? as u16),
                    smtp_host: row.get(8)?,
                    smtp_port: Some(row.get::<_, i64>(9)? as u16),
                    has_credentials: !enc.is_empty(),
                    last_sync_at: row.get(11)?,
                })
            })
            .map_err(|e| format!("读取账户行失败: {}", e))?;

        let mut list = Vec::new();
        for item in rows.flatten() {
            list.push(item);
        }
        Ok(list)
    }

    pub fn get_account_with_secret(&self, account_id: Option<&str>) -> Result<Option<AccountSecretRecord>, String> {
        let query = if account_id.is_some() {
            "SELECT id, email, badge_char, description, is_default, provider, imap_host, imap_port, smtp_host, smtp_port, auth_code_enc, last_uid, last_sync_at
             FROM accounts WHERE id = ?1 LIMIT 1"
        } else {
            "SELECT id, email, badge_char, description, is_default, provider, imap_host, imap_port, smtp_host, smtp_port, auth_code_enc, last_uid, last_sync_at
             FROM accounts ORDER BY is_default DESC, rowid ASC LIMIT 1"
        };

        let mut stmt = self.conn.prepare(query).map_err(|e| format!("准备账户查询失败: {}", e))?;
        let row_opt = if let Some(aid) = account_id {
            stmt.query_row(params![aid], |row| extract_account_secret(row))
                .optional()
        } else {
            stmt.query_row([], |row| extract_account_secret(row))
                .optional()
        }
        .map_err(|e| format!("读取账户凭证失败: {}", e))?;

        match row_opt {
            Some((mut acc, enc, last_uid)) => {
                let auth_code = self.cipher.decrypt(&enc).unwrap_or_default();
                acc.has_credentials = !auth_code.is_empty();
                Ok(Some(AccountSecretRecord {
                    account: acc,
                    auth_code,
                    last_uid,
                }))
            }
            None => Ok(None),
        }
    }

    pub fn list_accounts_with_secrets(&self) -> Result<Vec<AccountSecretRecord>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, email, badge_char, description, is_default, provider, imap_host, imap_port, smtp_host, smtp_port, auth_code_enc, last_uid, last_sync_at
                 FROM accounts ORDER BY is_default DESC, rowid ASC",
            )
            .map_err(|e| format!("读取全部账户凭证失败: {}", e))?;
        let rows = stmt
            .query_map([], |row| extract_account_secret(row))
            .map_err(|e| format!("遍历账户失败: {}", e))?;

        let mut list = Vec::new();
        for item in rows.flatten() {
            let (mut acc, enc, last_uid) = item;
            let auth_code = self.cipher.decrypt(&enc).unwrap_or_default();
            acc.has_credentials = !auth_code.is_empty();
            list.push(AccountSecretRecord {
                account: acc,
                auth_code,
                last_uid,
            });
        }
        Ok(list)
    }

    pub fn update_account_sync_cursor(&self, account_id: &str, last_uid: u32, synced_at: &str) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE accounts SET last_uid = MAX(last_uid, ?1), last_sync_at = ?2 WHERE id = ?3",
                params![last_uid as i64, synced_at, account_id],
            )
            .map_err(|e| format!("更新同步游标失败: {}", e))?;
        Ok(())
    }

    pub fn get_oldest_remote_uid(&self, account_id: &str, folder_key: &str) -> Option<u32> {
        self.conn
            .query_row(
                "SELECT MIN(remote_uid) FROM emails WHERE account_id = ?1 AND folder = ?2 AND remote_uid IS NOT NULL AND remote_uid > 0",
                params![account_id, folder_key],
                |r| r.get::<_, Option<i64>>(0),
            )
            .ok()
            .flatten()
            .map(|v| v as u32)
    }

    /// Lists all locally stored remote UIDs for a given account & folder (including
    /// locally deleted/archived rows so historical pagination never re-fetches them).
    pub fn list_remote_uids_for_folder(
        &self,
        account_id: &str,
        folder_key: &str,
    ) -> Result<std::collections::HashSet<u32>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT remote_uid FROM emails WHERE account_id = ?1 AND folder = ?2 AND remote_uid IS NOT NULL AND remote_uid > 0",
            )
            .map_err(|e| format!("查询文件夹历史 UID 失败: {}", e))?;
        let rows = stmt
            .query_map(params![account_id, folder_key], |r| r.get::<_, i64>(0))
            .map_err(|e| format!("读取文件夹历史 UID 失败: {}", e))?;
        let mut uids = std::collections::HashSet::new();
        for uid_res in rows {
            if let Ok(uid) = uid_res {
                if uid > 0 && uid <= u32::MAX as i64 {
                    uids.insert(uid as u32);
                }
            }
        }
        Ok(uids)
    }

    pub fn set_default_account(&self, account_id: &str) -> Result<(), String> {
        self.conn
            .execute("UPDATE accounts SET is_default = 0", [])
            .map_err(|e| format!("重置默认账户失败: {}", e))?;
        self.conn
            .execute(
                "UPDATE accounts SET is_default = 1 WHERE id = ?1",
                params![account_id],
            )
            .map_err(|e| format!("设置默认账户失败: {}", e))?;
        Ok(())
    }

    pub fn delete_account(&self, account_id: &str) -> Result<(), String> {
        let deleted_email: Option<String> = self
            .conn
            .query_row(
                "SELECT email FROM accounts WHERE id = ?1 LIMIT 1",
                params![account_id],
                |row| row.get(0),
            )
            .optional()
            .unwrap_or(None);

        let _ = self.conn.execute(
            "DELETE FROM imap_folders WHERE account_id = ?1",
            params![account_id],
        );
        self.conn
            .execute("DELETE FROM accounts WHERE id = ?1", params![account_id])
            .map_err(|e| format!("删除账户失败: {}", e))?;

        let normalized_email = deleted_email
            .as_deref()
            .map(|s| s.trim().to_lowercase())
            .filter(|s| !s.is_empty());

        let still_has_same_email = if let Some(ref email_lower) = normalized_email {
            self.conn
                .query_row(
                    "SELECT 1 FROM accounts WHERE LOWER(TRIM(email)) = ?1 LIMIT 1",
                    params![email_lower],
                    |_| Ok(true),
                )
                .optional()
                .unwrap_or(None)
                .unwrap_or(false)
        } else {
            false
        };

        if let Ok(Some(mut profile)) = self.get_kv::<UserProfile>("user_profile") {
            let mut changed = false;
            if profile.account_signatures.remove(account_id).is_some() {
                changed = true;
            }
            if !still_has_same_email {
                if let Some(ref email_lower) = normalized_email {
                    if profile.account_signatures.remove(email_lower).is_some() {
                        changed = true;
                    }
                    let matching_keys: Vec<String> = profile
                        .account_signatures
                        .keys()
                        .filter(|k| k.trim().to_lowercase() == *email_lower)
                        .cloned()
                        .collect();
                    for key in matching_keys {
                        if profile.account_signatures.remove(&key).is_some() {
                            changed = true;
                        }
                    }
                }
            }
            if changed {
                let _ = self.set_kv("user_profile", &profile);
            }
        }

        Ok(())
    }

    pub fn has_email_by_uid_or_msgid(
        &self,
        account_id: &str,
        folder_key: &str,
        uid: u32,
        msg_id: Option<&str>,
    ) -> bool {
        if let Ok(exists) = self.conn.query_row(
            "SELECT 1 FROM emails WHERE account_id = ?1 AND folder = ?2 AND remote_uid = ?3 LIMIT 1",
            params![account_id, folder_key, uid as i64],
            |_| Ok(true),
        ) {
            if exists {
                return true;
            }
        }
        if let Some(mid) = msg_id {
            if !mid.is_empty() {
                if let Ok(exists) = self.conn.query_row(
                    "SELECT 1 FROM emails WHERE account_id = ?1 AND folder = ?2 AND message_id = ?3 LIMIT 1",
                    params![account_id, folder_key, mid],
                    |_| Ok(true),
                ) {
                    if exists {
                        return true;
                    }
                }
            }
        }
        false
    }

    /// If a locally-recorded sent email (created right after SMTP send with remote_uid = NULL)
    /// matches an incoming server Sent folder message (same account & subject within 3 minutes),
    /// bind it to the server's folder_key & remote_uid instead of inserting a duplicate row.
    pub fn link_local_sent_if_matching(
        &self,
        account_id: &str,
        folder_key: &str,
        uid: u32,
        msg_id: Option<&str>,
        subject: &str,
        ts_ms: i64,
    ) -> bool {
        let is_sent_folder = self
            .conn
            .query_row(
                "SELECT 1 FROM imap_folders WHERE folder_key = ?1 AND kind = 'sent' LIMIT 1",
                params![folder_key],
                |_| Ok(true),
            )
            .unwrap_or(false);
        if !is_sent_folder {
            return false;
        }

        let matched_by_mid: Option<String> = msg_id
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .and_then(|mid| {
                self.conn
                    .query_row(
                        "SELECT id FROM emails
                         WHERE deleted = 0 AND account_id = ?1 AND folder = 'sent' AND remote_uid IS NULL
                           AND message_id = ?2
                         LIMIT 1",
                        params![account_id, mid],
                        |row| row.get(0),
                    )
                    .optional()
                    .ok()
                    .flatten()
            });

        let matched_id: Option<String> = matched_by_mid.or_else(|| {
            self.conn
                .query_row(
                    "SELECT id FROM emails
                     WHERE deleted = 0 AND account_id = ?1 AND folder = 'sent' AND remote_uid IS NULL
                       AND subject = ?2 AND ABS(timestamp_ms - ?3) <= 180000
                     ORDER BY ABS(timestamp_ms - ?3) ASC LIMIT 1",
                    params![account_id, subject, ts_ms],
                    |row| row.get(0),
                )
                .optional()
                .ok()
                .flatten()
        });

        if let Some(local_id) = matched_id {
            let _ = self.conn.execute(
                "UPDATE emails SET folder = ?1, remote_uid = ?2, message_id = COALESCE(message_id, ?3) WHERE id = ?4",
                params![folder_key, uid as i64, msg_id, local_id],
            );
            return true;
        }
        false
    }

    pub fn insert_email(&self, email: &EmailItem, message_id: Option<&str>) -> Result<(), String> {
        let paragraphs_json =
            serde_json::to_string(&email.paragraphs).unwrap_or_else(|_| "[]".into());
        let references_json =
            serde_json::to_string(&email.references).unwrap_or_else(|_| "[]".into());
        let effective_message_id = message_id.or(email.message_id.as_deref());
        self.conn
            .execute(
                "INSERT OR REPLACE INTO emails
                 (id, account_id, remote_uid, message_id, in_reply_to, references_json, sender, email, recipient, cc, avatar_img, initials, subject, preview, time_label, full_time, timestamp_ms, unread, starred, archived, deleted, folder, tag, paragraphs_json, body_html, signoff)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18, ?19, ?20, 0, ?21, ?22, ?23, ?24, ?25)",
                params![
                    email.id,
                    email.account_id,
                    email.remote_uid.map(|u| u as i64),
                    effective_message_id,
                    email.in_reply_to,
                    references_json,
                    email.sender,
                    email.email,
                    email.recipient,
                    email.cc,
                    email.avatar_img,
                    email.initials,
                    email.subject,
                    email.preview,
                    email.time,
                    email.full_time,
                    email.timestamp_ms,
                    if email.unread { 1 } else { 0 },
                    if email.starred { 1 } else { 0 },
                    if email.archived { 1 } else { 0 },
                    email.folder,
                    email.tag,
                    paragraphs_json,
                    email.body_html,
                    email.signoff,
                ],
            )
            .map_err(|e| format!("写入邮件到 SQLite 失败: {}", e))?;

        for (idx, att) in email.attachments.iter().enumerate() {
            let att_id = if att.id.is_empty() {
                format!("att-{}", Uuid::new_v4())
            } else {
                att.id.clone()
            };
            self.conn
                .execute(
                    "INSERT OR REPLACE INTO attachments
                     (id, email_id, name, mime_type, size_bytes, size_label, cache_rel_path, part_index)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        att_id,
                        email.id,
                        sanitize_filename(&att.name),
                        if att.mime_type.is_empty() { "application/octet-stream" } else { &att.mime_type },
                        att.size_bytes,
                        att.size,
                        att.local_path,
                        idx as i64
                    ],
                )
                .map_err(|e| format!("写入附件元数据失败: {}", e))?;
        }
        Ok(())
    }

    pub fn list_emails(&self) -> Result<Vec<EmailItem>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, account_id, remote_uid, sender, email, recipient, cc, avatar_img, initials, subject, preview, time_label, full_time, timestamp_ms, unread, starred, archived, folder, tag, paragraphs_json, body_html, signoff, message_id, in_reply_to, COALESCE(references_json, '[]')
                 FROM emails WHERE deleted = 0 ORDER BY timestamp_ms DESC",
            )
            .map_err(|e| format!("查询邮件列表失败: {}", e))?;

        let rows = stmt
            .query_map([], |row| {
                let p_json: String = row.get(19)?;
                let paragraphs: Vec<String> = serde_json::from_str(&p_json).unwrap_or_default();
                let refs_json: String = row.get(24)?;
                let references: Vec<String> = serde_json::from_str(&refs_json).unwrap_or_default();
                let ts_ms: i64 = row.get(13)?;
                Ok(EmailItem {
                    id: row.get(0)?,
                    account_id: row.get(1)?,
                    remote_uid: row.get::<_, Option<i64>>(2)?.map(|v| v as u32),
                    sender: row.get(3)?,
                    email: row.get(4)?,
                    recipient: row.get(5)?,
                    cc: row.get(6)?,
                    avatar_img: row.get(7)?,
                    initials: row.get(8)?,
                    subject: row.get(9)?,
                    preview: row.get(10)?,
                    time: format_short_time(ts_ms),
                    full_time: format_full_time(ts_ms),
                    timestamp_ms: ts_ms,
                    unread: row.get::<_, i64>(14)? != 0,
                    starred: row.get::<_, i64>(15)? != 0,
                    archived: row.get::<_, i64>(16)? != 0,
                    folder: row.get(17)?,
                    tag: row.get(18)?,
                    attachment: None,
                    attachments: vec![],
                    paragraphs,
                    body_html: row.get(20)?,
                    signoff: row.get(21)?,
                    message_id: row.get(22)?,
                    in_reply_to: row.get(23)?,
                    references,
                })
            })
            .map_err(|e| format!("读取邮件行失败: {}", e))?;

        let mut emails: Vec<EmailItem> = rows.flatten().collect();

        let mut att_stmt = self
            .conn
            .prepare(
                "SELECT id, email_id, name, mime_type, size_bytes, size_label, cache_rel_path
                 FROM attachments ORDER BY part_index ASC",
            )
            .map_err(|e| format!("查询附件列表失败: {}", e))?;
        let att_rows = att_stmt
            .query_map([], |row| {
                let rel: Option<String> = row.get(6)?;
                let cached = rel
                    .as_deref()
                    .and_then(|r| self.safe_cache_path(r).ok())
                    .map(|p| p.exists())
                    .unwrap_or(false);
                Ok((
                    row.get::<_, String>(1)?,
                    EmailAttachment {
                        id: row.get(0)?,
                        name: row.get(2)?,
                        mime_type: row.get(3)?,
                        size_bytes: row.get(4)?,
                        size: row.get(5)?,
                        local_path: rel,
                        cached,
                        content_base64: None,
                    },
                ))
            })
            .map_err(|e| format!("遍历附件行失败: {}", e))?;

        let mut map: std::collections::HashMap<String, Vec<EmailAttachment>> =
            std::collections::HashMap::new();
        for (eid, att) in att_rows.flatten() {
            map.entry(eid).or_default().push(att);
        }

        for mail in &mut emails {
            if let Some(atts) = map.remove(&mail.id) {
                mail.attachment = atts.first().cloned();
                mail.attachments = atts;
            }
        }
        Ok(emails)
    }

    /// Full-text local search across sender, recipient, cc, subject, preview,
    /// body paragraphs, signoff, HTML body (post-verified with tags stripped),
    /// and attachment names. Multiple whitespace-separated keywords use AND semantics.
    pub fn search_emails(
        &self,
        query: &str,
        account_id: Option<&str>,
        limit: usize,
    ) -> Result<Vec<EmailItem>, String> {
        let mut tokens: Vec<String> = Vec::new();
        for raw in query.split_whitespace() {
            let lower = raw.trim().to_lowercase();
            if lower.is_empty() || tokens.contains(&lower) {
                continue;
            }
            tokens.push(lower);
            if tokens.len() >= 8 {
                break;
            }
        }
        if tokens.is_empty() {
            return Ok(vec![]);
        }

        let mut sql = String::from(
            "SELECT id, account_id, remote_uid, sender, email, recipient, cc, avatar_img, initials, subject, preview, time_label, full_time, timestamp_ms, unread, starred, archived, folder, tag, paragraphs_json, body_html, signoff, message_id, in_reply_to, COALESCE(references_json, '[]')
             FROM emails
             WHERE deleted = 0",
        );
        let mut sql_params: Vec<Value> = Vec::new();

        if let Some(aid) = account_id.map(str::trim).filter(|s| !s.is_empty()) {
            sql.push_str(" AND account_id = ?");
            sql_params.push(Value::Text(aid.to_string()));
        }

        for token in &tokens {
            let escaped = token
                .replace('\\', "\\\\")
                .replace('%', "\\%")
                .replace('_', "\\_");
            let pattern = format!("%{}%", escaped);
            sql.push_str(
                " AND (
                    LOWER(sender) LIKE ? ESCAPE '\\'
                    OR LOWER(email) LIKE ? ESCAPE '\\'
                    OR LOWER(COALESCE(recipient, '')) LIKE ? ESCAPE '\\'
                    OR LOWER(COALESCE(cc, '')) LIKE ? ESCAPE '\\'
                    OR LOWER(subject) LIKE ? ESCAPE '\\'
                    OR LOWER(preview) LIKE ? ESCAPE '\\'
                    OR LOWER(paragraphs_json) LIKE ? ESCAPE '\\'
                    OR LOWER(signoff) LIKE ? ESCAPE '\\'
                    OR LOWER(COALESCE(body_html, '')) LIKE ? ESCAPE '\\'
                    OR EXISTS (
                        SELECT 1 FROM attachments a
                        WHERE a.email_id = emails.id
                          AND LOWER(a.name) LIKE ? ESCAPE '\\'
                    )
                )",
            );
            for _ in 0..10 {
                sql_params.push(Value::Text(pattern.clone()));
            }
        }

        // Fetch slightly over limit to allow post-filtering of false-positive HTML tag hits
        let fetch_limit = (limit.saturating_mul(2)).clamp(50, 1000) as i64;
        sql.push_str(" ORDER BY timestamp_ms DESC LIMIT ?");
        sql_params.push(Value::Integer(fetch_limit));

        let mut stmt = self
            .conn
            .prepare(&sql)
            .map_err(|e| format!("准备全文搜索查询失败: {}", e))?;

        let rows = stmt
            .query_map(params_from_iter(sql_params.iter()), |row| {
                let p_json: String = row.get(19)?;
                let paragraphs: Vec<String> = serde_json::from_str(&p_json).unwrap_or_default();
                let refs_json: String = row.get(24)?;
                let references: Vec<String> = serde_json::from_str(&refs_json).unwrap_or_default();
                let ts_ms: i64 = row.get(13)?;
                Ok(EmailItem {
                    id: row.get(0)?,
                    account_id: row.get(1)?,
                    remote_uid: row.get::<_, Option<i64>>(2)?.map(|v| v as u32),
                    sender: row.get(3)?,
                    email: row.get(4)?,
                    recipient: row.get(5)?,
                    cc: row.get(6)?,
                    avatar_img: row.get(7)?,
                    initials: row.get(8)?,
                    subject: row.get(9)?,
                    preview: row.get(10)?,
                    time: format_short_time(ts_ms),
                    full_time: format_full_time(ts_ms),
                    timestamp_ms: ts_ms,
                    unread: row.get::<_, i64>(14)? != 0,
                    starred: row.get::<_, i64>(15)? != 0,
                    archived: row.get::<_, i64>(16)? != 0,
                    folder: row.get(17)?,
                    tag: row.get(18)?,
                    attachment: None,
                    attachments: vec![],
                    paragraphs,
                    body_html: row.get(20)?,
                    signoff: row.get(21)?,
                    message_id: row.get(22)?,
                    in_reply_to: row.get(23)?,
                    references,
                })
            })
            .map_err(|e| format!("执行全文搜索失败: {}", e))?;

        let mut candidates: Vec<EmailItem> = rows.flatten().collect();
        if candidates.is_empty() {
            return Ok(vec![]);
        }

        // Hydrate attachments for candidate emails
        let candidate_ids: std::collections::HashSet<String> =
            candidates.iter().map(|m| m.id.clone()).collect();
        let mut att_stmt = self
            .conn
            .prepare(
                "SELECT id, email_id, name, mime_type, size_bytes, size_label, cache_rel_path
                 FROM attachments ORDER BY part_index ASC",
            )
            .map_err(|e| format!("查询搜索结果附件失败: {}", e))?;
        let att_rows = att_stmt
            .query_map([], |row| {
                let email_id: String = row.get(1)?;
                let rel: Option<String> = row.get(6)?;
                let cached = rel
                    .as_deref()
                    .and_then(|r| self.safe_cache_path(r).ok())
                    .map(|p| p.exists())
                    .unwrap_or(false);
                Ok((
                    email_id,
                    EmailAttachment {
                        id: row.get(0)?,
                        name: row.get(2)?,
                        mime_type: row.get(3)?,
                        size_bytes: row.get(4)?,
                        size: row.get(5)?,
                        local_path: rel,
                        cached,
                        content_base64: None,
                    },
                ))
            })
            .map_err(|e| format!("读取搜索结果附件失败: {}", e))?;

        let mut att_map: std::collections::HashMap<String, Vec<EmailAttachment>> =
            std::collections::HashMap::new();
        for (eid, att) in att_rows.flatten() {
            if candidate_ids.contains(&eid) {
                att_map.entry(eid).or_default().push(att);
            }
        }

        let mut verified = Vec::with_capacity(candidates.len().min(limit));
        for mut mail in candidates.drain(..) {
            if let Some(atts) = att_map.remove(&mail.id) {
                mail.attachment = atts.first().cloned();
                mail.attachments = atts;
            }

            let html_plain = mail
                .body_html
                .as_deref()
                .map(strip_html_tags_for_search)
                .unwrap_or_default();
            let searchable = format!(
                "{} {} {} {} {} {} {} {} {} {}",
                mail.sender,
                mail.email,
                mail.recipient.as_deref().unwrap_or(""),
                mail.cc.as_deref().unwrap_or(""),
                mail.subject,
                mail.preview,
                mail.paragraphs.join(" "),
                mail.signoff,
                html_plain,
                mail.attachments
                    .iter()
                    .map(|a| a.name.as_str())
                    .collect::<Vec<_>>()
                    .join(" ")
            )
            .to_lowercase();

            if tokens.iter().all(|t| searchable.contains(t.as_str())) {
                verified.push(mail);
                if verified.len() >= limit {
                    break;
                }
            }
        }

        Ok(verified)
    }

    pub fn get_email_remote_ref(&self, email_id: &str) -> Result<Option<(String, u32, String)>, String> {
        self.conn
            .query_row(
                "SELECT account_id, remote_uid, folder FROM emails WHERE id = ?1",
                params![email_id],
                |row| {
                    let aid: Option<String> = row.get(0)?;
                    let uid: Option<i64> = row.get(1)?;
                    let folder: String = row.get(2)?;
                    Ok(match (aid, uid) {
                        (Some(a), Some(u)) => {
                            let prefix = format!("imap:{}:", a);
                            let mailbox = folder
                                .strip_prefix(&prefix)
                                .map(|s| s.to_string())
                                .unwrap_or_else(|| "INBOX".to_string());
                            Some((a, u as u32, mailbox))
                        }
                        _ => None,
                    })
                },
            )
            .optional()
            .map(|o| o.flatten())
            .map_err(|e| format!("查询邮件远端索引失败: {}", e))
    }

    pub fn move_email_folder(
        &self,
        email_id: &str,
        target_folder_key: &str,
        archived: bool,
    ) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE emails SET folder = ?1, archived = ?2, remote_uid = NULL WHERE id = ?3",
                params![target_folder_key, if archived { 1 } else { 0 }, email_id],
            )
            .map_err(|e| format!("移动邮件到文件夹失败: {}", e))?;
        Ok(())
    }

    pub fn update_email_flags(
        &self,
        email_id: &str,
        unread: Option<bool>,
        starred: Option<bool>,
        archived: Option<bool>,
        tag: Option<String>,
    ) -> Result<(), String> {
        if let Some(v) = unread {
            self.conn
                .execute(
                    "UPDATE emails SET unread = ?1 WHERE id = ?2",
                    params![if v { 1 } else { 0 }, email_id],
                )
                .map_err(|e| format!("更新未读状态失败: {}", e))?;
        }
        if let Some(v) = starred {
            self.conn
                .execute(
                    "UPDATE emails SET starred = ?1 WHERE id = ?2",
                    params![if v { 1 } else { 0 }, email_id],
                )
                .map_err(|e| format!("更新星标状态失败: {}", e))?;
        }
        if let Some(v) = archived {
            self.conn
                .execute(
                    "UPDATE emails SET archived = ?1 WHERE id = ?2",
                    params![if v { 1 } else { 0 }, email_id],
                )
                .map_err(|e| format!("更新归档状态失败: {}", e))?;
        }
        if let Some(t) = tag {
            self.conn
                .execute("UPDATE emails SET tag = ?1 WHERE id = ?2", params![t, email_id])
                .map_err(|e| format!("更新标签失败: {}", e))?;
        }
        Ok(())
    }

    pub fn get_email_folder_and_account(
        &self,
        email_id: &str,
    ) -> Result<Option<(Option<String>, String)>, String> {
        self.conn
            .query_row(
                "SELECT account_id, folder FROM emails WHERE id = ?1",
                params![email_id],
                |row| Ok((row.get(0)?, row.get(1)?)),
            )
            .optional()
            .map_err(|e| format!("查询邮件所在文件夹失败: {}", e))
    }

    pub fn is_trash_folder_key(&self, folder_key: &str) -> bool {
        if folder_key == "trash" {
            return true;
        }
        self.conn
            .query_row(
                "SELECT 1 FROM imap_folders WHERE folder_key = ?1 AND kind = 'trash' LIMIT 1",
                params![folder_key],
                |_| Ok(true),
            )
            .unwrap_or(false)
    }

    pub fn delete_email(&self, email_id: &str) -> Result<(), String> {
        self.conn
            .execute("UPDATE emails SET deleted = 1 WHERE id = ?1", params![email_id])
            .map_err(|e| format!("删除邮件失败: {}", e))?;
        let _ = self.conn.execute(
            "DELETE FROM email_summaries WHERE email_id = ?1",
            params![email_id],
        );
        Ok(())
    }

    pub fn list_trash_emails_for_empty(
        &self,
        account_id: Option<&str>,
    ) -> Result<Vec<(String, Option<(String, u32, String)>)>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, account_id, remote_uid, folder FROM emails
                 WHERE deleted = 0 AND (
                     folder = 'trash' OR folder IN (
                         SELECT folder_key FROM imap_folders WHERE kind = 'trash'
                     )
                 )",
            )
            .map_err(|e| format!("查询已删除邮件列表失败: {}", e))?;

        let rows = stmt
            .query_map([], |row| {
                let id: String = row.get(0)?;
                let aid: Option<String> = row.get(1)?;
                let uid: Option<i64> = row.get(2)?;
                let folder: String = row.get(3)?;
                let remote = match (&aid, uid) {
                    (Some(a), Some(u)) => {
                        let prefix = format!("imap:{}:", a);
                        let mailbox = folder
                            .strip_prefix(&prefix)
                            .map(|s| s.to_string())
                            .unwrap_or_else(|| "INBOX".to_string());
                        Some((a.clone(), u as u32, mailbox))
                    }
                    _ => None,
                };
                Ok((id, aid, remote))
            })
            .map_err(|e| format!("读取已删除邮件行失败: {}", e))?;

        let filtered = rows
            .flatten()
            .filter(|(_, aid, _)| match account_id {
                Some(target) => aid.as_deref() == Some(target),
                None => true,
            })
            .map(|(id, _, remote)| (id, remote))
            .collect();

        Ok(filtered)
    }

    pub fn mark_emails_permanently_deleted(&self, ids: &[String]) -> Result<(), String> {
        for id in ids {
            self.conn
                .execute("UPDATE emails SET deleted = 1 WHERE id = ?1", params![id])
                .map_err(|e| format!("彻底删除邮件失败: {}", e))?;
            let _ = self.conn.execute(
                "DELETE FROM email_summaries WHERE email_id = ?1",
                params![id],
            );
        }
        Ok(())
    }

    pub fn mark_folder_all_read_local(
        &self,
        folder_key: &str,
        account_id: Option<&str>,
    ) -> Result<usize, String> {
        let folder = folder_key.trim();
        if folder.is_empty() || folder == "drafts" {
            return Ok(0);
        }
        let scoped_aid = account_id
            .map(str::trim)
            .filter(|s| !s.is_empty() && *s != "all");

        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("开启批量已读事务失败: {}", e))?;

        let changed = if folder == "inbox" {
            match scoped_aid {
                Some(aid) => tx.execute(
                    "UPDATE emails SET unread = 0
                     WHERE deleted = 0 AND unread = 1 AND archived = 0 AND folder = 'inbox' AND account_id = ?1",
                    params![aid],
                ),
                None => tx.execute(
                    "UPDATE emails SET unread = 0
                     WHERE deleted = 0 AND unread = 1 AND archived = 0 AND folder = 'inbox'",
                    [],
                ),
            }
        } else if folder == "archive" {
            match scoped_aid {
                Some(aid) => tx.execute(
                    "UPDATE emails SET unread = 0
                     WHERE deleted = 0 AND unread = 1 AND account_id = ?1 AND (
                         archived = 1 OR folder = 'archive' OR folder IN (
                             SELECT folder_key FROM imap_folders WHERE kind = 'archive'
                         )
                     )",
                    params![aid],
                ),
                None => tx.execute(
                    "UPDATE emails SET unread = 0
                     WHERE deleted = 0 AND unread = 1 AND (
                         archived = 1 OR folder = 'archive' OR folder IN (
                             SELECT folder_key FROM imap_folders WHERE kind = 'archive'
                         )
                     )",
                    [],
                ),
            }
        } else if matches!(folder, "sent" | "trash" | "junk") {
            match scoped_aid {
                Some(aid) => tx.execute(
                    "UPDATE emails SET unread = 0
                     WHERE deleted = 0 AND unread = 1 AND account_id = ?2 AND (
                         folder = ?1 OR folder IN (
                             SELECT folder_key FROM imap_folders WHERE kind = ?1
                         )
                     )",
                    params![folder, aid],
                ),
                None => tx.execute(
                    "UPDATE emails SET unread = 0
                     WHERE deleted = 0 AND unread = 1 AND (
                         folder = ?1 OR folder IN (
                             SELECT folder_key FROM imap_folders WHERE kind = ?1
                         )
                     )",
                    params![folder],
                ),
            }
        } else {
            match scoped_aid {
                Some(aid) => tx.execute(
                    "UPDATE emails SET unread = 0
                     WHERE deleted = 0 AND unread = 1 AND folder = ?1 AND account_id = ?2",
                    params![folder, aid],
                ),
                None => tx.execute(
                    "UPDATE emails SET unread = 0
                     WHERE deleted = 0 AND unread = 1 AND folder = ?1",
                    params![folder],
                ),
            }
        }
        .map_err(|e| format!("批量标记文件夹已读失败: {}", e))?;

        tx.commit()
            .map_err(|e| format!("提交批量已读事务失败: {}", e))?;
        Ok(changed)
    }

    pub fn collect_email_remote_refs(
        &self,
        email_ids: &[String],
    ) -> Result<Vec<(String, String, Option<(String, u32, String)>)>, String> {
        if email_ids.is_empty() {
            return Ok(Vec::new());
        }

        let mut system_raw_by_acc_kind: std::collections::HashMap<(String, String), String> =
            std::collections::HashMap::new();
        {
            let mut fstmt = self
                .conn
                .prepare("SELECT account_id, kind, raw_name FROM imap_folders WHERE kind != 'custom'")
                .map_err(|e| format!("查询文件夹映射失败: {}", e))?;
            let frows = fstmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                })
                .map_err(|e| format!("读取文件夹映射失败: {}", e))?;
            for (aid, kind, raw_name) in frows.flatten() {
                system_raw_by_acc_kind.entry((aid, kind)).or_insert(raw_name);
            }
        }

        let mut seen = std::collections::HashSet::new();
        let mut results = Vec::new();
        let mut stmt = self
            .conn
            .prepare("SELECT account_id, remote_uid, folder FROM emails WHERE deleted = 0 AND id = ?1")
            .map_err(|e| format!("准备批量查询邮件远端索引失败: {}", e))?;

        for raw_id in email_ids {
            let id = raw_id.trim();
            if id.is_empty() || !seen.insert(id.to_string()) {
                continue;
            }
            let row_opt = stmt
                .query_row(params![id], |row| {
                    Ok((
                        row.get::<_, Option<String>>(0)?,
                        row.get::<_, Option<i64>>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                })
                .optional()
                .map_err(|e| format!("查询邮件远端索引失败: {}", e))?;

            if let Some((aid_opt, uid_opt, folder)) = row_opt {
                let remote = match (aid_opt, uid_opt) {
                    (Some(aid), Some(uid)) if uid > 0 => {
                        let prefix = format!("imap:{}:", aid);
                        let mailbox = if let Some(raw) = folder.strip_prefix(&prefix) {
                            raw.to_string()
                        } else if matches!(folder.as_str(), "sent" | "archive" | "trash" | "junk") {
                            system_raw_by_acc_kind
                                .get(&(aid.clone(), folder.clone()))
                                .cloned()
                                .unwrap_or_else(|| "INBOX".to_string())
                        } else {
                            "INBOX".to_string()
                        };
                        Some((aid, uid as u32, mailbox))
                    }
                    _ => None,
                };
                results.push((id.to_string(), folder, remote));
            }
        }

        Ok(results)
    }

    pub fn batch_update_emails_local(
        &self,
        email_ids: &[String],
        action: &str,
        value: Option<&str>,
    ) -> Result<usize, String> {
        let clean_action = action.trim();
        if !matches!(
            clean_action,
            "mark_read" | "mark_unread" | "archive" | "delete" | "move_folder" | "set_tag"
        ) {
            return Err(format!("不支持的批量操作类型: {}", clean_action));
        }

        let mut unique_ids = Vec::new();
        let mut seen = std::collections::HashSet::new();
        for raw_id in email_ids {
            let trimmed = raw_id.trim();
            if !trimmed.is_empty() && seen.insert(trimmed.to_string()) {
                unique_ids.push(trimmed.to_string());
            }
        }
        if unique_ids.is_empty() {
            return Ok(0);
        }

        let mut trash_keys: std::collections::HashSet<String> = std::collections::HashSet::new();
        let mut folder_by_acc_kind: std::collections::HashMap<(String, String), String> =
            std::collections::HashMap::new();
        if matches!(clean_action, "delete" | "move_folder") {
            let mut fstmt = self
                .conn
                .prepare("SELECT account_id, kind, folder_key FROM imap_folders WHERE kind != 'custom'")
                .map_err(|e| format!("查询系统文件夹映射失败: {}", e))?;
            let frows = fstmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, String>(2)?,
                    ))
                })
                .map_err(|e| format!("读取系统文件夹映射失败: {}", e))?;
            for (aid, kind, fkey) in frows.flatten() {
                if kind == "trash" {
                    trash_keys.insert(fkey.clone());
                }
                folder_by_acc_kind.entry((aid, kind)).or_insert(fkey);
            }
        }

        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("开启批量邮件更新事务失败: {}", e))?;

        let mut affected = 0usize;

        match clean_action {
            "mark_read" => {
                for id in &unique_ids {
                    affected += tx
                        .execute(
                            "UPDATE emails SET unread = 0 WHERE deleted = 0 AND id = ?1",
                            params![id],
                        )
                        .map_err(|e| format!("批量标为已读失败: {}", e))?;
                }
            }
            "mark_unread" => {
                for id in &unique_ids {
                    affected += tx
                        .execute(
                            "UPDATE emails SET unread = 1 WHERE deleted = 0 AND id = ?1",
                            params![id],
                        )
                        .map_err(|e| format!("批量标为未读失败: {}", e))?;
                }
            }
            "archive" => {
                for id in &unique_ids {
                    affected += tx
                        .execute(
                            "UPDATE emails SET archived = 1, folder = 'archive' WHERE deleted = 0 AND id = ?1",
                            params![id],
                        )
                        .map_err(|e| format!("批量归档失败: {}", e))?;
                }
            }
            "set_tag" => {
                let tag_val = value.unwrap_or("").trim();
                for id in &unique_ids {
                    affected += tx
                        .execute(
                            "UPDATE emails SET tag = ?1 WHERE deleted = 0 AND id = ?2",
                            params![tag_val, id],
                        )
                        .map_err(|e| format!("批量更新标签失败: {}", e))?;
                }
            }
            "move_folder" => {
                let target = value
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "批量移动缺少目标文件夹".to_string())?;
                for id in &unique_ids {
                    let row_opt: Option<(Option<String>, String)> = tx
                        .query_row(
                            "SELECT account_id, folder FROM emails WHERE deleted = 0 AND id = ?1",
                            params![id],
                            |row| Ok((row.get(0)?, row.get(1)?)),
                        )
                        .optional()
                        .map_err(|e| format!("查询待移动邮件失败: {}", e))?;
                    let Some((aid_opt, current_folder)) = row_opt else {
                        continue;
                    };
                    let (stored_key, archived_flag) = if target == "inbox" {
                        ("inbox".to_string(), 0)
                    } else if matches!(target, "trash" | "junk" | "archive" | "sent") {
                        let resolved = aid_opt
                            .as_ref()
                            .and_then(|aid| folder_by_acc_kind.get(&(aid.clone(), target.to_string())))
                            .cloned()
                            .unwrap_or_else(|| target.to_string());
                        (resolved, if target == "archive" { 1 } else { 0 })
                    } else {
                        (target.to_string(), 0)
                    };

                    let updated = if stored_key != current_folder {
                        tx.execute(
                            "UPDATE emails SET folder = ?1, archived = ?2, remote_uid = NULL
                             WHERE deleted = 0 AND id = ?3",
                            params![stored_key, archived_flag, id],
                        )
                    } else {
                        tx.execute(
                            "UPDATE emails SET archived = ?1 WHERE deleted = 0 AND id = ?2",
                            params![archived_flag, id],
                        )
                    }
                    .map_err(|e| format!("批量移动邮件失败: {}", e))?;
                    affected += updated;
                }
            }
            "delete" => {
                for id in &unique_ids {
                    let row_opt: Option<(Option<String>, String)> = tx
                        .query_row(
                            "SELECT account_id, folder FROM emails WHERE deleted = 0 AND id = ?1",
                            params![id],
                            |row| Ok((row.get(0)?, row.get(1)?)),
                        )
                        .optional()
                        .map_err(|e| format!("查询待删除邮件失败: {}", e))?;
                    let Some((aid_opt, current_folder)) = row_opt else {
                        continue;
                    };
                    let already_in_trash =
                        current_folder == "trash" || trash_keys.contains(&current_folder);
                    if already_in_trash {
                        affected += tx
                            .execute("UPDATE emails SET deleted = 1 WHERE id = ?1", params![id])
                            .map_err(|e| format!("批量彻底删除邮件失败: {}", e))?;
                        let _ = tx.execute(
                            "DELETE FROM email_summaries WHERE email_id = ?1",
                            params![id],
                        );
                        let _ = tx.execute(
                            "DELETE FROM email_translations WHERE email_id = ?1",
                            params![id],
                        );
                        let _ = tx.execute(
                            "DELETE FROM attachments WHERE email_id = ?1",
                            params![id],
                        );
                    } else {
                        let target_trash = aid_opt
                            .as_ref()
                            .and_then(|aid| folder_by_acc_kind.get(&(aid.clone(), "trash".to_string())))
                            .cloned()
                            .unwrap_or_else(|| "trash".to_string());
                        affected += tx
                            .execute(
                                "UPDATE emails SET folder = ?1, archived = 0, remote_uid = NULL
                                 WHERE deleted = 0 AND id = ?2",
                                params![target_trash, id],
                            )
                            .map_err(|e| format!("批量移入回收站失败: {}", e))?;
                    }
                }
            }
            _ => {}
        }

        tx.commit()
            .map_err(|e| format!("提交批量邮件更新事务失败: {}", e))?;
        Ok(affected)
    }

    pub fn get_attachment_record(&self, attachment_id: &str) -> Result<Option<AttachmentCacheRecord>, String> {
        self.conn
            .query_row(
                "SELECT id, email_id, name, mime_type, size_bytes, cache_rel_path, part_index
                 FROM attachments WHERE id = ?1",
                params![attachment_id],
                |row| {
                    Ok(AttachmentCacheRecord {
                        id: row.get(0)?,
                        email_id: row.get(1)?,
                        name: row.get(2)?,
                        mime_type: row.get(3)?,
                        size_bytes: row.get(4)?,
                        cache_rel_path: row.get(5)?,
                        part_index: row.get::<_, i64>(6)? as usize,
                    })
                },
            )
            .optional()
            .map_err(|e| format!("查询附件记录失败: {}", e))
    }

    pub fn update_attachment_cache_path(&self, attachment_id: &str, rel_path: &str) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE attachments SET cache_rel_path = ?1 WHERE id = ?2",
                params![rel_path, attachment_id],
            )
            .map_err(|e| format!("更新附件缓存路径失败: {}", e))?;
        Ok(())
    }

    pub fn list_filters(&self) -> Result<Vec<FilterRuleItem>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, name, condition_text, action_text, hits, enabled, logic, conditions_json, has_attachment, action_tag, action_folder, action_folder_name, action_archive, action_mark_read, action_star, notify_enabled, notify_color, notify_style
                 FROM filter_rules ORDER BY rowid DESC",
            )
            .map_err(|e| format!("读取过滤规则失败: {}", e))?;
        let rows = stmt
            .query_map([], |row| {
                let c_json: Option<String> = row.get(7)?;
                let conditions = c_json
                    .as_deref()
                    .and_then(|s| serde_json::from_str::<Vec<FilterCondition>>(s).ok());
                Ok(FilterRuleItem {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    condition: row.get(2)?,
                    action: row.get(3)?,
                    hits: row.get(4)?,
                    enabled: row.get::<_, i64>(5)? != 0,
                    logic: row.get(6)?,
                    conditions,
                    has_attachment: row.get::<_, Option<i64>>(8)?.map(|v| v != 0),
                    action_tag: row.get(9)?,
                    action_folder: row.get(10)?,
                    action_folder_name: row.get(11)?,
                    action_archive: row.get::<_, Option<i64>>(12)?.map(|v| v != 0),
                    action_mark_read: row.get::<_, Option<i64>>(13)?.map(|v| v != 0),
                    action_star: row.get::<_, Option<i64>>(14)?.map(|v| v != 0),
                    notify_enabled: row.get::<_, Option<i64>>(15)?.map(|v| v != 0),
                    notify_color: row.get(16)?,
                    notify_style: row.get(17)?,
                })
            })
            .map_err(|e| format!("解析过滤规则失败: {}", e))?;
        Ok(rows.flatten().collect())
    }

    pub fn get_filter_rule(&self, id: &str) -> Result<Option<FilterRuleItem>, String> {
        self.conn
            .query_row(
                "SELECT id, name, condition_text, action_text, hits, enabled, logic, conditions_json, has_attachment, action_tag, action_folder, action_folder_name, action_archive, action_mark_read, action_star, notify_enabled, notify_color, notify_style
                 FROM filter_rules WHERE id = ?1",
                params![id],
                |row| {
                    let c_json: Option<String> = row.get(7)?;
                    let conditions = c_json
                        .as_deref()
                        .and_then(|s| serde_json::from_str::<Vec<FilterCondition>>(s).ok());
                    Ok(FilterRuleItem {
                        id: row.get(0)?,
                        name: row.get(1)?,
                        condition: row.get(2)?,
                        action: row.get(3)?,
                        hits: row.get(4)?,
                        enabled: row.get::<_, i64>(5)? != 0,
                        logic: row.get(6)?,
                        conditions,
                        has_attachment: row.get::<_, Option<i64>>(8)?.map(|v| v != 0),
                        action_tag: row.get(9)?,
                        action_folder: row.get(10)?,
                        action_folder_name: row.get(11)?,
                        action_archive: row.get::<_, Option<i64>>(12)?.map(|v| v != 0),
                        action_mark_read: row.get::<_, Option<i64>>(13)?.map(|v| v != 0),
                        action_star: row.get::<_, Option<i64>>(14)?.map(|v| v != 0),
                        notify_enabled: row.get::<_, Option<i64>>(15)?.map(|v| v != 0),
                        notify_color: row.get(16)?,
                        notify_style: row.get(17)?,
                    })
                },
            )
            .optional()
            .map_err(|e| format!("读取过滤规则失败: {}", e))
    }

    pub fn save_filter_rule(&self, rule: &FilterRuleItem, apply_existing: bool) -> Result<i64, String> {
        let cond_json = rule
            .conditions
            .as_ref()
            .and_then(|c| serde_json::to_string(c).ok());
        self.conn
            .execute(
                "INSERT OR REPLACE INTO filter_rules
                 (id, name, condition_text, action_text, hits, enabled, logic, conditions_json, has_attachment, action_tag, action_folder, action_folder_name, action_archive, action_mark_read, action_star, notify_enabled, notify_color, notify_style)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
                params![
                    rule.id,
                    rule.name,
                    rule.condition,
                    rule.action,
                    rule.hits,
                    if rule.enabled { 1 } else { 0 },
                    rule.logic,
                    cond_json,
                    rule.has_attachment.map(|b| if b { 1 } else { 0 }),
                    rule.action_tag,
                    rule.action_folder,
                    rule.action_folder_name,
                    rule.action_archive.map(|b| if b { 1 } else { 0 }),
                    rule.action_mark_read.map(|b| if b { 1 } else { 0 }),
                    rule.action_star.map(|b| if b { 1 } else { 0 }),
                    rule.notify_enabled.map(|b| if b { 1 } else { 0 }),
                    rule.notify_color,
                    rule.notify_style,
                ],
            )
            .map_err(|e| format!("保存过滤规则失败: {}", e))?;

        if apply_existing {
            return self.apply_rule_to_existing_emails(rule);
        }
        Ok(0)
    }

    pub fn toggle_filter_rule(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE filter_rules SET enabled = CASE WHEN enabled = 1 THEN 0 ELSE 1 END WHERE id = ?1",
                params![id],
            )
            .map_err(|e| format!("切换过滤规则失败: {}", e))?;
        Ok(())
    }

    pub fn delete_filter_rule(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM filter_rules WHERE id = ?1", params![id])
            .map_err(|e| format!("删除过滤规则失败: {}", e))?;
        Ok(())
    }

    pub fn list_matching_remote_refs_for_rule(
        &self,
        rule: &FilterRuleItem,
        target_folder_key: &str,
    ) -> Result<Vec<(String, u32, String)>, String> {
        let emails = self.list_emails()?;
        let mut refs = Vec::new();
        for mail in emails {
            if mail.folder == target_folder_key {
                continue;
            }
            if email_matches_rule(&mail, rule) {
                if let Ok(Some(r)) = self.get_email_remote_ref(&mail.id) {
                    refs.push(r);
                }
            }
        }
        Ok(refs)
    }

    pub fn apply_rule_to_existing_emails(&self, rule: &FilterRuleItem) -> Result<i64, String> {
        let emails = self.list_emails()?;
        let mut matched: i64 = 0;
        for mail in emails {
            if email_matches_rule(&mail, rule) {
                matched += 1;
                if let Some(ref tag) = rule.action_tag {
                    if !tag.is_empty() {
                        let _ = self.update_email_flags(&mail.id, None, None, None, Some(tag.clone()));
                    }
                }
                if let Some(ref target_folder) = rule.action_folder {
                    let tf = target_folder.trim();
                    if !tf.is_empty() && mail.folder != tf {
                        let _ = self.move_email_folder(&mail.id, tf, tf == "archive");
                    }
                }
                if rule.action_archive.unwrap_or(false) {
                    let _ = self.update_email_flags(&mail.id, None, None, Some(true), None);
                }
                if rule.action_mark_read.unwrap_or(false) {
                    let _ = self.update_email_flags(&mail.id, Some(false), None, None, None);
                }
                if rule.action_star.unwrap_or(false) {
                    let _ = self.update_email_flags(&mail.id, None, Some(true), None, None);
                }
            }
        }
        let _ = self.conn.execute(
            "UPDATE filter_rules SET hits = ?1 WHERE id = ?2",
            params![matched, rule.id],
        );
        Ok(matched)
    }

    /// Evaluates blocklist & active filter rules against an incoming email.
    /// Returns matched rule notification theme & whether the email was blocked.
    pub fn evaluate_incoming_email(&self, mail: &mut EmailItem) -> IncomingFilterOutcome {
        let mut outcome = IncomingFilterOutcome::default();

        if let Ok(settings) = self.get_system_settings() {
            let sender_lower = mail.email.to_lowercase();
            for blocked in &settings.blocklist {
                let b = blocked.trim().to_lowercase();
                if b.is_empty() {
                    continue;
                }
                if b.starts_with('@') && sender_lower.ends_with(&b) {
                    outcome.blocked = true;
                    return outcome;
                }
                if sender_lower == b || sender_lower.contains(&b) {
                    outcome.blocked = true;
                    return outcome;
                }
            }
        }

        if let Ok(rules) = self.list_filters() {
            let mut best_notify_rank: Option<(bool, u8)> = None;
            for rule in rules.into_iter().filter(|r| r.enabled) {
                if email_matches_rule(mail, &rule) {
                    if let Some(ref tag) = rule.action_tag {
                        if !tag.is_empty() {
                            mail.tag = tag.clone();
                        }
                    }
                    if let Some(ref target_folder) = rule.action_folder {
                        let tf = target_folder.trim();
                        if !tf.is_empty() {
                            mail.folder = tf.to_string();
                            mail.archived = tf == "archive";
                        }
                    }
                    if rule.action_archive.unwrap_or(false) {
                        mail.archived = true;
                    }
                    if rule.action_mark_read.unwrap_or(false) {
                        mail.unread = false;
                    }
                    if rule.action_star.unwrap_or(false) {
                        mail.starred = true;
                    }

                    if rule.notify_enabled == Some(false) {
                        outcome.notify_muted = true;
                    }

                    let rule_color = rule
                        .notify_color
                        .as_deref()
                        .map(|s| s.trim())
                        .filter(|s| !s.is_empty())
                        .map(|s| s.to_string());
                    let rule_style = rule
                        .notify_style
                        .as_deref()
                        .map(|s| s.trim())
                        .filter(|s| !s.is_empty())
                        .map(|s| s.to_string());
                    let rule_has_custom = rule_color.is_some() || rule_style.is_some();
                    let style_urgency = if rule_has_custom {
                        match rule_style.as_deref() {
                            Some("urgent") => 4,
                            Some("wax-seal") => 3,
                            Some("letterpress") => 2,
                            Some("minimal") => 1,
                            _ => 0,
                        }
                    } else {
                        0
                    };
                    let candidate_rank = (rule_has_custom, style_urgency);

                    let should_replace = match best_notify_rank {
                        None => true,
                        Some(current_rank) => candidate_rank > current_rank,
                    };
                    if should_replace {
                        outcome.matched_rule_id = Some(rule.id.clone());
                        outcome.matched_rule_name = Some(rule.name.clone());
                        outcome.notify_color = rule_color;
                        outcome.notify_style = rule_style;
                        best_notify_rank = Some(candidate_rank);
                    }

                    let _ = self.conn.execute(
                        "UPDATE filter_rules SET hits = hits + 1 WHERE id = ?1",
                        params![rule.id],
                    );
                }
            }
        }
        outcome
    }

    pub fn list_smart_folders(&self, emails: &[EmailItem]) -> Result<Vec<SmartFolderItem>, String> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, name, icon, enabled, conditions_json, action_text, tag FROM smart_folders ORDER BY rowid ASC")
            .map_err(|e| format!("读取智能文件夹失败: {}", e))?;
        let rows = stmt
            .query_map([], |row| {
                let c_json: String = row.get(4)?;
                let conditions: Vec<String> = serde_json::from_str(&c_json).unwrap_or_default();
                let tag: String = row.get(6)?;
                let matching: Vec<&EmailItem> = emails.iter().filter(|e| e.tag == tag).collect();
                let total = matching.len() as i64;
                let unread = matching.iter().filter(|e| e.unread).count() as i64;
                Ok(SmartFolderItem {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    icon: row.get(2)?,
                    total,
                    unread,
                    enabled: row.get::<_, i64>(3)? != 0,
                    conditions,
                    action_text: row.get(5)?,
                    tag,
                })
            })
            .map_err(|e| format!("解析智能文件夹失败: {}", e))?;
        Ok(rows.flatten().collect())
    }

    pub fn save_smart_folder(&self, folder: &SmartFolderItem) -> Result<(), String> {
        let c_json = serde_json::to_string(&folder.conditions).unwrap_or_else(|_| "[]".into());
        self.conn
            .execute(
                "INSERT OR REPLACE INTO smart_folders (id, name, icon, enabled, conditions_json, action_text, tag)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                params![
                    folder.id,
                    folder.name,
                    folder.icon,
                    if folder.enabled { 1 } else { 0 },
                    c_json,
                    folder.action_text,
                    folder.tag
                ],
            )
            .map_err(|e| format!("保存智能文件夹失败: {}", e))?;
        Ok(())
    }

    pub fn toggle_smart_folder(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE smart_folders SET enabled = CASE WHEN enabled = 1 THEN 0 ELSE 1 END WHERE id = ?1",
                params![id],
            )
            .map_err(|e| format!("切换智能文件夹失败: {}", e))?;
        Ok(())
    }

    pub fn delete_smart_folder(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM smart_folders WHERE id = ?1", params![id])
            .map_err(|e| format!("删除智能文件夹失败: {}", e))?;
        Ok(())
    }

    pub fn list_labels(&self, emails: &[EmailItem]) -> Result<Vec<LabelItem>, String> {
        let mut stmt = self
            .conn
            .prepare("SELECT id, name, dot_class FROM labels ORDER BY rowid ASC")
            .map_err(|e| format!("读取标签失败: {}", e))?;
        let rows = stmt
            .query_map([], |row| {
                let name: String = row.get(1)?;
                let count = emails.iter().filter(|e| e.tag == name).count() as i64;
                Ok(LabelItem {
                    id: row.get(0)?,
                    name,
                    count,
                    dot_class: row.get(2)?,
                })
            })
            .map_err(|e| format!("解析标签失败: {}", e))?;
        Ok(rows.flatten().collect())
    }

    pub fn save_label(&self, id: &str, name: &str, dot_class: &str) -> Result<(), String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("开启标签保存事务失败: {}", e))?;

        let old_name: Option<String> = tx
            .query_row(
                "SELECT name FROM labels WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("查询原标签失败: {}", e))?;

        tx.execute(
            "INSERT INTO labels (id, name, dot_class) VALUES (?1, ?2, ?3)
             ON CONFLICT(id) DO UPDATE SET name = excluded.name, dot_class = excluded.dot_class",
            params![id, name, dot_class],
        )
        .map_err(|e| format!("保存标签失败: {}", e))?;

        if let Some(prev_name) = old_name {
            if prev_name != name {
                tx.execute(
                    "UPDATE emails SET tag = ?1 WHERE tag = ?2",
                    params![name, prev_name],
                )
                .map_err(|e| format!("级联更新邮件标签失败: {}", e))?;
                tx.execute(
                    "UPDATE filter_rules SET action_tag = ?1 WHERE action_tag = ?2",
                    params![name, prev_name],
                )
                .map_err(|e| format!("级联更新过滤规则标签失败: {}", e))?;
            }
        }

        tx.commit()
            .map_err(|e| format!("提交标签保存事务失败: {}", e))?;
        Ok(())
    }

    pub fn delete_label(&self, id: &str) -> Result<(), String> {
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("开启标签删除事务失败: {}", e))?;

        let old_name: Option<String> = tx
            .query_row(
                "SELECT name FROM labels WHERE id = ?1",
                params![id],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("查询待删除标签失败: {}", e))?;

        tx.execute("DELETE FROM labels WHERE id = ?1", params![id])
            .map_err(|e| format!("删除标签失败: {}", e))?;

        if let Some(prev_name) = old_name {
            tx.execute(
                "UPDATE emails SET tag = '' WHERE tag = ?1",
                params![prev_name],
            )
            .map_err(|e| format!("清理邮件残留标签失败: {}", e))?;
        }

        tx.commit()
            .map_err(|e| format!("提交标签删除事务失败: {}", e))?;
        Ok(())
    }

    pub fn list_llm_profiles(&self) -> Result<Vec<LlmProfile>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, name, base_url, api_key_enc, model, temperature, active, enable_translate, enable_polish, COALESCE(api_format, '')
                 FROM llm_profiles ORDER BY active DESC, rowid DESC",
            )
            .map_err(|e| format!("读取 AI 配置失败: {}", e))?;
        let rows = stmt
            .query_map([], |row| {
                let enc: String = row.get(3)?;
                let raw_fmt: String = row.get(9)?;
                let api_format = if raw_fmt.trim().is_empty() {
                    None
                } else {
                    Some(raw_fmt)
                };
                Ok(LlmProfile {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    base_url: row.get(2)?,
                    // Never send raw API keys back to frontend state
                    api_key: String::new(),
                    has_api_key: !enc.is_empty(),
                    model: row.get(4)?,
                    temperature: row.get::<_, f64>(5)? as f32,
                    active: row.get::<_, i64>(6)? != 0,
                    api_format,
                    enable_translate: Some(row.get::<_, i64>(7)? != 0),
                    enable_polish: Some(row.get::<_, i64>(8)? != 0),
                })
            })
            .map_err(|e| format!("解析 AI 配置失败: {}", e))?;
        Ok(rows.flatten().collect())
    }

    pub fn get_llm_profile_secret(&self, profile_id: Option<&str>) -> Result<Option<(LlmProfile, String)>, String> {
        let sql = if profile_id.is_some() {
            "SELECT id, name, base_url, api_key_enc, model, temperature, active, enable_translate, enable_polish, COALESCE(api_format, '')
             FROM llm_profiles WHERE id = ?1 LIMIT 1"
        } else {
            "SELECT id, name, base_url, api_key_enc, model, temperature, active, enable_translate, enable_polish, COALESCE(api_format, '')
             FROM llm_profiles ORDER BY active DESC, rowid DESC LIMIT 1"
        };
        let mut stmt = self.conn.prepare(sql).map_err(|e| format!("查询 AI 密钥失败: {}", e))?;
        let row_opt = if let Some(pid) = profile_id {
            stmt.query_row(params![pid], extract_llm_row).optional()
        } else {
            stmt.query_row([], extract_llm_row).optional()
        }
        .map_err(|e| format!("读取 AI 密钥失败: {}", e))?;

        Ok(row_opt.map(|(p, enc)| {
            let key = self.cipher.decrypt(&enc).unwrap_or_default();
            (p, key)
        }))
    }

    pub fn save_llm_profile(&self, profile: &LlmProfile) -> Result<(), String> {
        self.conn
            .execute_batch("BEGIN IMMEDIATE;")
            .map_err(|e| format!("开启保存 AI 模型事务失败: {}", e))?;

        match self.save_llm_profile_tx(profile) {
            Ok(()) => {
                self.conn
                    .execute_batch("COMMIT;")
                    .map_err(|e| format!("提交 AI 模型配置事务失败: {}", e))?;
                Ok(())
            }
            Err(err) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(err)
            }
        }
    }

    fn save_llm_profile_tx(&self, profile: &LlmProfile) -> Result<(), String> {
        if profile.active {
            self.conn
                .execute("UPDATE llm_profiles SET active = 0", [])
                .map_err(|e| format!("重置激活模型失败: {}", e))?;
        }
        let enc_key = if !profile.api_key.trim().is_empty() {
            self.cipher.encrypt(profile.api_key.trim())?
        } else {
            self.conn
                .query_row(
                    "SELECT api_key_enc FROM llm_profiles WHERE id = ?1",
                    params![profile.id],
                    |r| r.get::<_, String>(0),
                )
                .optional()
                .map_err(|e| format!("读取原 AI 密钥失败: {}", e))?
                .unwrap_or_default()
        };
        let api_format = profile
            .api_format
            .as_deref()
            .unwrap_or("")
            .trim()
            .to_lowercase();

        self.conn
            .execute(
                "INSERT INTO llm_profiles
                 (id, name, base_url, api_key_enc, model, temperature, active, enable_translate, enable_polish, api_format)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                 ON CONFLICT(id) DO UPDATE SET
                   name = excluded.name,
                   base_url = excluded.base_url,
                   api_key_enc = excluded.api_key_enc,
                   model = excluded.model,
                   temperature = excluded.temperature,
                   active = excluded.active,
                   enable_translate = excluded.enable_translate,
                   enable_polish = excluded.enable_polish,
                   api_format = excluded.api_format",
                params![
                    profile.id,
                    profile.name,
                    profile.base_url,
                    enc_key,
                    profile.model,
                    profile.temperature as f64,
                    if profile.active { 1 } else { 0 },
                    if profile.enable_translate.unwrap_or(true) { 1 } else { 0 },
                    if profile.enable_polish.unwrap_or(true) { 1 } else { 0 },
                    api_format,
                ],
            )
            .map_err(|e| format!("保存 AI 模型配置失败: {}", e))?;

        let has_active: bool = self
            .conn
            .query_row("SELECT 1 FROM llm_profiles WHERE active = 1 LIMIT 1", [], |_| Ok(()))
            .optional()
            .map_err(|e| format!("校验激活 AI 模型失败: {}", e))?
            .is_some();

        if !has_active {
            self.conn
                .execute(
                    "UPDATE llm_profiles SET active = 1 WHERE id = ?1",
                    params![profile.id],
                )
                .map_err(|e| format!("兜底激活 AI 模型失败: {}", e))?;
        }
        Ok(())
    }

    pub fn activate_llm_profile(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute("UPDATE llm_profiles SET active = 0", [])
            .map_err(|e| format!("重置激活模型失败: {}", e))?;
        self.conn
            .execute("UPDATE llm_profiles SET active = 1 WHERE id = ?1", params![id])
            .map_err(|e| format!("激活模型失败: {}", e))?;
        Ok(())
    }

    pub fn delete_llm_profile(&self, id: &str) -> Result<Option<String>, String> {
        self.conn
            .execute_batch("BEGIN IMMEDIATE;")
            .map_err(|e| format!("开启删除 AI 模型事务失败: {}", e))?;

        match self.delete_llm_profile_tx(id) {
            Ok(next_active) => {
                self.conn
                    .execute_batch("COMMIT;")
                    .map_err(|e| format!("提交删除 AI 模型事务失败: {}", e))?;
                Ok(next_active)
            }
            Err(err) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(err)
            }
        }
    }

    fn delete_llm_profile_tx(&self, id: &str) -> Result<Option<String>, String> {
        self.conn
            .execute("DELETE FROM llm_profiles WHERE id = ?1", params![id])
            .map_err(|e| format!("删除 AI 模型配置失败: {}", e))?;

        let current_active: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM llm_profiles WHERE active = 1 ORDER BY rowid DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("查询剩余激活模型失败: {}", e))?;

        if let Some(active_id) = current_active {
            return Ok(Some(active_id));
        }

        let fallback_id: Option<String> = self
            .conn
            .query_row(
                "SELECT id FROM llm_profiles ORDER BY rowid DESC LIMIT 1",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| format!("查找递补激活模型失败: {}", e))?;

        if let Some(ref next_id) = fallback_id {
            self.conn
                .execute(
                    "UPDATE llm_profiles SET active = 1 WHERE id = ?1",
                    params![next_id],
                )
                .map_err(|e| format!("递补激活 AI 模型失败: {}", e))?;
        }

        Ok(fallback_id)
    }

    pub fn save_draft(&self, draft: &DraftItem) -> Result<(), String> {
        let r_json = serde_json::to_string(&draft.recipients).unwrap_or_else(|_| "[]".into());
        let a_json = serde_json::to_string(&draft.attachments).unwrap_or_else(|_| "[]".into());
        let i_json = serde_json::to_string(&draft.inline_images).unwrap_or_else(|_| "[]".into());
        let refs_json = serde_json::to_string(&draft.references).unwrap_or_else(|_| "[]".into());
        self.conn
            .execute(
                "INSERT OR REPLACE INTO drafts
                 (id, recipients_json, cc, subject, body, body_html, attachments_json, inline_images_json, in_reply_to, references_json, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)",
                params![
                    draft.id,
                    r_json,
                    draft.cc,
                    draft.subject,
                    draft.body,
                    draft.body_html,
                    a_json,
                    i_json,
                    draft.in_reply_to,
                    refs_json,
                    draft.updated_at
                ],
            )
            .map_err(|e| format!("保存草稿失败: {}", e))?;
        Ok(())
    }

    pub fn delete_draft(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM drafts WHERE id = ?1", params![id])
            .map_err(|e| format!("删除草稿失败: {}", e))?;
        Ok(())
    }

    pub fn list_drafts(&self) -> Result<Vec<DraftItem>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, recipients_json, cc, subject, body, body_html, attachments_json, COALESCE(inline_images_json, '[]'), in_reply_to, COALESCE(references_json, '[]'), updated_at
                 FROM drafts ORDER BY rowid DESC",
            )
            .map_err(|e| format!("读取草稿箱失败: {}", e))?;
        let rows = stmt
            .query_map([], |row| {
                let r_json: String = row.get(1)?;
                let a_json: String = row.get(6)?;
                let i_json: String = row.get(7)?;
                let refs_json: String = row.get(9)?;
                Ok(DraftItem {
                    id: row.get(0)?,
                    recipients: serde_json::from_str(&r_json).unwrap_or_default(),
                    cc: row.get(2)?,
                    subject: row.get(3)?,
                    body: row.get(4)?,
                    body_html: row.get(5)?,
                    attachments: serde_json::from_str(&a_json).unwrap_or_default(),
                    inline_images: serde_json::from_str(&i_json).unwrap_or_default(),
                    in_reply_to: row.get(8)?,
                    references: serde_json::from_str(&refs_json).unwrap_or_default(),
                    updated_at: row.get(10)?,
                })
            })
            .map_err(|e| format!("解析草稿箱失败: {}", e))?;
        Ok(rows.flatten().collect())
    }

    pub fn add_scheduled_email(&self, item: &ScheduledEmailItem) -> Result<(), String> {
        let r_json = serde_json::to_string(&item.recipients).unwrap_or_else(|_| "[]".into());
        let a_json = serde_json::to_string(&item.attachments).unwrap_or_else(|_| "[]".into());
        let i_json = serde_json::to_string(&item.inline_images).unwrap_or_else(|_| "[]".into());
        let refs_json = serde_json::to_string(&item.references).unwrap_or_else(|_| "[]".into());
        self.conn
            .execute(
                "INSERT OR REPLACE INTO scheduled_emails
                 (id, account_id, recipients_json, cc, subject, body, body_html, attachments_json, inline_images_json, in_reply_to, references_json, scheduled_at_ms, scheduled_label, status)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)",
                params![
                    item.id,
                    item.account_id,
                    r_json,
                    item.cc,
                    item.subject,
                    item.body,
                    item.body_html,
                    a_json,
                    i_json,
                    item.in_reply_to,
                    refs_json,
                    item.scheduled_at_ms,
                    item.scheduled_label,
                    item.status
                ],
            )
            .map_err(|e| format!("写入定时发送队列失败: {}", e))?;
        Ok(())
    }

    pub fn list_scheduled_emails(&self) -> Result<Vec<ScheduledEmailItem>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT id, account_id, recipients_json, cc, subject, body, body_html, attachments_json, COALESCE(inline_images_json, '[]'), in_reply_to, COALESCE(references_json, '[]'), scheduled_at_ms, scheduled_label, status
                 FROM scheduled_emails WHERE status = 'pending' ORDER BY scheduled_at_ms ASC",
            )
            .map_err(|e| format!("查询定时发送队列失败: {}", e))?;
        let rows = stmt
            .query_map([], |row| {
                let r_json: String = row.get(2)?;
                let a_json: String = row.get(7)?;
                let i_json: String = row.get(8)?;
                let refs_json: String = row.get(10)?;
                Ok(ScheduledEmailItem {
                    id: row.get(0)?,
                    account_id: row.get(1)?,
                    recipients: serde_json::from_str(&r_json).unwrap_or_default(),
                    cc: row.get(3)?,
                    subject: row.get(4)?,
                    body: row.get(5)?,
                    body_html: row.get(6)?,
                    attachments: serde_json::from_str(&a_json).unwrap_or_default(),
                    inline_images: serde_json::from_str(&i_json).unwrap_or_default(),
                    in_reply_to: row.get(9)?,
                    references: serde_json::from_str(&refs_json).unwrap_or_default(),
                    scheduled_at_ms: row.get(11)?,
                    scheduled_label: row.get(12)?,
                    status: row.get(13)?,
                })
            })
            .map_err(|e| format!("解析定时队列失败: {}", e))?;
        Ok(rows.flatten().collect())
    }

    pub fn list_due_scheduled_emails(&self, now_ms: i64) -> Result<Vec<ScheduledEmailItem>, String> {
        Ok(self
            .list_scheduled_emails()?
            .into_iter()
            .filter(|item| item.scheduled_at_ms <= now_ms)
            .collect())
    }

    pub fn mark_scheduled_status(&self, id: &str, status: &str) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE scheduled_emails SET status = ?1 WHERE id = ?2",
                params![status, id],
            )
            .map_err(|e| format!("更新定时队列状态失败: {}", e))?;
        Ok(())
    }

    pub fn cancel_scheduled_email(&self, id: &str) -> Result<(), String> {
        self.conn
            .execute("DELETE FROM scheduled_emails WHERE id = ?1", params![id])
            .map_err(|e| format!("取消定时发送失败: {}", e))?;
        Ok(())
    }

    pub fn get_starred_contacts(&self) -> Result<Vec<String>, String> {
        Ok(self.get_kv::<Vec<String>>("starred_contacts")?.unwrap_or_default())
    }

    pub fn toggle_contact_star(&self, email: &str) -> Result<Vec<String>, String> {
        let mut list = self.get_starred_contacts()?;
        let normalized = email.trim().to_lowercase();
        if let Some(pos) = list.iter().position(|e| e == &normalized) {
            list.remove(pos);
        } else {
            list.push(normalized);
        }
        self.set_kv("starred_contacts", &list)?;
        Ok(list)
    }

    pub fn upsert_directory_contact(&self, contact: &DirectoryContact) -> Result<(), String> {
        let email = contact.email.trim().to_lowercase();
        if email.is_empty() || !email.contains('@') || email == "unknown@unknown" {
            return Ok(());
        }
        let local_part = email.split('@').next().unwrap_or("");
        let incoming_name = contact.name.trim();
        let incoming_role = contact.role.trim();
        let incoming_dept = contact.department.trim();
        let incoming_source = if contact.source.trim().is_empty() {
            "email"
        } else {
            contact.source.trim()
        };
        let updated_at = if contact.updated_at.trim().is_empty() {
            Local::now().format("%Y-%m-%d %H:%M").to_string()
        } else {
            contact.updated_at.clone()
        };

        let existing: Option<(String, String, String, String)> = self
            .conn
            .query_row(
                "SELECT name, role, department, source FROM directory_contacts WHERE email = ?1",
                params![email],
                |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?, row.get(3)?)),
            )
            .optional()
            .map_err(|e| format!("查询通讯录联系人失败: {}", e))?;

        let (final_name, final_role, final_dept, final_source) = match existing {
            Some((ex_name, ex_role, ex_dept, ex_source)) => {
                let incoming_is_rich = incoming_source == "carddav" || incoming_source == "import";
                let ex_is_rich = ex_source == "carddav" || ex_source == "import";
                let ex_name_is_fallback =
                    ex_name.trim().is_empty() || ex_name.eq_ignore_ascii_case(local_part);
                let in_name_is_fallback =
                    incoming_name.is_empty() || incoming_name.eq_ignore_ascii_case(local_part);

                let name = if incoming_is_rich && !in_name_is_fallback {
                    incoming_name.to_string()
                } else if !ex_name_is_fallback {
                    ex_name
                } else if !incoming_name.is_empty() {
                    incoming_name.to_string()
                } else {
                    local_part.to_string()
                };

                let role = if incoming_is_rich && !incoming_role.is_empty() {
                    incoming_role.to_string()
                } else if !ex_role.is_empty() {
                    ex_role
                } else {
                    incoming_role.to_string()
                };

                let dept = if incoming_is_rich && !incoming_dept.is_empty() {
                    incoming_dept.to_string()
                } else if !ex_dept.is_empty() {
                    ex_dept
                } else {
                    incoming_dept.to_string()
                };

                let source = if incoming_is_rich {
                    incoming_source.to_string()
                } else if ex_is_rich {
                    ex_source
                } else {
                    incoming_source.to_string()
                };

                (name, role, dept, source)
            }
            None => {
                let name = if incoming_name.is_empty() {
                    local_part.to_string()
                } else {
                    incoming_name.to_string()
                };
                (
                    name,
                    incoming_role.to_string(),
                    incoming_dept.to_string(),
                    incoming_source.to_string(),
                )
            }
        };

        self.conn
            .execute(
                "INSERT INTO directory_contacts (email, name, role, department, source, updated_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(email) DO UPDATE SET
                    name = excluded.name,
                    role = excluded.role,
                    department = excluded.department,
                    source = excluded.source,
                    updated_at = excluded.updated_at",
                params![email, final_name, final_role, final_dept, final_source, updated_at],
            )
            .map_err(|e| format!("保存通讯录联系人失败: {}", e))?;
        Ok(())
    }

    pub fn upsert_directory_contacts_batch(&self, list: &[DirectoryContact]) -> Result<usize, String> {
        if list.is_empty() {
            return Ok(0);
        }
        let tx_started = self.conn.execute_batch("BEGIN IMMEDIATE;").is_ok();
        let mut count = 0usize;
        for c in list {
            let trimmed = c.email.trim();
            if trimmed.is_empty() || !trimmed.contains('@') {
                continue;
            }
            if let Err(e) = self.upsert_directory_contact(c) {
                if tx_started {
                    let _ = self.conn.execute_batch("ROLLBACK;");
                }
                return Err(e);
            }
            count += 1;
        }
        if tx_started {
            let _ = self.conn.execute_batch("COMMIT;");
        }
        Ok(count)
    }

    pub fn list_directory_contacts(&self) -> Result<Vec<DirectoryContact>, String> {
        let mut stmt = self
            .conn
            .prepare(
                "SELECT email, name, role, department, source, updated_at
                 FROM directory_contacts
                 ORDER BY CASE source WHEN 'carddav' THEN 0 WHEN 'import' THEN 1 ELSE 2 END, name ASC",
            )
            .map_err(|e| format!("读取通讯录失败: {}", e))?;
        let rows = stmt
            .query_map([], |row| {
                Ok(DirectoryContact {
                    email: row.get(0)?,
                    name: row.get(1)?,
                    role: row.get(2)?,
                    department: row.get(3)?,
                    source: row.get(4)?,
                    updated_at: row.get(5)?,
                })
            })
            .map_err(|e| format!("解析通讯录失败: {}", e))?;
        Ok(rows.flatten().collect())
    }

    fn backfill_directory_contacts(&self) -> Result<(), String> {
        if self
            .get_kv::<bool>("backfilled_directory_contacts_v1")
            .ok()
            .flatten()
            .unwrap_or(false)
        {
            return Ok(());
        }

        let mut extracted: Vec<DirectoryContact> = Vec::new();
        let now_str = Local::now().format("%Y-%m-%d %H:%M").to_string();

        {
            let mut stmt = self
                .conn
                .prepare("SELECT sender, email, recipient, cc FROM emails WHERE deleted = 0")
                .map_err(|e| format!("扫描历史邮件联系人失败: {}", e))?;
            let rows = stmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, String>(1)?,
                        row.get::<_, Option<String>>(2)?,
                        row.get::<_, Option<String>>(3)?,
                    ))
                })
                .map_err(|e| format!("读取历史邮件联系人失败: {}", e))?;

            for row in rows.flatten() {
                let (sender, email, recipient, cc) = row;
                let clean_sender = sender
                    .trim_start_matches("我 → ")
                    .trim_start_matches("我→")
                    .trim()
                    .to_string();
                if email.contains('@') {
                    extracted.push(DirectoryContact {
                        email: email.trim().to_lowercase(),
                        name: clean_sender,
                        role: String::new(),
                        department: String::new(),
                        source: "email".into(),
                        updated_at: now_str.clone(),
                    });
                }
                for raw_list in [recipient, cc].into_iter().flatten() {
                    for (n, e) in parse_address_list_str(&raw_list) {
                        extracted.push(DirectoryContact {
                            email: e,
                            name: n,
                            role: String::new(),
                            department: String::new(),
                            source: "email".into(),
                            updated_at: now_str.clone(),
                        });
                    }
                }
            }
        }

        let _ = self.upsert_directory_contacts_batch(&extracted);
        let _ = self.set_kv("backfilled_directory_contacts_v1", &true);
        Ok(())
    }

    pub fn get_carddav_config_state(&self) -> Result<CardDavConfigState, String> {
        let stored = self.get_kv::<CardDavStoredConfig>("carddav_config").ok().flatten();
        Ok(match stored {
            Some(c) => CardDavConfigState {
                server_url: c.server_url,
                username: c.username,
                has_password: !c.password_enc.is_empty(),
                use_default_account: c.use_default_account,
                last_sync_at: c.last_sync_at,
                last_sync_count: c.last_sync_count,
            },
            None => CardDavConfigState {
                server_url: "https://dav.exmail.qq.com".into(),
                username: String::new(),
                has_password: false,
                use_default_account: true,
                last_sync_at: None,
                last_sync_count: 0,
            },
        })
    }

    pub fn get_carddav_stored_password(&self) -> Result<String, String> {
        if let Some(c) = self.get_kv::<CardDavStoredConfig>("carddav_config")? {
            if !c.password_enc.is_empty() {
                return self.cipher.decrypt(&c.password_enc);
            }
        }
        Ok(String::new())
    }

    pub fn save_carddav_config(
        &self,
        input: &CardDavConfigInput,
        synced_count: Option<usize>,
    ) -> Result<CardDavConfigState, String> {
        let existing = self.get_kv::<CardDavStoredConfig>("carddav_config")?;
        let password_enc = if !input.password.trim().is_empty() {
            self.cipher.encrypt(input.password.trim())?
        } else if let Some(ref ex) = existing {
            ex.password_enc.clone()
        } else {
            String::new()
        };

        let now_str = Local::now().format("%m-%d %H:%M").to_string();
        let stored = CardDavStoredConfig {
            server_url: input.server_url.trim().to_string(),
            username: input.username.trim().to_string(),
            password_enc,
            use_default_account: input.use_default_account,
            last_sync_at: if synced_count.is_some() {
                Some(now_str)
            } else {
                existing.as_ref().and_then(|e| e.last_sync_at.clone())
            },
            last_sync_count: synced_count
                .unwrap_or_else(|| existing.as_ref().map(|e| e.last_sync_count).unwrap_or(0)),
        };

        self.set_kv("carddav_config", &stored)?;
        Ok(CardDavConfigState {
            server_url: stored.server_url,
            username: stored.username,
            has_password: !stored.password_enc.is_empty(),
            use_default_account: stored.use_default_account,
            last_sync_at: stored.last_sync_at,
            last_sync_count: stored.last_sync_count,
        })
    }

    pub fn list_unrepaired_replacement_emails(
        &self,
        account_id: &str,
        folder_key: &str,
    ) -> Vec<(String, u32)> {
        let attempted: std::collections::HashSet<String> = self
            .get_kv::<Vec<String>>("repaired_encoding_emails_v2")
            .ok()
            .flatten()
            .unwrap_or_default()
            .into_iter()
            .collect();

        let pattern = "%\u{FFFD}%";
        let Ok(mut stmt) = self.conn.prepare(
            "SELECT id, remote_uid FROM emails
             WHERE account_id = ?1
               AND folder = ?2
               AND remote_uid IS NOT NULL
               AND deleted = 0
               AND (paragraphs_json LIKE ?3 OR preview LIKE ?3 OR subject LIKE ?3 OR sender LIKE ?3)
             LIMIT 30",
        ) else {
            return vec![];
        };

        let Ok(rows) = stmt.query_map(params![account_id, folder_key, pattern], |row| {
            Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?))
        }) else {
            return vec![];
        };

        rows.flatten()
            .filter_map(|(id, uid)| {
                if uid > 0 && !attempted.contains(&id) {
                    Some((id, uid as u32))
                } else {
                    None
                }
            })
            .collect()
    }

    pub fn mark_replacement_emails_attempted(&self, ids: &[String]) {
        if ids.is_empty() {
            return;
        }
        let mut attempted = self
            .get_kv::<Vec<String>>("repaired_encoding_emails_v2")
            .ok()
            .flatten()
            .unwrap_or_default();
        for id in ids {
            if !attempted.contains(id) {
                attempted.push(id.clone());
            }
        }
        let _ = self.set_kv("repaired_encoding_emails_v2", &attempted);
    }

    pub fn update_email_repaired_content(
        &self,
        email_id: &str,
        sender: Option<&str>,
        subject: &str,
        preview: &str,
        paragraphs: &[String],
    ) -> Result<(), String> {
        let p_json = serde_json::to_string(paragraphs).unwrap_or_else(|_| "[]".into());
        if let Some(clean_sender) = sender.filter(|s| !s.trim().is_empty()) {
            self.conn
                .execute(
                    "UPDATE emails SET sender = ?1, subject = ?2, preview = ?3, paragraphs_json = ?4 WHERE id = ?5",
                    params![clean_sender, subject, preview, p_json, email_id],
                )
                .map_err(|e| format!("更新修复后的邮件正文失败: {}", e))?;
        } else {
            self.conn
                .execute(
                    "UPDATE emails SET subject = ?1, preview = ?2, paragraphs_json = ?3 WHERE id = ?4",
                    params![subject, preview, p_json, email_id],
                )
                .map_err(|e| format!("更新修复后的邮件正文失败: {}", e))?;
        }
        Ok(())
    }

    pub fn get_email_html(&self, email_id: &str) -> Result<Option<String>, String> {
        let res = self
            .conn
            .query_row(
                "SELECT body_html FROM emails WHERE id = ?1",
                params![email_id],
                |row| row.get::<_, Option<String>>(0),
            )
            .optional()
            .map_err(|e| format!("查询邮件 HTML 正文失败: {}", e))?;
        Ok(res.flatten())
    }

    pub fn update_email_html(&self, email_id: &str, body_html: &str) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE emails SET body_html = ?1 WHERE id = ?2",
                params![body_html, email_id],
            )
            .map_err(|e| format!("缓存邮件 HTML 正文失败: {}", e))?;
        Ok(())
    }

    pub fn get_email_hydration_state(
        &self,
        email_id: &str,
    ) -> Result<Option<(Option<String>, bool)>, String> {
        let res = self
            .conn
            .query_row(
                "SELECT body_html, COALESCE(paragraphs_json, '[]') FROM emails WHERE id = ?1",
                params![email_id],
                |row| {
                    let body_html: Option<String> = row.get(0)?;
                    let paragraphs_json: String = row.get(1)?;
                    Ok((body_html, paragraphs_json))
                },
            )
            .optional()
            .map_err(|e| format!("查询邮件水合状态失败: {}", e))?;

        Ok(res.map(|(body_html, paragraphs_json)| {
            let trimmed_paras = paragraphs_json.trim();
            let has_paras = !trimmed_paras.is_empty() && trimmed_paras != "[]";
            let is_hydrated = match body_html.as_deref() {
                Some(h) if !h.is_empty() => true,
                Some(_) => has_paras,
                None => false,
            };
            (body_html, !is_hydrated)
        }))
    }

    pub fn hydrate_email_content(
        &self,
        email_id: &str,
        preview: &str,
        paragraphs: &[String],
        body_html: &str,
        signoff: &str,
        attachments: &[EmailAttachment],
    ) -> Result<(), String> {
        let paragraphs_json =
            serde_json::to_string(paragraphs).unwrap_or_else(|_| "[]".into());
        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("开启邮件水合事务失败: {}", e))?;

        tx.execute(
            "UPDATE emails
             SET preview = ?1, paragraphs_json = ?2, body_html = ?3, signoff = ?4
             WHERE id = ?5",
            params![preview, paragraphs_json, body_html, signoff, email_id],
        )
        .map_err(|e| format!("更新邮件正文水合内容失败: {}", e))?;

        let existing_att_count: i64 = tx
            .query_row(
                "SELECT COUNT(*) FROM attachments WHERE email_id = ?1",
                params![email_id],
                |row| row.get(0),
            )
            .unwrap_or(0);

        if existing_att_count == 0 && !attachments.is_empty() {
            for (idx, att) in attachments.iter().enumerate() {
                let att_id = if att.id.is_empty() {
                    format!("att-{}", Uuid::new_v4())
                } else {
                    att.id.clone()
                };
                tx.execute(
                    "INSERT OR REPLACE INTO attachments
                     (id, email_id, name, mime_type, size_bytes, size_label, cache_rel_path, part_index)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
                    params![
                        att_id,
                        email_id,
                        sanitize_filename(&att.name),
                        if att.mime_type.is_empty() {
                            "application/octet-stream"
                        } else {
                            &att.mime_type
                        },
                        att.size_bytes,
                        att.size,
                        att.local_path,
                        idx as i64
                    ],
                )
                .map_err(|e| format!("水合写入附件元数据失败: {}", e))?;
            }
        }

        tx.commit()
            .map_err(|e| format!("提交邮件水合事务失败: {}", e))?;
        Ok(())
    }

    pub fn replace_account_imap_folders(
        &self,
        account_id: &str,
        folders: &[ImapFolderItem],
    ) -> Result<(), String> {
        let mut valid_ids: std::collections::HashSet<String> = std::collections::HashSet::new();
        for f in folders {
            valid_ids.insert(f.id.clone());
            self.conn
                .execute(
                    "INSERT INTO imap_folders
                     (id, account_id, raw_name, display_name, folder_key, delimiter, kind, last_uid, synced_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                     ON CONFLICT(id) DO UPDATE SET
                        display_name = excluded.display_name,
                        folder_key = excluded.folder_key,
                        delimiter = excluded.delimiter,
                        kind = excluded.kind",
                    params![
                        f.id,
                        f.account_id,
                        f.raw_name,
                        f.display_name,
                        f.folder_key,
                        f.delimiter,
                        f.kind,
                        f.last_uid as i64,
                        f.synced_at,
                    ],
                )
                .map_err(|e| format!("保存 IMAP 文件夹失败: {}", e))?;
        }

        // Remove folders that no longer exist on the remote server
        let existing_ids: Vec<String> = {
            let mut stmt = self
                .conn
                .prepare("SELECT id FROM imap_folders WHERE account_id = ?1")
                .map_err(|e| format!("查询已有文件夹失败: {}", e))?;
            let rows = stmt
                .query_map(params![account_id], |row| row.get::<_, String>(0))
                .map_err(|e| format!("读取已有文件夹失败: {}", e))?;
            rows.flatten().collect()
        };

        for old_id in existing_ids {
            if !valid_ids.contains(&old_id) {
                let _ = self.conn.execute("DELETE FROM imap_folders WHERE id = ?1", params![old_id]);
            }
        }
        Ok(())
    }

    pub fn upsert_single_imap_folder(&self, f: &ImapFolderItem) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT INTO imap_folders
                 (id, account_id, raw_name, display_name, folder_key, delimiter, kind, last_uid, synced_at)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)
                 ON CONFLICT(id) DO UPDATE SET
                    display_name = excluded.display_name,
                    folder_key = excluded.folder_key,
                    delimiter = excluded.delimiter,
                    kind = excluded.kind",
                params![
                    f.id,
                    f.account_id,
                    f.raw_name,
                    f.display_name,
                    f.folder_key,
                    f.delimiter,
                    f.kind,
                    f.last_uid as i64,
                    f.synced_at,
                ],
            )
            .map_err(|e| format!("保存新文件夹失败: {}", e))?;
        Ok(())
    }

    pub fn update_imap_folder_cursor(
        &self,
        folder_id: &str,
        last_uid: u32,
        synced_at: &str,
    ) -> Result<(), String> {
        self.conn
            .execute(
                "UPDATE imap_folders SET last_uid = MAX(last_uid, ?1), synced_at = ?2 WHERE id = ?3",
                params![last_uid as i64, synced_at, folder_id],
            )
            .map_err(|e| format!("更新文件夹同步游标失败: {}", e))?;
        Ok(())
    }

    /// Atomically renames a custom IMAP folder in local SQLite and cascades the updated
    /// `folder_key` / `display_name` to `emails` and `filter_rules` in a single transaction.
    pub fn rename_imap_folder_local(
        &self,
        old_folder_id: &str,
        new_raw_name: &str,
        new_display_name: &str,
    ) -> Result<ImapFolderItem, String> {
        let existing = self
            .get_imap_folder(old_folder_id)?
            .ok_or_else(|| "未找到对应的邮箱文件夹".to_string())?;
        if existing.kind != "custom" {
            return Err("系统默认文件夹不支持重命名".into());
        }

        let clean_raw = new_raw_name.trim();
        let clean_display = new_display_name.trim();
        if clean_raw.is_empty() || clean_display.is_empty() {
            return Err("新文件夹名称不能为空".into());
        }

        let new_id = format!("{}:{}", existing.account_id, clean_raw);
        let new_folder_key = format!("imap:{}:{}", existing.account_id, clean_raw);
        if new_id != existing.id && self.get_imap_folder(&new_id)?.is_some() {
            return Err("已存在同名文件夹".into());
        }

        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("开启重命名文件夹事务失败: {}", e))?;

        tx.execute(
            "UPDATE imap_folders
             SET id = ?1, raw_name = ?2, display_name = ?3, folder_key = ?4
             WHERE id = ?5",
            params![
                new_id,
                clean_raw,
                clean_display,
                new_folder_key,
                existing.id,
            ],
        )
        .map_err(|e| format!("更新本地文件夹记录失败: {}", e))?;

        tx.execute(
            "UPDATE emails SET folder = ?1 WHERE folder = ?2",
            params![new_folder_key, existing.folder_key],
        )
        .map_err(|e| format!("迁移文件夹内邮件归属失败: {}", e))?;

        tx.execute(
            "UPDATE filter_rules
             SET action_folder = ?1, action_folder_name = ?2
             WHERE action_folder = ?3",
            params![new_folder_key, clean_display, existing.folder_key],
        )
        .map_err(|e| format!("同步更新自动化分拣规则失败: {}", e))?;

        tx.commit()
            .map_err(|e| format!("提交重命名文件夹事务失败: {}", e))?;

        self.get_imap_folder(&new_id)?
            .ok_or_else(|| "重命名后读取文件夹信息失败".to_string())
    }

    /// Atomically removes a custom IMAP folder from local SQLite, marks any residual emails
    /// in that folder as deleted so no dangling references remain, and clears matching
    /// `filter_rules.action_folder` pointers.
    pub fn delete_imap_folder_local(&self, folder_id: &str) -> Result<(), String> {
        let existing = self
            .get_imap_folder(folder_id)?
            .ok_or_else(|| "未找到对应的邮箱文件夹".to_string())?;
        if existing.kind != "custom" {
            return Err("系统默认文件夹不支持删除".into());
        }

        let tx = self
            .conn
            .unchecked_transaction()
            .map_err(|e| format!("开启删除文件夹事务失败: {}", e))?;

        tx.execute(
            "DELETE FROM imap_folders WHERE id = ?1",
            params![existing.id],
        )
        .map_err(|e| format!("删除本地文件夹记录失败: {}", e))?;

        tx.execute(
            "UPDATE emails SET deleted = 1 WHERE folder = ?1",
            params![existing.folder_key],
        )
        .map_err(|e| format!("清理已删除文件夹的残留邮件失败: {}", e))?;

        tx.execute(
            "UPDATE filter_rules
             SET action_folder = NULL, action_folder_name = NULL
             WHERE action_folder = ?1",
            params![existing.folder_key],
        )
        .map_err(|e| format!("清理分拣规则文件夹引用失败: {}", e))?;

        tx.commit()
            .map_err(|e| format!("提交删除文件夹事务失败: {}", e))?;
        Ok(())
    }

    pub fn list_imap_folders(&self) -> Result<Vec<ImapFolderItem>, String> {
        let mut counts: std::collections::HashMap<String, (i64, i64)> =
            std::collections::HashMap::new();
        {
            let mut stmt = self
                .conn
                .prepare(
                    "SELECT folder, COUNT(*), SUM(CASE WHEN unread = 1 THEN 1 ELSE 0 END)
                     FROM emails WHERE deleted = 0 AND archived = 0 GROUP BY folder",
                )
                .map_err(|e| format!("统计文件夹邮件数失败: {}", e))?;
            let rows = stmt
                .query_map([], |row| {
                    Ok((
                        row.get::<_, String>(0)?,
                        row.get::<_, i64>(1)?,
                        row.get::<_, i64>(2).unwrap_or(0),
                    ))
                })
                .map_err(|e| format!("读取文件夹统计失败: {}", e))?;
            for (folder_key, total, unread) in rows.flatten() {
                counts.insert(folder_key, (total, unread));
            }
        }

        let mut stmt = self
            .conn
            .prepare(
                "SELECT f.id, f.account_id, COALESCE(a.email, ''), f.raw_name, f.display_name,
                        f.folder_key, f.delimiter, f.kind, f.last_uid, f.synced_at
                 FROM imap_folders f
                 LEFT JOIN accounts a ON a.id = f.account_id
                 ORDER BY CASE f.kind
                     WHEN 'custom' THEN 0
                     WHEN 'sent' THEN 1
                     WHEN 'archive' THEN 2
                     WHEN 'junk' THEN 3
                     WHEN 'trash' THEN 4
                     ELSE 5
                 END, f.display_name ASC",
            )
            .map_err(|e| format!("读取 IMAP 文件夹列表失败: {}", e))?;

        let rows = stmt
            .query_map([], |row| {
                let folder_key: String = row.get(5)?;
                let (email_count, unread_count) = counts.get(&folder_key).copied().unwrap_or((0, 0));
                let last_uid: i64 = row.get(8)?;
                Ok(ImapFolderItem {
                    id: row.get(0)?,
                    account_id: row.get(1)?,
                    account_email: row.get(2)?,
                    raw_name: row.get(3)?,
                    display_name: row.get(4)?,
                    folder_key,
                    delimiter: row.get(6)?,
                    kind: row.get(7)?,
                    last_uid: last_uid.max(0) as u32,
                    synced_at: row.get(9)?,
                    email_count,
                    unread_count,
                })
            })
            .map_err(|e| format!("解析 IMAP 文件夹列表失败: {}", e))?;

        Ok(rows.flatten().collect())
    }

    pub fn get_imap_folder(&self, id_or_key: &str) -> Result<Option<ImapFolderItem>, String> {
        let all = self.list_imap_folders()?;
        Ok(all
            .into_iter()
            .find(|f| f.id == id_or_key || f.folder_key == id_or_key))
    }

    pub fn get_imap_folder_by_kind(
        &self,
        account_id: &str,
        kind: &str,
    ) -> Result<Option<ImapFolderItem>, String> {
        let all = self.list_imap_folders()?;
        Ok(all
            .into_iter()
            .find(|f| f.account_id == account_id && f.kind == kind))
    }

    pub fn list_imap_folders_by_kind(&self, kind: &str) -> Result<Vec<ImapFolderItem>, String> {
        let all = self.list_imap_folders()?;
        Ok(all.into_iter().filter(|f| f.kind == kind).collect())
    }

    pub fn get_workspace_snapshot(&self) -> Result<WorkspaceSnapshot, String> {
        let emails = self.list_emails()?;
        let accounts = self.list_accounts()?;
        let smart_folders = self.list_smart_folders(&emails)?;
        let labels = self.list_labels(&emails)?;
        let filters = self.list_filters()?;
        let llm_profiles = self.list_llm_profiles()?;
        let profile = self.get_user_profile()?;
        let system_settings = self.get_system_settings()?;
        let drafts = self.list_drafts()?;
        let scheduled_emails = self.list_scheduled_emails()?;
        let starred_contacts = self.get_starred_contacts()?;
        let directory_contacts = self.list_directory_contacts()?;
        let imap_folders = self.list_imap_folders()?;

        Ok(WorkspaceSnapshot {
            emails,
            accounts,
            smart_folders,
            labels,
            filters,
            llm_profiles,
            profile,
            system_settings,
            drafts,
            scheduled_emails,
            starred_contacts,
            directory_contacts,
            imap_folders,
            data_dir: self.data_dir.to_string_lossy().to_string(),
            portable_mode: self.portable_mode,
        })
    }

    pub(crate) fn export_config_backup_payload(
        &self,
    ) -> Result<(ConfigBackupPayload, BackupCounts), String> {
        // 1. Accounts (with plaintext auth_code decrypted solely inside Rust memory)
        let mut acc_stmt = self
            .conn
            .prepare(
                "SELECT id, email, badge_char, description, is_default, provider, imap_host, imap_port, smtp_host, smtp_port, auth_code_enc
                 FROM accounts ORDER BY is_default DESC, rowid ASC",
            )
            .map_err(|e| format!("读取邮箱账户配置失败: {}", e))?;
        let acc_rows = acc_stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, i64>(4)? != 0,
                    row.get::<_, String>(5)?,
                    row.get::<_, String>(6)?,
                    row.get::<_, i64>(7)? as u16,
                    row.get::<_, String>(8)?,
                    row.get::<_, i64>(9)? as u16,
                    row.get::<_, String>(10)?,
                ))
            })
            .map_err(|e| format!("解析邮箱账户配置失败: {}", e))?;

        let mut accounts = Vec::new();
        for row in acc_rows.flatten() {
            let (
                id,
                email,
                badge_char,
                description,
                is_default,
                provider,
                imap_host,
                imap_port,
                smtp_host,
                smtp_port,
                auth_code_enc,
            ) = row;
            let auth_code = if auth_code_enc.is_empty() {
                String::new()
            } else {
                match self.cipher.decrypt(&auth_code_enc) {
                    Ok(plain) => plain,
                    Err(_) => {
                        append_startup_warning(
                            &self.data_dir,
                            "backup export: skipped unreadable account credential ciphertext",
                        );
                        String::new()
                    }
                }
            };
            accounts.push(BackupAccountRecord {
                id,
                email,
                badge_char,
                description,
                is_default,
                provider,
                imap_host,
                imap_port,
                smtp_host,
                smtp_port,
                auth_code,
            });
        }

        // 2. LLM profiles (with plaintext api_key decrypted solely inside Rust memory)
        let mut llm_stmt = self
            .conn
            .prepare(
                "SELECT id, name, base_url, api_key_enc, model, temperature, active, enable_translate, enable_polish, COALESCE(api_format, '')
                 FROM llm_profiles ORDER BY active DESC, rowid ASC",
            )
            .map_err(|e| format!("读取 AI 模型配置失败: {}", e))?;
        let llm_rows = llm_stmt
            .query_map([], |row| {
                let raw_fmt: String = row.get(9)?;
                let api_format = if raw_fmt.trim().is_empty() {
                    None
                } else {
                    Some(raw_fmt)
                };
                Ok((
                    row.get::<_, String>(0)?,
                    row.get::<_, String>(1)?,
                    row.get::<_, String>(2)?,
                    row.get::<_, String>(3)?,
                    row.get::<_, String>(4)?,
                    row.get::<_, f64>(5)? as f32,
                    row.get::<_, i64>(6)? != 0,
                    row.get::<_, i64>(7)? != 0,
                    row.get::<_, i64>(8)? != 0,
                    api_format,
                ))
            })
            .map_err(|e| format!("解析 AI 模型配置失败: {}", e))?;

        let mut llm_profiles = Vec::new();
        for row in llm_rows.flatten() {
            let (
                id,
                name,
                base_url,
                api_key_enc,
                model,
                temperature,
                active,
                enable_translate,
                enable_polish,
                api_format,
            ) = row;
            let api_key = if api_key_enc.is_empty() {
                String::new()
            } else {
                match self.cipher.decrypt(&api_key_enc) {
                    Ok(plain) => plain,
                    Err(_) => {
                        append_startup_warning(
                            &self.data_dir,
                            "backup export: skipped unreadable llm api_key ciphertext",
                        );
                        String::new()
                    }
                }
            };
            llm_profiles.push(BackupLlmProfileRecord {
                id,
                name,
                base_url,
                api_key,
                model,
                temperature,
                active,
                api_format,
                enable_translate,
                enable_polish,
            });
        }

        // 3. CardDAV config
        let carddav_config = match self.get_kv::<CardDavStoredConfig>("carddav_config")? {
            Some(stored) if !stored.server_url.trim().is_empty() => {
                let password = if stored.password_enc.is_empty() {
                    String::new()
                } else {
                    match self.cipher.decrypt(&stored.password_enc) {
                        Ok(plain) => plain,
                        Err(_) => {
                            append_startup_warning(
                                &self.data_dir,
                                "backup export: skipped unreadable carddav password ciphertext",
                            );
                            String::new()
                        }
                    }
                };
                Some(BackupCardDavRecord {
                    server_url: stored.server_url,
                    username: stored.username,
                    password,
                    use_default_account: stored.use_default_account,
                })
            }
            _ => None,
        };

        // 4. Labels, filter rules, smart folders, directory contacts, kv_store preferences
        let labels: Vec<BackupLabelRecord> = self
            .list_labels(&[])?
            .into_iter()
            .map(|l| BackupLabelRecord {
                id: l.id,
                name: l.name,
                dot_class: l.dot_class,
            })
            .collect();
        let filter_rules = self.list_filters()?;
        let smart_folders = self.list_smart_folders(&[])?;
        let directory_contacts = self.list_directory_contacts()?;
        let user_profile = self.get_kv::<UserProfile>("user_profile")?;
        let system_settings = self.get_kv::<SystemSettingsState>("system_settings")?;
        let starred_contacts = self.get_starred_contacts()?;

        let counts = BackupCounts {
            accounts_count: accounts.len(),
            llm_profiles_count: llm_profiles.len(),
            filter_rules_count: filter_rules.len(),
            labels_count: labels.len(),
            smart_folders_count: smart_folders.len(),
            contacts_count: directory_contacts.len(),
            has_carddav: carddav_config.is_some(),
            has_profile: user_profile.is_some(),
            has_settings: system_settings.is_some(),
        };

        let payload = ConfigBackupPayload {
            schema_version: 1,
            accounts,
            llm_profiles,
            carddav_config,
            labels,
            filter_rules,
            smart_folders,
            directory_contacts,
            user_profile,
            system_settings,
            starred_contacts,
        };

        Ok((payload, counts))
    }

    pub(crate) fn import_config_backup_payload(
        &self,
        payload: &ConfigBackupPayload,
        mode: &str,
        created_at: &str,
        app_version: &str,
    ) -> Result<BackupImportSummary, String> {
        let normalized_mode = mode.trim();
        if normalized_mode != "merge" && normalized_mode != "replace" {
            return Err("不支持的恢复策略（仅允许 merge 或 replace）".to_string());
        }

        self.conn
            .execute_batch("BEGIN IMMEDIATE;")
            .map_err(|e| format!("开启配置恢复事务失败: {}", e))?;

        match self.import_config_backup_tx(payload, normalized_mode, created_at, app_version) {
            Ok(summary) => {
                self.conn
                    .execute_batch("COMMIT;")
                    .map_err(|e| format!("提交配置恢复事务失败: {}", e))?;
                Ok(summary)
            }
            Err(err) => {
                let _ = self.conn.execute_batch("ROLLBACK;");
                Err(err)
            }
        }
    }

    fn import_config_backup_tx(
        &self,
        payload: &ConfigBackupPayload,
        mode: &str,
        created_at: &str,
        app_version: &str,
    ) -> Result<BackupImportSummary, String> {
        let is_replace = mode == "replace";

        if is_replace {
            // Strictly clear config tables ONLY; NEVER touch emails, attachments, drafts, or scheduled_emails
            self.conn
                .execute_batch(
                    "DELETE FROM accounts;
                     DELETE FROM llm_profiles;
                     DELETE FROM labels;
                     DELETE FROM filter_rules;
                     DELETE FROM smart_folders;
                     DELETE FROM directory_contacts;",
                )
                .map_err(|e| format!("清空旧配置表失败: {}", e))?;
        }

        // 1. Accounts (re-encrypt auth_code with local device key; preserve id/last_uid on merge)
        let mut accounts_count = 0usize;
        for acc in &payload.accounts {
            let email = acc.email.trim();
            if email.is_empty() || !email.contains('@') {
                continue;
            }
            let badge_char = if acc.badge_char.trim().is_empty() {
                email
                    .chars()
                    .next()
                    .map(|c| c.to_uppercase().to_string())
                    .unwrap_or_else(|| "邮".into())
            } else {
                acc.badge_char.trim().to_string()
            };
            let description = if acc.description.trim().is_empty() {
                acc.provider.trim().to_string()
            } else {
                acc.description.trim().to_string()
            };
            let provider = if acc.provider.trim().is_empty() {
                "自定义 IMAP".to_string()
            } else {
                acc.provider.trim().to_string()
            };
            let imap_port = if acc.imap_port == 0 { 993 } else { acc.imap_port };
            let smtp_port = if acc.smtp_port == 0 { 465 } else { acc.smtp_port };
            let enc_auth = if !acc.auth_code.trim().is_empty() {
                self.cipher.encrypt(acc.auth_code.trim())?
            } else {
                String::new()
            };

            if !is_replace {
                let existing: Option<(String, String)> = self
                    .conn
                    .query_row(
                        "SELECT id, auth_code_enc FROM accounts WHERE LOWER(email) = LOWER(?1) LIMIT 1",
                        params![email],
                        |row| Ok((row.get(0)?, row.get(1)?)),
                    )
                    .optional()
                    .map_err(|e| format!("查询已有邮箱账户失败: {}", e))?;

                if let Some((existing_id, existing_auth_enc)) = existing {
                    let final_auth_enc = if !enc_auth.is_empty() {
                        enc_auth
                    } else {
                        existing_auth_enc
                    };
                    self.conn
                        .execute(
                            "UPDATE accounts
                             SET badge_char = ?1, description = ?2, provider = ?3,
                                 imap_host = ?4, imap_port = ?5, smtp_host = ?6, smtp_port = ?7,
                                 auth_code_enc = ?8
                             WHERE id = ?9",
                            params![
                                badge_char,
                                description,
                                provider,
                                acc.imap_host.trim(),
                                imap_port as i64,
                                acc.smtp_host.trim(),
                                smtp_port as i64,
                                final_auth_enc,
                                existing_id,
                            ],
                        )
                        .map_err(|e| format!("合并更新邮箱账户失败: {}", e))?;
                    accounts_count += 1;
                    continue;
                }
            }

            let candidate_id = acc.id.trim();
            let id_taken = if candidate_id.is_empty() {
                true
            } else {
                self.conn
                    .query_row(
                        "SELECT 1 FROM accounts WHERE id = ?1 LIMIT 1",
                        params![candidate_id],
                        |_| Ok(()),
                    )
                    .optional()
                    .map_err(|e| format!("检查账户 ID 冲突失败: {}", e))?
                    .is_some()
            };
            let final_id = if id_taken {
                format!("acc-{}", Uuid::new_v4())
            } else {
                candidate_id.to_string()
            };

            self.conn
                .execute(
                    "INSERT INTO accounts
                     (id, email, badge_char, description, is_default, provider, imap_host, imap_port, smtp_host, smtp_port, auth_code_enc, last_uid, last_sync_at)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, 0, NULL)",
                    params![
                        final_id,
                        email,
                        badge_char,
                        description,
                        if acc.is_default { 1 } else { 0 },
                        provider,
                        acc.imap_host.trim(),
                        imap_port as i64,
                        acc.smtp_host.trim(),
                        smtp_port as i64,
                        enc_auth,
                    ],
                )
                .map_err(|e| format!("写入邮箱账户失败: {}", e))?;
            accounts_count += 1;
        }

        // Guarantee at most one default account (and exactly one if any account exists)
        let mut default_ids: Vec<String> = Vec::new();
        {
            let mut stmt = self
                .conn
                .prepare("SELECT id FROM accounts WHERE is_default = 1 ORDER BY rowid ASC")
                .map_err(|e| format!("查询默认账户失败: {}", e))?;
            let rows = stmt
                .query_map([], |row| row.get::<_, String>(0))
                .map_err(|e| format!("解析默认账户失败: {}", e))?;
            for id in rows.flatten() {
                default_ids.push(id);
            }
        }
        if default_ids.len() > 1 {
            if let Some(keep_id) = default_ids.first() {
                self.conn
                    .execute(
                        "UPDATE accounts SET is_default = CASE WHEN id = ?1 THEN 1 ELSE 0 END",
                        params![keep_id],
                    )
                    .map_err(|e| format!("规范默认账户失败: {}", e))?;
            }
        } else if default_ids.is_empty() {
            let first_acc: Option<String> = self
                .conn
                .query_row("SELECT id FROM accounts ORDER BY rowid ASC LIMIT 1", [], |r| {
                    r.get(0)
                })
                .optional()
                .map_err(|e| format!("查找首个账户失败: {}", e))?;
            if let Some(first_id) = first_acc {
                self.conn
                    .execute("UPDATE accounts SET is_default = 1 WHERE id = ?1", params![first_id])
                    .map_err(|e| format!("设置默认账户失败: {}", e))?;
            }
        }

        // 2. LLM Profiles
        let has_existing_active_llm: bool = if is_replace {
            false
        } else {
            self.conn
                .query_row(
                    "SELECT 1 FROM llm_profiles WHERE active = 1 LIMIT 1",
                    [],
                    |_| Ok(()),
                )
                .optional()
                .map_err(|e| format!("查询现有激活模型失败: {}", e))?
                .is_some()
        };

        let mut llm_profiles_count = 0usize;
        for p in &payload.llm_profiles {
            if p.name.trim().is_empty() && p.base_url.trim().is_empty() {
                continue;
            }
            let enc_key = if !p.api_key.trim().is_empty() {
                self.cipher.encrypt(p.api_key.trim())?
            } else {
                String::new()
            };
            let api_format = p
                .api_format
                .as_deref()
                .unwrap_or("")
                .trim()
                .to_lowercase();

            if !is_replace {
                let existing: Option<(String, String, i64)> = self
                    .conn
                    .query_row(
                        "SELECT id, api_key_enc, active FROM llm_profiles
                         WHERE id = ?1 OR (name = ?2 AND base_url = ?3 AND model = ?4)
                         LIMIT 1",
                        params![p.id.trim(), p.name.trim(), p.base_url.trim(), p.model.trim()],
                        |row| Ok((row.get(0)?, row.get(1)?, row.get(2)?)),
                    )
                    .optional()
                    .map_err(|e| format!("查询已有 AI 模型失败: {}", e))?;

                if let Some((existing_id, existing_key_enc, existing_active)) = existing {
                    let final_key_enc = if !enc_key.is_empty() {
                        enc_key
                    } else {
                        existing_key_enc
                    };
                    let final_active = if existing_active != 0 || (!has_existing_active_llm && p.active) {
                        1
                    } else {
                        0
                    };
                    self.conn
                        .execute(
                            "UPDATE llm_profiles
                             SET name = ?1, base_url = ?2, api_key_enc = ?3, model = ?4,
                                 temperature = ?5, active = ?6, enable_translate = ?7,
                                 enable_polish = ?8, api_format = ?9
                             WHERE id = ?10",
                            params![
                                p.name.trim(),
                                p.base_url.trim(),
                                final_key_enc,
                                p.model.trim(),
                                p.temperature as f64,
                                final_active,
                                if p.enable_translate { 1 } else { 0 },
                                if p.enable_polish { 1 } else { 0 },
                                api_format,
                                existing_id,
                            ],
                        )
                        .map_err(|e| format!("合并更新 AI 模型失败: {}", e))?;
                    llm_profiles_count += 1;
                    continue;
                }
            }

            let candidate_id = p.id.trim();
            let final_id = if candidate_id.is_empty() {
                format!("llm-{}", Uuid::new_v4())
            } else {
                candidate_id.to_string()
            };
            let final_active = if is_replace {
                if p.active { 1 } else { 0 }
            } else if !has_existing_active_llm && p.active {
                1
            } else {
                0
            };

            self.conn
                .execute(
                    "INSERT OR REPLACE INTO llm_profiles
                     (id, name, base_url, api_key_enc, model, temperature, active, enable_translate, enable_polish, api_format)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
                    params![
                        final_id,
                        p.name.trim(),
                        p.base_url.trim(),
                        enc_key,
                        p.model.trim(),
                        p.temperature as f64,
                        final_active,
                        if p.enable_translate { 1 } else { 0 },
                        if p.enable_polish { 1 } else { 0 },
                        api_format,
                    ],
                )
                .map_err(|e| format!("写入 AI 模型失败: {}", e))?;
            llm_profiles_count += 1;
        }

        // Normalize active LLM profiles so at most one is active
        let mut active_llm_ids: Vec<String> = Vec::new();
        {
            let mut stmt = self
                .conn
                .prepare("SELECT id FROM llm_profiles WHERE active = 1 ORDER BY rowid ASC")
                .map_err(|e| format!("查询激活模型失败: {}", e))?;
            let rows = stmt
                .query_map([], |row| row.get::<_, String>(0))
                .map_err(|e| format!("解析激活模型失败: {}", e))?;
            for id in rows.flatten() {
                active_llm_ids.push(id);
            }
        }
        if active_llm_ids.len() > 1 {
            if let Some(keep_id) = active_llm_ids.first() {
                self.conn
                    .execute(
                        "UPDATE llm_profiles SET active = CASE WHEN id = ?1 THEN 1 ELSE 0 END",
                        params![keep_id],
                    )
                    .map_err(|e| format!("规范激活模型失败: {}", e))?;
            }
        }

        // 3. Labels (resolve by name conflict cleanly without hitting primary-key collision)
        let mut labels_count = 0usize;
        for lbl in &payload.labels {
            let name = lbl.name.trim();
            if name.is_empty() {
                continue;
            }
            let dot_class = if lbl.dot_class.trim().is_empty() {
                "bg-light-secondary"
            } else {
                lbl.dot_class.trim()
            };

            let existing_by_name: Option<String> = self
                .conn
                .query_row(
                    "SELECT id FROM labels WHERE name = ?1 LIMIT 1",
                    params![name],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| format!("查询已有标签失败: {}", e))?;

            if let Some(existing_id) = existing_by_name {
                self.conn
                    .execute(
                        "UPDATE labels SET dot_class = ?1 WHERE id = ?2",
                        params![dot_class, existing_id],
                    )
                    .map_err(|e| format!("更新个人标签失败: {}", e))?;
            } else {
                let candidate_id = lbl.id.trim();
                let id_taken = if candidate_id.is_empty() {
                    true
                } else {
                    self.conn
                        .query_row(
                            "SELECT 1 FROM labels WHERE id = ?1 LIMIT 1",
                            params![candidate_id],
                            |_| Ok(()),
                        )
                        .optional()
                        .map_err(|e| format!("检查标签 ID 冲突失败: {}", e))?
                        .is_some()
                };
                let final_id = if id_taken {
                    format!("lbl-{}", Uuid::new_v4())
                } else {
                    candidate_id.to_string()
                };
                self.conn
                    .execute(
                        "INSERT INTO labels (id, name, dot_class) VALUES (?1, ?2, ?3)",
                        params![final_id, name, dot_class],
                    )
                    .map_err(|e| format!("写入个人标签失败: {}", e))?;
            }
            labels_count += 1;
        }

        // 4. Filter Rules
        let mut filter_rules_count = 0usize;
        for rule in &payload.filter_rules {
            if rule.name.trim().is_empty() && rule.id.trim().is_empty() {
                continue;
            }
            let final_id = if rule.id.trim().is_empty() {
                format!("flt-{}", Uuid::new_v4())
            } else {
                rule.id.trim().to_string()
            };
            let cond_json = rule
                .conditions
                .as_ref()
                .and_then(|c| serde_json::to_string(c).ok());
            self.conn
                .execute(
                    "INSERT OR REPLACE INTO filter_rules
                     (id, name, condition_text, action_text, hits, enabled, logic, conditions_json, has_attachment, action_tag, action_folder, action_folder_name, action_archive, action_mark_read, action_star, notify_enabled, notify_color, notify_style)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
                    params![
                        final_id,
                        rule.name,
                        rule.condition,
                        rule.action,
                        rule.hits,
                        if rule.enabled { 1 } else { 0 },
                        rule.logic,
                        cond_json,
                        rule.has_attachment.map(|b| if b { 1 } else { 0 }),
                        rule.action_tag,
                        rule.action_folder,
                        rule.action_folder_name,
                        rule.action_archive.map(|b| if b { 1 } else { 0 }),
                        rule.action_mark_read.map(|b| if b { 1 } else { 0 }),
                        rule.action_star.map(|b| if b { 1 } else { 0 }),
                        rule.notify_enabled.map(|b| if b { 1 } else { 0 }),
                        rule.notify_color,
                        rule.notify_style,
                    ],
                )
                .map_err(|e| format!("恢复过滤规则失败: {}", e))?;
            filter_rules_count += 1;
        }

        // 5. Smart Folders
        let mut smart_folders_count = 0usize;
        for sf in &payload.smart_folders {
            if sf.name.trim().is_empty() && sf.id.trim().is_empty() {
                continue;
            }
            let final_id = if sf.id.trim().is_empty() {
                format!("sf-{}", Uuid::new_v4())
            } else {
                sf.id.trim().to_string()
            };
            let c_json = serde_json::to_string(&sf.conditions).unwrap_or_else(|_| "[]".into());
            self.conn
                .execute(
                    "INSERT OR REPLACE INTO smart_folders (id, name, icon, enabled, conditions_json, action_text, tag)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                    params![
                        final_id,
                        sf.name,
                        sf.icon,
                        if sf.enabled { 1 } else { 0 },
                        c_json,
                        sf.action_text,
                        sf.tag,
                    ],
                )
                .map_err(|e| format!("恢复智能文件夹失败: {}", e))?;
            smart_folders_count += 1;
        }

        // 6. Directory Contacts (anti-downgrade merge via existing upsert_directory_contact)
        let mut contacts_count = 0usize;
        for contact in &payload.directory_contacts {
            let trimmed = contact.email.trim();
            if trimmed.is_empty() || !trimmed.contains('@') || trimmed.eq_ignore_ascii_case("unknown@unknown") {
                continue;
            }
            self.upsert_directory_contact(contact)?;
            contacts_count += 1;
        }

        // 7. CardDAV Config (kv_store)
        let mut has_carddav = false;
        if let Some(ref cd) = payload.carddav_config {
            if !cd.server_url.trim().is_empty() {
                let existing_cd = if is_replace {
                    None
                } else {
                    self.get_kv::<CardDavStoredConfig>("carddav_config")?
                };
                let password_enc = if !cd.password.trim().is_empty() {
                    self.cipher.encrypt(cd.password.trim())?
                } else if let Some(ref ex) = existing_cd {
                    ex.password_enc.clone()
                } else {
                    String::new()
                };
                let stored = CardDavStoredConfig {
                    server_url: cd.server_url.trim().to_string(),
                    username: cd.username.trim().to_string(),
                    password_enc,
                    use_default_account: cd.use_default_account,
                    last_sync_at: existing_cd.as_ref().and_then(|e| e.last_sync_at.clone()),
                    last_sync_count: existing_cd.as_ref().map(|e| e.last_sync_count).unwrap_or(0),
                };
                self.set_kv("carddav_config", &stored)?;
                has_carddav = true;
            } else if is_replace {
                let _ = self
                    .conn
                    .execute("DELETE FROM kv_store WHERE key = 'carddav_config'", []);
            }
        } else if is_replace {
            let _ = self
                .conn
                .execute("DELETE FROM kv_store WHERE key = 'carddav_config'", []);
        }

        // 8. User Profile & System Settings (kv_store)
        let mut restored_profile = false;
        if let Some(ref incoming_profile) = payload.user_profile {
            let final_profile = if is_replace {
                incoming_profile.clone()
            } else {
                let existing = self.get_user_profile().unwrap_or_default();
                let mut merged = incoming_profile.clone();
                for (k, v) in existing.account_signatures {
                    merged.account_signatures.entry(k).or_insert(v);
                }
                merged
            };
            self.set_kv("user_profile", &final_profile)?;
            restored_profile = true;
        }

        let mut restored_settings = false;
        if let Some(ref settings) = payload.system_settings {
            self.set_kv("system_settings", settings)?;
            restored_settings = true;
        }

        // 9. Starred Contacts (kv_store)
        let mut merged_starred: Vec<String> = if is_replace {
            Vec::new()
        } else {
            self.get_starred_contacts()?
        };
        for email in &payload.starred_contacts {
            let clean = email.trim().to_lowercase();
            if clean.is_empty() {
                continue;
            }
            if !merged_starred.iter().any(|ex| ex.eq_ignore_ascii_case(&clean)) {
                merged_starred.push(clean);
            }
        }
        self.set_kv("starred_contacts", &merged_starred)?;

        Ok(BackupImportSummary {
            accounts_count,
            llm_profiles_count,
            filter_rules_count,
            labels_count,
            smart_folders_count,
            contacts_count,
            has_carddav,
            restored_profile,
            restored_settings,
            mode: mode.to_string(),
            created_at: created_at.to_string(),
            app_version: app_version.to_string(),
        })
    }

    #[cfg(test)]
    fn open_in_test_dir(data_dir: PathBuf) -> Result<Self, String> {
        fs::create_dir_all(&data_dir).map_err(|e| format!("test dir error: {}", e))?;
        let attachments_dir = data_dir.join("attachments");
        fs::create_dir_all(&attachments_dir).map_err(|e| format!("test att dir error: {}", e))?;
        let cipher = LocalCipher::load_or_create(&data_dir)?;
        let db_path = data_dir.join("linenmail.db");
        let conn = Connection::open(&db_path).map_err(|e| format!("test db open error: {}", e))?;
        let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
        let db = Self {
            conn,
            cipher,
            data_dir,
            attachments_dir,
            db_path,
            portable_mode: true,
        };
        db.run_migrations()?;
        db.seed_defaults_if_empty()?;
        Ok(db)
    }
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct BackupAccountRecord {
    pub id: String,
    pub email: String,
    pub badge_char: String,
    pub description: String,
    pub is_default: bool,
    pub provider: String,
    pub imap_host: String,
    pub imap_port: u16,
    pub smtp_host: String,
    pub smtp_port: u16,
    pub auth_code: String,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct BackupLlmProfileRecord {
    pub id: String,
    pub name: String,
    pub base_url: String,
    pub api_key: String,
    pub model: String,
    pub temperature: f32,
    pub active: bool,
    pub api_format: Option<String>,
    pub enable_translate: bool,
    pub enable_polish: bool,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct BackupCardDavRecord {
    pub server_url: String,
    pub username: String,
    pub password: String,
    pub use_default_account: bool,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct BackupLabelRecord {
    pub id: String,
    pub name: String,
    pub dot_class: String,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub(crate) struct ConfigBackupPayload {
    pub schema_version: u32,
    pub accounts: Vec<BackupAccountRecord>,
    pub llm_profiles: Vec<BackupLlmProfileRecord>,
    pub carddav_config: Option<BackupCardDavRecord>,
    pub labels: Vec<BackupLabelRecord>,
    pub filter_rules: Vec<FilterRuleItem>,
    pub smart_folders: Vec<SmartFolderItem>,
    pub directory_contacts: Vec<DirectoryContact>,
    pub user_profile: Option<UserProfile>,
    pub system_settings: Option<SystemSettingsState>,
    pub starred_contacts: Vec<String>,
}

#[derive(Debug, Clone, Default, serde::Serialize, serde::Deserialize)]
#[serde(default)]
struct CardDavStoredConfig {
    server_url: String,
    username: String,
    password_enc: String,
    use_default_account: bool,
    last_sync_at: Option<String>,
    last_sync_count: usize,
}

pub fn parse_address_list_str(raw: &str) -> Vec<(String, String)> {
    let mut out = Vec::new();
    for token in raw.split(|c| c == ',' || c == ';') {
        let t = token.trim();
        if t.is_empty() {
            continue;
        }
        if let (Some(lt), Some(gt)) = (t.find('<'), t.find('>')) {
            if gt > lt {
                let email = t[lt + 1..gt].trim().to_lowercase();
                let name = t[..lt].trim().trim_matches('"').trim().to_string();
                if email.contains('@') {
                    out.push((name, email));
                }
                continue;
            }
        }
        let email = t.trim_matches('"').trim().to_lowercase();
        if email.contains('@') && !email.contains(' ') {
            out.push((String::new(), email));
        }
    }
    out
}

fn extract_account_secret(row: &rusqlite::Row<'_>) -> rusqlite::Result<(ConnectedAccount, String, u32)> {
    let enc: String = row.get(10)?;
    let last_uid: i64 = row.get(11)?;
    let acc = ConnectedAccount {
        id: row.get(0)?,
        email: row.get(1)?,
        badge_char: row.get(2)?,
        description: row.get(3)?,
        is_default: row.get::<_, i64>(4)? != 0,
        provider: row.get(5)?,
        imap_host: row.get(6)?,
        imap_port: Some(row.get::<_, i64>(7)? as u16),
        smtp_host: row.get(8)?,
        smtp_port: Some(row.get::<_, i64>(9)? as u16),
        has_credentials: !enc.is_empty(),
        last_sync_at: row.get(12)?,
    };
    Ok((acc, enc, last_uid.max(0) as u32))
}

fn extract_llm_row(row: &rusqlite::Row<'_>) -> rusqlite::Result<(LlmProfile, String)> {
    let enc: String = row.get(3)?;
    let raw_fmt: String = row.get(9)?;
    let api_format = if raw_fmt.trim().is_empty() {
        None
    } else {
        Some(raw_fmt)
    };
    let profile = LlmProfile {
        id: row.get(0)?,
        name: row.get(1)?,
        base_url: row.get(2)?,
        api_key: String::new(),
        has_api_key: !enc.is_empty(),
        model: row.get(4)?,
        temperature: row.get::<_, f64>(5)? as f32,
        active: row.get::<_, i64>(6)? != 0,
        api_format,
        enable_translate: Some(row.get::<_, i64>(7)? != 0),
        enable_polish: Some(row.get::<_, i64>(8)? != 0),
    };
    Ok((profile, enc))
}

fn append_startup_warning(data_dir: &Path, message: &str) {
    use std::io::Write;
    let log_path = data_dir.join("linenmail-startup.log");
    let ts = Local::now().format("%Y-%m-%d %H:%M:%S");
    if let Ok(mut file) = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
    {
        let _ = writeln!(file, "[{}] [WARN] {}", ts, message);
    }
}

fn resolve_data_dir_candidates(candidates: Vec<PathBuf>) -> Result<(PathBuf, bool), String> {
    #[cfg(not(any(target_os = "android", target_os = "ios")))]
    {
        if let Ok(exe) = std::env::current_exe() {
            if let Some(exe_dir) = exe.parent() {
                if exe_dir.join("portable.flag").exists() || exe_dir.join("linenmail-data").exists() {
                    let portable_dir = exe_dir.join("linenmail-data");
                    if fs::create_dir_all(&portable_dir).is_ok() {
                        return Ok((portable_dir, true));
                    }
                }
            }
        }
    }

    for dir in candidates {
        if !dir.as_os_str().is_empty() && fs::create_dir_all(&dir).is_ok() {
            return Ok((dir, false));
        }
    }

    let temp_fallback = std::env::temp_dir().join("linenmail-data");
    if fs::create_dir_all(&temp_fallback).is_ok() {
        return Ok((temp_fallback, true));
    }

    let fallback = std::env::current_dir()
        .unwrap_or_else(|_| PathBuf::from("."))
        .join("linenmail-data");
    Ok((fallback, true))
}

pub fn sanitize_filename(name: &str) -> String {
    let base = Path::new(name)
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("attachment.bin");
    let cleaned: String = base
        .chars()
        .filter(|c| !c.is_control() && !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|'))
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() {
        "attachment.bin".into()
    } else if trimmed.len() > 140 {
        trimmed.chars().take(140).collect()
    } else {
        trimmed.to_string()
    }
}

pub fn format_bytes(bytes: i64) -> String {
    if bytes <= 0 {
        return "0 KB".into();
    }
    let b = bytes as f64;
    if b >= 1024.0 * 1024.0 * 1024.0 {
        format!("{:.2} GB", b / (1024.0 * 1024.0 * 1024.0))
    } else if b >= 1024.0 * 1024.0 {
        format!("{:.1} MB", b / (1024.0 * 1024.0))
    } else {
        format!("{} KB", (b / 1024.0).max(1.0).round() as i64)
    }
}

pub fn format_short_time(ts_ms: i64) -> String {
    let dt: DateTime<Local> = Local
        .timestamp_millis_opt(ts_ms)
        .single()
        .unwrap_or_else(Local::now);
    let now = Local::now();
    if dt.date_naive() == now.date_naive() {
        dt.format("%H:%M").to_string()
    } else if (now.date_naive() - dt.date_naive()).num_days() == 1 {
        "昨天".into()
    } else if dt.year() == now.year() {
        dt.format("%m月%d日").to_string()
    } else {
        dt.format("%Y/%m/%d").to_string()
    }
}

pub fn format_full_time(ts_ms: i64) -> String {
    let dt: DateTime<Local> = Local
        .timestamp_millis_opt(ts_ms)
        .single()
        .unwrap_or_else(Local::now);
    let now = Local::now();
    if dt.date_naive() == now.date_naive() {
        format!("今天 {}", dt.format("%H:%M"))
    } else if (now.date_naive() - dt.date_naive()).num_days() == 1 {
        format!("昨天 {}", dt.format("%H:%M"))
    } else if dt.year() == now.year() {
        dt.format("%m月%d日 %H:%M").to_string()
    } else {
        dt.format("%Y年%m月%d日 %H:%M").to_string()
    }
}

pub fn email_matches_rule(mail: &EmailItem, rule: &FilterRuleItem) -> bool {
    let require_att = rule.has_attachment.unwrap_or(false);
    if require_att && mail.attachment.is_none() && mail.attachments.is_empty() {
        return false;
    }
    let active_conds: Vec<&FilterCondition> = rule
        .conditions
        .as_deref()
        .unwrap_or(&[])
        .iter()
        .filter(|c| !c.value.trim().is_empty())
        .collect();
    if active_conds.is_empty() {
        return require_att;
    }
    let is_or = rule.logic.as_deref() == Some("OR");
    let body_text = mail.paragraphs.join("\n").to_lowercase();

    let eval_one = |c: &&FilterCondition| -> bool {
        let needle = c.value.trim().to_lowercase();
        if needle.is_empty() {
            return false;
        }
        let sender_email_lower = mail.email.trim().to_lowercase();
        let sender_name_lower = mail.sender.trim().to_lowercase();
        let recipient_lower = mail.recipient.clone().unwrap_or_default().to_lowercase();
        let haystack = match c.field.as_str() {
            "发件人" => format!("{} {}", sender_name_lower, sender_email_lower),
            "收件人" => recipient_lower.clone(),
            "主题" => mail.subject.to_lowercase(),
            "正文" => body_text.clone(),
            _ => mail.subject.to_lowercase(),
        };
        match c.op.as_str() {
            "包含" => haystack.contains(&needle),
            "不包含" => !haystack.contains(&needle),
            "完全等于" => match c.field.as_str() {
                "发件人" => {
                    sender_email_lower == needle
                        || sender_name_lower == needle
                        || haystack.trim() == needle
                }
                "收件人" => {
                    recipient_lower.trim() == needle
                        || recipient_lower
                            .split(|ch| ch == ',' || ch == ';')
                            .any(|part| part.trim() == needle)
                }
                _ => haystack.trim() == needle,
            },
            _ => haystack.contains(&needle),
        }
    };

    if is_or {
        active_conds.iter().any(eval_one)
    } else {
        active_conds.iter().all(eval_one)
    }
}

/// Strips HTML tags, <style>/<script> blocks, and decodes common entities so
/// SQLite full-text post-verification only matches human-readable body text.
fn strip_html_tags_for_search(html: &str) -> String {
    let lower = html.to_lowercase();
    let bytes = lower.as_bytes();
    let len = bytes.len();
    let mut out = String::with_capacity(len.min(8192));
    let mut i = 0;

    while i < len {
        if bytes[i] == b'<' {
            let rest = &lower[i..];
            if rest.starts_with("<style") {
                if let Some(end_pos) = rest.find("</style>") {
                    i += end_pos + 8;
                    out.push(' ');
                    continue;
                }
            } else if rest.starts_with("<script") {
                if let Some(end_pos) = rest.find("</script>") {
                    i += end_pos + 9;
                    out.push(' ');
                    continue;
                }
            } else if rest.starts_with("<head") {
                if let Some(end_pos) = rest.find("</head>") {
                    i += end_pos + 7;
                    out.push(' ');
                    continue;
                }
            } else if rest.starts_with("<!--") {
                if let Some(end_pos) = rest.find("-->") {
                    i += end_pos + 3;
                    out.push(' ');
                    continue;
                }
            }

            if let Some(close_rel) = bytes[i..].iter().position(|&b| b == b'>') {
                i += close_rel + 1;
                out.push(' ');
                continue;
            }
        }

        if let Some(ch) = lower[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }

    crate::mail_protocol::decode_html_entities(&out)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::crypto::{decrypt_backup_envelope, encrypt_backup_envelope};

    fn make_temp_test_dir(prefix: &str) -> PathBuf {
        std::env::temp_dir().join(format!("linenmail-{}-{}", prefix, Uuid::new_v4()))
    }

    fn make_sample_email(id: &str, account_id: &str) -> EmailItem {
        EmailItem {
            id: id.to_string(),
            account_id: Some(account_id.to_string()),
            remote_uid: Some(42),
            sender: "历史发件人".to_string(),
            email: "sender@example.com".to_string(),
            recipient: Some("alice@example.com".to_string()),
            cc: None,
            avatar_img: None,
            initials: "历".to_string(),
            subject: "必须保留的历史本地邮件".to_string(),
            preview: "正文摘要".to_string(),
            time: "10:00".to_string(),
            full_time: "今天 10:00".to_string(),
            timestamp_ms: 1_700_000_000_000,
            unread: false,
            starred: false,
            archived: false,
            folder: "inbox".to_string(),
            tag: String::new(),
            attachment: None,
            attachments: vec![],
            paragraphs: vec!["正文内容".to_string()],
            body_html: None,
            signoff: String::new(),
            message_id: None,
            in_reply_to: None,
            references: vec![],
        }
    }

    #[test]
    fn test_cross_device_encrypted_backup_merge_and_replace() {
        let dir_a = make_temp_test_dir("device-a");
        let dir_b = make_temp_test_dir("device-b");

        // --- Device A: seed accounts, LLM key, CardDAV password, labels, rules, contacts, profile ---
        let db_a = Database::open_in_test_dir(dir_a.clone()).expect("open db_a");
        db_a.save_account(&AccountConfigInput {
            id: Some("acc-a1".into()),
            email: "alice@example.com".into(),
            badge_char: Some("A".into()),
            label: Some("主力工作箱".into()),
            provider: "QQ 邮箱".into(),
            imap_host: "imap.qq.com".into(),
            imap_port: 993,
            smtp_host: "smtp.qq.com".into(),
            smtp_port: 465,
            auth_code: "AUTH-SECRET-ALICE-999".into(),
            is_default: true,
        })
        .expect("save account a1");

        db_a.save_llm_profile(&LlmProfile {
            id: "llm-a1".into(),
            name: "DeepSeek V3".into(),
            base_url: "https://api.deepseek.com/v1".into(),
            api_key: "sk-test-deepseek-secret-888".into(),
            has_api_key: true,
            model: "deepseek-chat".into(),
            temperature: 0.3,
            active: true,
            api_format: Some("openai".into()),
            enable_translate: Some(true),
            enable_polish: Some(true),
        })
        .expect("save llm a1");

        db_a.save_carddav_config(
            &CardDavConfigInput {
                server_url: "https://dav.example.com".into(),
                username: "alice@example.com".into(),
                password: "CARDDAV-SECRET-777".into(),
                use_default_account: false,
            },
            Some(1),
        )
        .expect("save carddav a");

        db_a.save_label("lbl-fin", "财务发票", "bg-emerald-600")
            .expect("save label");
        db_a.save_filter_rule(
            &FilterRuleItem {
                id: "flt-1".into(),
                name: "发票归类".into(),
                condition: "主题包含 发票".into(),
                action: "添加标签「财务发票」".into(),
                hits: 3,
                enabled: true,
                logic: Some("OR".into()),
                conditions: Some(vec![FilterCondition {
                    field: "主题".into(),
                    op: "包含".into(),
                    value: "发票".into(),
                }]),
                has_attachment: Some(false),
                action_tag: Some("财务发票".into()),
                action_folder: None,
                action_folder_name: None,
                action_archive: Some(false),
                action_mark_read: Some(false),
                action_star: Some(true),
                notify_enabled: Some(true),
                notify_color: Some("crimson".into()),
                notify_style: Some("urgent".into()),
            },
            false,
        )
        .expect("save rule");
        db_a.upsert_directory_contact(&DirectoryContact {
            email: "boss@example.com".into(),
            name: "张总".into(),
            role: "CEO".into(),
            department: "管理层".into(),
            source: "carddav".into(),
            updated_at: "2026-12-11 10:00".into(),
        })
        .expect("save contact");

        let (payload_a, counts_a) = db_a
            .export_config_backup_payload()
            .expect("export payload from device A");
        assert_eq!(counts_a.accounts_count, 1);
        assert_eq!(counts_a.llm_profiles_count, 1);
        assert!(counts_a.has_carddav);

        let plaintext_json = serde_json::to_string(&payload_a).expect("serialize payload");
        let encrypted_envelope = encrypt_backup_envelope(
            &plaintext_json,
            "CrossDevicePass#2026",
            "2026-12-11T18:00:00+08:00",
            "1.1.3",
        )
        .expect("encrypt backup");

        // --- Device B: independent key, pre-existing account with last_uid=42 + local email ---
        let db_b = Database::open_in_test_dir(dir_b.clone()).expect("open db_b");
        let existing_b = db_b
            .save_account(&AccountConfigInput {
                id: Some("acc-b-local".into()),
                email: "alice@example.com".into(),
                badge_char: Some("旧".into()),
                label: Some("旧标签".into()),
                provider: "QQ 邮箱".into(),
                imap_host: "imap.qq.com".into(),
                imap_port: 993,
                smtp_host: "smtp.qq.com".into(),
                smtp_port: 465,
                auth_code: "OLD-PASS".into(),
                is_default: true,
            })
            .expect("save existing account on B");
        db_b.update_account_sync_cursor(&existing_b.id, 42, "10:00")
            .expect("update cursor");
        db_b.insert_email(&make_sample_email("mail-keep-1", &existing_b.id), None)
            .expect("insert local email");

        // Decrypt on Device B and import in MERGE mode
        let (dec_json, meta) = decrypt_backup_envelope(&encrypted_envelope, "CrossDevicePass#2026")
            .expect("decrypt on device B");
        let parsed: ConfigBackupPayload =
            serde_json::from_str(&dec_json).expect("deserialize payload");

        let merge_summary = db_b
            .import_config_backup_payload(&parsed, "merge", &meta.created_at, &meta.app_version)
            .expect("merge import on B");
        assert_eq!(merge_summary.accounts_count, 1);
        assert_eq!(merge_summary.llm_profiles_count, 1);
        assert!(merge_summary.has_carddav);

        // Verify Device B preserved existing local id & last_uid=42 while re-encrypting Device A's secret!
        let acc_b = db_b
            .get_account_with_secret(Some("acc-b-local"))
            .expect("query account B")
            .expect("account B must keep original local id");
        assert_eq!(acc_b.last_uid, 42);
        assert_eq!(acc_b.auth_code, "AUTH-SECRET-ALICE-999");

        let (_, llm_key_b) = db_b
            .get_llm_profile_secret(Some("llm-a1"))
            .expect("query llm B")
            .expect("llm profile present on B");
        assert_eq!(llm_key_b, "sk-test-deepseek-secret-888");

        let cd_pass_b = db_b
            .get_carddav_stored_password()
            .expect("query carddav password B");
        assert_eq!(cd_pass_b, "CARDDAV-SECRET-777");
        assert_eq!(db_b.list_emails().expect("list emails").len(), 1);

        // Now test REPLACE mode: configs replaced cleanly, secrets decryptable, local emails STILL intact!
        let replace_summary = db_b
            .import_config_backup_payload(&parsed, "replace", &meta.created_at, &meta.app_version)
            .expect("replace import on B");
        assert_eq!(replace_summary.mode, "replace");
        let acc_b_replaced = db_b
            .get_account_with_secret(Some("acc-a1"))
            .expect("query replaced account")
            .expect("replaced account uses backup id");
        assert_eq!(acc_b_replaced.auth_code, "AUTH-SECRET-ALICE-999");
        assert_eq!(acc_b_replaced.last_uid, 0);
        // Critical safeguard: historical emails must NEVER be wiped even in replace mode
        assert_eq!(db_b.list_emails().expect("emails preserved").len(), 1);

        drop(db_a);
        drop(db_b);
        let _ = fs::remove_dir_all(&dir_a);
        let _ = fs::remove_dir_all(&dir_b);
    }

    #[test]
    fn test_llm_profile_edit_and_delete_invariants() {
        let dir = make_temp_test_dir("llm-edit-delete");
        let db = Database::open_in_test_dir(dir.clone()).expect("open db");

        // 1. Create profile A (active) and profile B (active -> A becomes inactive)
        db.save_llm_profile(&LlmProfile {
            id: "llm-a".into(),
            name: "Model A".into(),
            base_url: "https://api.example-a.com/v1".into(),
            api_key: "sk-secret-a-orig".into(),
            has_api_key: true,
            model: "model-a-v1".into(),
            temperature: 0.3,
            active: true,
            api_format: Some("openai".into()),
            enable_translate: Some(true),
            enable_polish: Some(true),
        })
        .expect("save A");

        db.save_llm_profile(&LlmProfile {
            id: "llm-b".into(),
            name: "Model B".into(),
            base_url: "https://api.anthropic.com/v1".into(),
            api_key: "sk-ant-secret-b-orig".into(),
            has_api_key: true,
            model: "claude-sonnet-4-20250514".into(),
            temperature: 0.4,
            active: true,
            api_format: Some("anthropic".into()),
            enable_translate: Some(true),
            enable_polish: Some(false),
        })
        .expect("save B");

        // 2. Edit inactive profile A with empty api_key: must preserve secret & NOT steal active from B
        db.save_llm_profile(&LlmProfile {
            id: "llm-a".into(),
            name: "Model A Renamed".into(),
            base_url: "https://api.example-a.com/v2".into(),
            api_key: "".into(),
            has_api_key: true,
            model: "model-a-v2".into(),
            temperature: 0.5,
            active: false,
            api_format: Some("openai".into()),
            enable_translate: Some(true),
            enable_polish: Some(true),
        })
        .expect("edit A keeping secret");

        let (prof_a, key_a) = db
            .get_llm_profile_secret(Some("llm-a"))
            .expect("get A")
            .expect("A exists");
        assert_eq!(prof_a.name, "Model A Renamed");
        assert_eq!(prof_a.base_url, "https://api.example-a.com/v2");
        assert_eq!(prof_a.model, "model-a-v2");
        assert!(!prof_a.active);
        assert_eq!(key_a, "sk-secret-a-orig");

        let (prof_b, _) = db
            .get_llm_profile_secret(Some("llm-b"))
            .expect("get B")
            .expect("B exists");
        assert!(prof_b.active);

        // 3. Edit profile A with a brand-new api_key: must overwrite stored secret
        db.save_llm_profile(&LlmProfile {
            id: "llm-a".into(),
            name: "Model A Renamed".into(),
            base_url: "https://api.example-a.com/v2".into(),
            api_key: "sk-secret-a-rotated".into(),
            has_api_key: true,
            model: "model-a-v2".into(),
            temperature: 0.5,
            active: false,
            api_format: Some("openai".into()),
            enable_translate: Some(true),
            enable_polish: Some(true),
        })
        .expect("rotate A key");

        let (_, key_a_rotated) = db
            .get_llm_profile_secret(Some("llm-a"))
            .expect("get A rotated")
            .expect("A exists");
        assert_eq!(key_a_rotated, "sk-secret-a-rotated");

        // 4. Delete active profile B -> A must be automatically promoted to active = 1
        let next_active = db.delete_llm_profile("llm-b").expect("delete active B");
        assert_eq!(next_active.as_deref(), Some("llm-a"));

        let list_after_del_b = db.list_llm_profiles().expect("list after del B");
        assert_eq!(list_after_del_b.len(), 1);
        assert_eq!(list_after_del_b[0].id, "llm-a");
        assert!(list_after_del_b[0].active);
        assert!(list_after_del_b[0].has_api_key);
        assert!(list_after_del_b[0].api_key.is_empty());

        // 5. Delete last remaining profile A -> returns None and leaves table empty
        let after_all_deleted = db.delete_llm_profile("llm-a").expect("delete last A");
        assert_eq!(after_all_deleted, None);
        assert!(db.list_llm_profiles().expect("list empty").is_empty());

        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn test_email_summary_cache_upsert_and_lookup() {
        let dir = make_temp_test_dir("email-summary-cache");
        let db = Database::open_in_test_dir(dir.clone()).expect("open db");

        // 1. Missing cache key returns None cleanly
        assert!(db
            .get_email_summary("single:mail-100")
            .expect("lookup missing")
            .is_none());

        // 2. Save initial single-mail summary and read back
        let initial = EmailSummaryRecord {
            cache_key: "single:mail-100".into(),
            email_id: "mail-100".into(),
            scope: "single".into(),
            content_hash: "deadbeef".into(),
            conclusion: "客户已确认 V2 方案，可进入排期开发。".into(),
            action_items: vec![
                "整理接口联调清单并同步研发".into(),
                "确认测试环境账号权限".into(),
            ],
            deadline: Some("本周五 18:00 前".into()),
            provider_label: "AI · deepseek-chat".into(),
            updated_at: "2026-12-15T10:00:00Z".into(),
        };
        db.save_email_summary(&initial).expect("save initial summary");

        let loaded = db
            .get_email_summary("single:mail-100")
            .expect("lookup saved")
            .expect("summary exists");
        assert_eq!(loaded.cache_key, "single:mail-100");
        assert_eq!(loaded.email_id, "mail-100");
        assert_eq!(loaded.scope, "single");
        assert_eq!(loaded.content_hash, "deadbeef");
        assert_eq!(loaded.conclusion, initial.conclusion);
        assert_eq!(loaded.action_items, initial.action_items);
        assert_eq!(loaded.deadline.as_deref(), Some("本周五 18:00 前"));
        assert_eq!(loaded.provider_label, "AI · deepseek-chat");

        // 3. Upsert with new content_hash and empty deadline overwrites cleanly
        let refreshed = EmailSummaryRecord {
            cache_key: "single:mail-100".into(),
            email_id: "mail-100".into(),
            scope: "single".into(),
            content_hash: "cafebabe".into(),
            conclusion: "补充：法务已签字通过，直接安排上线。".into(),
            action_items: vec![],
            deadline: None,
            provider_label: "AI · gpt-4o-mini".into(),
            updated_at: "2026-12-15T11:30:00Z".into(),
        };
        db.save_email_summary(&refreshed).expect("upsert summary");

        let reloaded = db
            .get_email_summary("single:mail-100")
            .expect("lookup upserted")
            .expect("upserted exists");
        assert_eq!(reloaded.content_hash, "cafebabe");
        assert_eq!(reloaded.conclusion, refreshed.conclusion);
        assert!(reloaded.action_items.is_empty());
        assert_eq!(reloaded.deadline, None);
        assert_eq!(reloaded.provider_label, "AI · gpt-4o-mini");

        // 4. Thread-scoped summary coexists and permanent delete cleans up summaries for email_id
        let thread_rec = EmailSummaryRecord {
            cache_key: "thread:t-mail-100".into(),
            email_id: "mail-100".into(),
            scope: "thread".into(),
            content_hash: "11223344".into(),
            conclusion: "整串讨论最终定稿上线时间。".into(),
            action_items: vec!["发布变更公告".into()],
            deadline: Some("下周一 10:00".into()),
            provider_label: "AI · gpt-4o-mini".into(),
            updated_at: "2026-12-15T12:00:00Z".into(),
        };
        db.save_email_summary(&thread_rec).expect("save thread summary");
        assert!(db
            .get_email_summary("thread:t-mail-100")
            .expect("lookup thread summary")
            .is_some());

        db.delete_email("mail-100").expect("delete email");
        assert!(db
            .get_email_summary("single:mail-100")
            .expect("lookup after delete")
            .is_none());
        assert!(db
            .get_email_summary("thread:t-mail-100")
            .expect("lookup thread after delete")
            .is_none());

        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    fn make_test_batch_email(
        id: &str,
        account_id: &str,
        folder: &str,
        unread: bool,
        archived: bool,
        remote_uid: Option<u32>,
    ) -> EmailItem {
        EmailItem {
            id: id.to_string(),
            account_id: Some(account_id.to_string()),
            remote_uid,
            sender: "Tester".to_string(),
            email: "tester@example.com".to_string(),
            recipient: Some("me@example.com".to_string()),
            cc: None,
            avatar_img: None,
            initials: "T".to_string(),
            subject: format!("Subject {}", id),
            preview: "preview".to_string(),
            time: "10:00".to_string(),
            full_time: "2026-12-29 10:00".to_string(),
            timestamp_ms: 1_767_000_000_000,
            unread,
            starred: false,
            archived,
            folder: folder.to_string(),
            tag: String::new(),
            attachment: None,
            attachments: Vec::new(),
            paragraphs: vec!["body".to_string()],
            body_html: None,
            signoff: String::new(),
            message_id: Some(format!("{}@example.com", id)),
            in_reply_to: None,
            references: Vec::new(),
        }
    }

    #[test]
    fn mark_folder_all_read_local_respects_folder_and_account_scope() {
        let dir = make_temp_test_dir("batch-read");
        let db = match Database::open_in_test_dir(dir.clone()) {
            Ok(d) => d,
            Err(e) => panic!("open db failed: {}", e),
        };

        let m1 = make_test_batch_email("m-inbox-a1", "acc-1", "inbox", true, false, Some(101));
        let m2 = make_test_batch_email("m-inbox-a2", "acc-2", "inbox", true, false, Some(102));
        let m3 = make_test_batch_email("m-arch-a1", "acc-1", "inbox", true, true, Some(103));
        let m4 = make_test_batch_email(
            "m-custom-a1",
            "acc-1",
            "imap:acc-1:jenkins",
            true,
            false,
            Some(104),
        );
        for m in [&m1, &m2, &m3, &m4] {
            assert!(db.insert_email(m, m.message_id.as_deref()).is_ok());
        }

        // Scoped to acc-1 inbox: only m1 changes (m2 is acc-2, m3 is archived, m4 is custom folder)
        let changed_inbox = match db.mark_folder_all_read_local("inbox", Some("acc-1")) {
            Ok(n) => n,
            Err(e) => panic!("mark inbox read failed: {}", e),
        };
        assert_eq!(changed_inbox, 1);

        // Custom IMAP folder mark all read
        let changed_custom =
            match db.mark_folder_all_read_local("imap:acc-1:jenkins", Some("acc-1")) {
                Ok(n) => n,
                Err(e) => panic!("mark custom folder read failed: {}", e),
            };
        assert_eq!(changed_custom, 1);

        // Archive includes archived = 1 rows
        let changed_archive = match db.mark_folder_all_read_local("archive", Some("acc-1")) {
            Ok(n) => n,
            Err(e) => panic!("mark archive read failed: {}", e),
        };
        assert_eq!(changed_archive, 1);

        let all = match db.list_emails() {
            Ok(v) => v,
            Err(e) => panic!("list emails failed: {}", e),
        };
        let unread_ids: Vec<String> = all
            .iter()
            .filter(|e| e.unread)
            .map(|e| e.id.clone())
            .collect();
        assert_eq!(unread_ids, vec!["m-inbox-a2".to_string()]);

        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn batch_update_emails_local_covers_flags_tags_move_and_two_stage_delete() {
        let dir = make_temp_test_dir("batch-ops");
        let db = match Database::open_in_test_dir(dir.clone()) {
            Ok(d) => d,
            Err(e) => panic!("open db failed: {}", e),
        };

        let m1 = make_test_batch_email("b-1", "acc-1", "inbox", true, false, Some(201));
        let m2 = make_test_batch_email("b-2", "acc-1", "inbox", true, false, Some(202));
        let m3 = make_test_batch_email("b-3", "acc-1", "trash", false, false, Some(203));
        for m in [&m1, &m2, &m3] {
            assert!(db.insert_email(m, m.message_id.as_deref()).is_ok());
        }

        let ids_12 = vec!["b-1".to_string(), "b-2".to_string()];

        // Reject invalid action
        assert!(db
            .batch_update_emails_local(&ids_12, "drop_table", None)
            .is_err());

        // Remote refs before mutation
        let refs = match db.collect_email_remote_refs(&ids_12) {
            Ok(r) => r,
            Err(e) => panic!("collect refs failed: {}", e),
        };
        assert_eq!(refs.len(), 2);
        assert_eq!(refs[0].2, Some(("acc-1".to_string(), 201, "INBOX".to_string())));

        // Mark read + tag
        assert_eq!(
            db.batch_update_emails_local(&ids_12, "mark_read", None),
            Ok(2)
        );
        assert_eq!(
            db.batch_update_emails_local(&ids_12, "set_tag", Some("紧急")),
            Ok(2)
        );
        // Move b-1 to custom folder; archive b-2
        assert_eq!(
            db.batch_update_emails_local(&["b-1".to_string()], "move_folder", Some("imap:acc-1:Work")),
            Ok(1)
        );
        assert_eq!(
            db.batch_update_emails_local(&["b-2".to_string()], "archive", None),
            Ok(1)
        );

        // Soft delete b-1 (not in trash) and hard delete b-3 (already in trash)
        assert_eq!(
            db.batch_update_emails_local(&["b-1".to_string(), "b-3".to_string()], "delete", None),
            Ok(2)
        );

        let remaining = match db.list_emails() {
            Ok(v) => v,
            Err(e) => panic!("list emails failed: {}", e),
        };
        assert_eq!(remaining.len(), 2);

        let b1 = remaining.iter().find(|e| e.id == "b-1");
        assert!(b1.is_some());
        if let Some(item) = b1 {
            assert_eq!(item.folder, "trash");
            assert!(!item.unread);
            assert_eq!(item.tag, "紧急");
            assert!(item.remote_uid.is_none());
        }

        let b2 = remaining.iter().find(|e| e.id == "b-2");
        assert!(b2.is_some());
        if let Some(item) = b2 {
            assert_eq!(item.folder, "archive");
            assert!(item.archived);
            assert_eq!(item.tag, "紧急");
        }

        assert!(remaining.iter().all(|e| e.id != "b-3"));

        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rename_and_delete_custom_imap_folder_cascades_emails_and_filter_rules() {
        let dir = std::env::temp_dir().join(format!(
            "linenmail_folder_manage_test_{}",
            Uuid::new_v4()
        ));
        let db = match Database::open_in_test_dir(dir.clone()) {
            Ok(d) => d,
            Err(e) => panic!("open db failed: {}", e),
        };

        let old_raw = "&UXZO1mWHTvZZOQ-/OldBugs";
        let old_key = format!("imap:acc-1:{}", old_raw);
        let old_id = format!("acc-1:{}", old_raw);
        let custom_folder = ImapFolderItem {
            id: old_id.clone(),
            account_id: "acc-1".into(),
            account_email: "dev@example.com".into(),
            raw_name: old_raw.into(),
            display_name: "旧缺陷".into(),
            folder_key: old_key.clone(),
            delimiter: "/".into(),
            kind: "custom".into(),
            last_uid: 10,
            synced_at: Some("10:00:00".into()),
            email_count: 0,
            unread_count: 0,
        };
        let system_folder = ImapFolderItem {
            id: "acc-1:Sent".into(),
            account_id: "acc-1".into(),
            account_email: "dev@example.com".into(),
            raw_name: "Sent".into(),
            display_name: "已发送".into(),
            folder_key: "imap:acc-1:Sent".into(),
            delimiter: "/".into(),
            kind: "sent".into(),
            last_uid: 5,
            synced_at: None,
            email_count: 0,
            unread_count: 0,
        };
        assert!(db.upsert_single_imap_folder(&custom_folder).is_ok());
        assert!(db.upsert_single_imap_folder(&system_folder).is_ok());

        // Guard: system folders must reject rename & delete
        assert!(db
            .rename_imap_folder_local("acc-1:Sent", "MySent", "我的已发送")
            .is_err());
        assert!(db.delete_imap_folder_local("acc-1:Sent").is_err());

        // Seed an email and a filter rule pointing at the custom folder
        let mail = make_test_batch_email("fm-1", "acc-1", &old_key, true, false, Some(301));
        assert!(db.insert_email(&mail, mail.message_id.as_deref()).is_ok());

        let rule = FilterRuleItem {
            id: "rule-fm-1".into(),
            name: "缺陷自动归类".into(),
            condition: "主题包含 bug".into(),
            action: "移入 旧缺陷".into(),
            hits: 0,
            enabled: true,
            logic: Some("all".into()),
            conditions: None,
            has_attachment: None,
            action_tag: None,
            action_folder: Some(old_key.clone()),
            action_folder_name: Some("旧缺陷".into()),
            action_archive: Some(false),
            action_mark_read: Some(false),
            action_star: Some(false),
            notify_enabled: None,
            notify_color: None,
            notify_style: None,
        };
        assert!(db.save_filter_rule(&rule, false).is_ok());

        // Rename custom folder and verify emails + filter_rules migrated atomically
        let new_raw = "&UXZO1mWHTvZZOQ-/NewBugs";
        let renamed = match db.rename_imap_folder_local(&old_id, new_raw, "缺陷追踪") {
            Ok(f) => f,
            Err(e) => panic!("rename failed: {}", e),
        };
        let expected_new_key = format!("imap:acc-1:{}", new_raw);
        assert_eq!(renamed.id, format!("acc-1:{}", new_raw));
        assert_eq!(renamed.folder_key, expected_new_key);
        assert_eq!(renamed.display_name, "缺陷追踪");
        assert_eq!(renamed.email_count, 1);
        assert_eq!(renamed.unread_count, 1);

        let emails_after_rename = match db.list_emails() {
            Ok(v) => v,
            Err(e) => panic!("list emails failed: {}", e),
        };
        let moved_mail = emails_after_rename.iter().find(|e| e.id == "fm-1");
        assert!(moved_mail.is_some());
        if let Some(m) = moved_mail {
            assert_eq!(m.folder, expected_new_key);
        }

        let rules_after_rename = match db.list_filters() {
            Ok(v) => v,
            Err(e) => panic!("list filters failed: {}", e),
        };
        let updated_rule = rules_after_rename.iter().find(|r| r.id == "rule-fm-1");
        assert!(updated_rule.is_some());
        if let Some(r) = updated_rule {
            assert_eq!(r.action_folder.as_deref(), Some(expected_new_key.as_str()));
            assert_eq!(r.action_folder_name.as_deref(), Some("缺陷追踪"));
        }

        // Delete renamed folder and verify cleanup of folder, residual emails, and rule pointer
        assert!(db.delete_imap_folder_local(&renamed.id).is_ok());
        assert!(matches!(db.get_imap_folder(&renamed.id), Ok(None)));

        let emails_after_delete = match db.list_emails() {
            Ok(v) => v,
            Err(e) => panic!("list emails after delete failed: {}", e),
        };
        assert!(emails_after_delete.iter().all(|e| e.id != "fm-1"));

        let rules_after_delete = match db.list_filters() {
            Ok(v) => v,
            Err(e) => panic!("list filters after delete failed: {}", e),
        };
        let cleared_rule = rules_after_delete.iter().find(|r| r.id == "rule-fm-1");
        assert!(cleared_rule.is_some());
        if let Some(r) = cleared_rule {
            assert!(r.action_folder.is_none());
            assert!(r.action_folder_name.is_none());
        }

        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn user_profile_account_signatures_compat_backup_and_delete_cleanup() {
        // 1. Legacy JSON without accountSignatures must deserialize cleanly to an empty map
        let legacy_json = r#"{
            "name": "林墨",
            "initial": "林",
            "primaryEmail": "lin@example.com",
            "signature": "此致\n林墨",
            "undoSeconds": 5,
            "minimalReading": true,
            "enableShortcuts": true,
            "quietNightMode": false
        }"#;
        let parsed: UserProfile = match serde_json::from_str(legacy_json) {
            Ok(p) => p,
            Err(e) => panic!("legacy UserProfile deserialization failed: {}", e),
        };
        assert!(parsed.account_signatures.is_empty());
        assert_eq!(parsed.signature, "此致\n林墨");

        // 2. Persist per-account signatures and verify encrypted backup round-trip
        let dir = make_temp_test_dir("sig-test");
        let db = match Database::open_in_test_dir(dir.clone()) {
            Ok(d) => d,
            Err(e) => panic!("failed to open test db: {}", e),
        };

        let acc_work = AccountConfigInput {
            id: Some("acc-work".into()),
            email: "Work@Example.com".into(),
            badge_char: Some("W".into()),
            label: Some("工作邮箱".into()),
            provider: "custom".into(),
            imap_host: "imap.example.com".into(),
            imap_port: 993,
            smtp_host: "smtp.example.com".into(),
            smtp_port: 465,
            auth_code: "secret-work".into(),
            is_default: true,
        };
        let acc_personal = AccountConfigInput {
            id: Some("acc-personal".into()),
            email: "me@example.org".into(),
            badge_char: Some("M".into()),
            label: Some("个人邮箱".into()),
            provider: "custom".into(),
            imap_host: "imap.example.org".into(),
            imap_port: 993,
            smtp_host: "smtp.example.org".into(),
            smtp_port: 465,
            auth_code: "secret-me".into(),
            is_default: false,
        };
        assert!(db.save_account(&acc_work).is_ok());
        assert!(db.save_account(&acc_personal).is_ok());

        let mut profile = UserProfile {
            name: "林墨".into(),
            initial: "林".into(),
            primary_email: "work@example.com".into(),
            signature: "全局默认落款".into(),
            ..UserProfile::default()
        };
        profile.account_signatures.insert(
            "work@example.com".into(),
            "**林墨** · *工作落款*\n[官网](https://example.com)".into(),
        );
        profile.account_signatures.insert(
            "me@example.org".into(),
            "个人专属落款".into(),
        );
        assert!(db.set_kv("user_profile", &profile).is_ok());

        let (exported, _counts) = match db.export_config_backup_payload() {
            Ok(res) => res,
            Err(e) => panic!("export backup payload failed: {}", e),
        };
        let exported_json = match serde_json::to_string(&exported) {
            Ok(s) => s,
            Err(e) => panic!("serialize backup payload failed: {}", e),
        };
        let envelope = match encrypt_backup_envelope(
            &exported_json,
            "SigRoundTrip#2026",
            "2026-12-31T00:00:00Z",
            "1.3.0",
        ) {
            Ok(env) => env,
            Err(e) => panic!("encrypt backup envelope failed: {}", e),
        };
        let (decrypted_json, meta) = match decrypt_backup_envelope(&envelope, "SigRoundTrip#2026") {
            Ok(res) => res,
            Err(e) => panic!("decrypt backup envelope failed: {}", e),
        };
        let decoded_payload: ConfigBackupPayload = match serde_json::from_str(&decrypted_json) {
            Ok(p) => p,
            Err(e) => panic!("deserialize decrypted payload failed: {}", e),
        };

        // Import into a second fresh DB and verify round-trip preservation
        let dir2 = make_temp_test_dir("sig-test-restore");
        let db2 = match Database::open_in_test_dir(dir2.clone()) {
            Ok(d) => d,
            Err(e) => panic!("failed to open second test db: {}", e),
        };
        assert!(db2
            .import_config_backup_payload(
                &decoded_payload,
                "replace",
                &meta.created_at,
                &meta.app_version,
            )
            .is_ok());
        let restored_profile = match db2.get_user_profile() {
            Ok(p) => p,
            Err(e) => panic!("get_user_profile failed: {}", e),
        };
        assert_eq!(
            restored_profile
                .account_signatures
                .get("work@example.com")
                .map(String::as_str),
            Some("**林墨** · *工作落款*\n[官网](https://example.com)")
        );
        assert_eq!(
            restored_profile
                .account_signatures
                .get("me@example.org")
                .map(String::as_str),
            Some("个人专属落款")
        );

        // 3. Delete acc-work and verify its account signature is cleaned while acc-personal stays intact
        assert!(db.delete_account("acc-work").is_ok());
        let profile_after_delete = match db.get_user_profile() {
            Ok(p) => p,
            Err(e) => panic!("get_user_profile after delete failed: {}", e),
        };
        assert!(!profile_after_delete
            .account_signatures
            .contains_key("work@example.com"));
        assert!(!profile_after_delete
            .account_signatures
            .contains_key("acc-work"));
        assert_eq!(
            profile_after_delete
                .account_signatures
                .get("me@example.org")
                .map(String::as_str),
            Some("个人专属落款")
        );

        drop(db);
        drop(db2);
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&dir2);
    }
}

