use crate::db::{format_bytes, format_full_time, format_short_time, sanitize_filename, AccountSecretRecord, Database};
use crate::models::*;
use base64::{engine::general_purpose::{STANDARD as B64, STANDARD_NO_PAD as B64_NO_PAD}, Engine};
use chrono::Local;
use imap::types::Flag;
use lettre::message::{header::ContentType, Attachment, Mailbox, MultiPart, SinglePart};
use lettre::transport::smtp::authentication::Credentials;
use lettre::{Message, SmtpTransport, Transport};
use mail_parser::{MessageParser, MimeHeaders};
use rustls::pki_types::ServerName;
use rustls::{ClientConfig, ClientConnection, RootCertStore, StreamOwned};
use std::fs;
use std::io::{self, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};
use uuid::Uuid;

/// Wraps a rustls TLS stream to strip untagged `* ID (...)` lines during the post-login
/// RFC 2971 `ID` command. `imap` 2.4's `imap-proto` parser does not recognize `* ID (...)`
/// and aborts parsing before reading the tagged `a2 OK` line, leaving `a2` in the stream
/// buffer and causing the next command (`a3`) to panic with `left: b"a2", right: b"a3"`.
struct ImapIdFilteringStream {
    inner: StreamOwned<ClientConnection, TcpStream>,
    filter_id_response: Arc<AtomicBool>,
    pending: Vec<u8>,
    pending_pos: usize,
}

fn is_untagged_id_line(line: &[u8]) -> bool {
    let mut i = 0;
    while i < line.len() && (line[i] == b' ' || line[i] == b'\t') {
        i += 1;
    }
    if i >= line.len() || line[i] != b'*' {
        return false;
    }
    i += 1;
    while i < line.len() && (line[i] == b' ' || line[i] == b'\t') {
        i += 1;
    }
    if i + 2 > line.len() {
        return false;
    }
    let is_id = line[i].eq_ignore_ascii_case(&b'i') && line[i + 1].eq_ignore_ascii_case(&b'd');
    if !is_id {
        return false;
    }
    matches!(
        line.get(i + 2),
        None | Some(b' ') | Some(b'\t') | Some(b'(') | Some(b'\r') | Some(b'\n')
    )
}

impl Read for ImapIdFilteringStream {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }
        if self.pending_pos < self.pending.len() {
            let avail = self.pending.len() - self.pending_pos;
            let n = avail.min(buf.len());
            buf[..n].copy_from_slice(&self.pending[self.pending_pos..self.pending_pos + n]);
            self.pending_pos += n;
            if self.pending_pos >= self.pending.len() {
                self.pending.clear();
                self.pending_pos = 0;
            }
            return Ok(n);
        }

        if !self.filter_id_response.load(Ordering::SeqCst) {
            return self.inner.read(buf);
        }

        loop {
            let mut line = Vec::with_capacity(128);
            let mut byte = [0u8; 1];
            loop {
                match self.inner.read(&mut byte) {
                    Ok(0) => break,
                    Ok(_) => {
                        line.push(byte[0]);
                        if byte[0] == b'\n' || line.len() >= 65_536 {
                            break;
                        }
                    }
                    Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
                    Err(e) => {
                        self.filter_id_response.store(false, Ordering::SeqCst);
                        return Err(e);
                    }
                }
            }

            if line.is_empty() {
                self.filter_id_response.store(false, Ordering::SeqCst);
                return Ok(0);
            }

            if is_untagged_id_line(&line) {
                continue;
            }

            if !line.starts_with(b"*") {
                self.filter_id_response.store(false, Ordering::SeqCst);
            }

            let n = line.len().min(buf.len());
            buf[..n].copy_from_slice(&line[..n]);
            if n < line.len() {
                self.pending = line;
                self.pending_pos = n;
            }
            return Ok(n);
        }
    }
}

impl Write for ImapIdFilteringStream {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.inner.write(buf)
    }

    fn flush(&mut self) -> io::Result<()> {
        self.inner.flush()
    }
}

type ImapTlsStream = ImapIdFilteringStream;

fn imap_tls_config() -> Arc<ClientConfig> {
    static CONFIG: OnceLock<Arc<ClientConfig>> = OnceLock::new();
    Arc::clone(CONFIG.get_or_init(|| {
        let mut root_store = RootCertStore::empty();
        root_store.extend(webpki_roots::TLS_SERVER_ROOTS.iter().cloned());
        let cfg = ClientConfig::builder()
            .with_root_certificates(root_store)
            .with_no_client_auth();
        Arc::new(cfg)
    }))
}

fn connect_imap_tls(
    host: &str,
    port: u16,
) -> Result<(imap::Client<ImapTlsStream>, Arc<AtomicBool>), String> {
    connect_imap_tls_with_timeout(host, port, 30)
}

fn connect_imap_tls_with_timeout(
    host: &str,
    port: u16,
    io_timeout_secs: u64,
) -> Result<(imap::Client<ImapTlsStream>, Arc<AtomicBool>), String> {
    let addrs: Vec<_> = (host, port)
        .to_socket_addrs()
        .map_err(|e| format!("解析服务器 {} 失败: {}", host, e))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("未解析到服务器 {} 的网络地址", host));
    }
    let mut last_err = None;
    let mut tcp_opt = None;
    for addr in addrs {
        match TcpStream::connect_timeout(&addr, Duration::from_secs(15)) {
            Ok(stream) => {
                tcp_opt = Some(stream);
                break;
            }
            Err(e) => {
                last_err = Some(e);
            }
        }
    }
    let tcp = tcp_opt.ok_or_else(|| {
        format!(
            "无法连接 IMAP {}:{} ({})",
            host,
            port,
            last_err
                .map(|e| e.to_string())
                .unwrap_or_else(|| "连接超时".into())
        )
    })?;
    let timeout = Duration::from_secs(io_timeout_secs.max(15));
    let _ = tcp.set_read_timeout(Some(timeout));
    let _ = tcp.set_write_timeout(Some(timeout));

    let server_name = ServerName::try_from(host.to_string())
        .map_err(|_| format!("无效的 IMAP 服务器主机名: {}", host))?;
    let conn = ClientConnection::new(imap_tls_config(), server_name)
        .map_err(|e| format!("TLS 初始化失败: {}", e))?;
    let filter_id_response = Arc::new(AtomicBool::new(false));
    let tls_stream = ImapIdFilteringStream {
        inner: StreamOwned::new(conn, tcp),
        filter_id_response: Arc::clone(&filter_id_response),
        pending: Vec::new(),
        pending_pos: 0,
    };
    let mut client = imap::Client::new(tls_stream);
    client
        .read_greeting()
        .map_err(|e| format!("无法连接 IMAP {}:{} ({})", host, port, e))?;
    Ok((client, filter_id_response))
}

/// Connects via TLS, authenticates with IMAP LOGIN, and sends RFC 2971 IMAP ID.
/// NetEase mail servers (163.com / 126.com / yeah.net / 188.com) require an ID
/// command immediately after LOGIN before any SELECT/EXAMINE, otherwise they
/// reject with `NO SELECT Unsafe Login. Please contact kefu@188.com for help`.
fn login_imap_session(
    host: &str,
    port: u16,
    email: &str,
    auth_code: &str,
) -> Result<imap::Session<ImapTlsStream>, String> {
    login_imap_session_with_timeout(host, port, email, auth_code, 30)
}

fn login_imap_session_with_timeout(
    host: &str,
    port: u16,
    email: &str,
    auth_code: &str,
    io_timeout_secs: u64,
) -> Result<imap::Session<ImapTlsStream>, String> {
    let (client, filter_id_response) = connect_imap_tls_with_timeout(host, port, io_timeout_secs)?;
    let mut session = client
        .login(email, auth_code)
        .map_err(|(e, _)| format!("账户 {} IMAP 登录失败: {}", email, e))?;
    filter_id_response.store(true, Ordering::SeqCst);
    let _ = session.run_command_and_read_response(
        r#"ID ("name" "LinenMail" "version" "1.0.1" "vendor" "LinenMail" "support-email" "support@linenmail.cn")"#,
    );
    filter_id_response.store(false, Ordering::SeqCst);
    Ok(session)
}

pub fn test_connection_blocking(input: &TestConnectionInput) -> TestConnectionResult {
    let start = Instant::now();
    let email = input.email.trim();
    let auth = input.auth_code.trim();
    let imap_host = input.imap_host.trim();
    let smtp_host = input.smtp_host.trim();

    if email.is_empty() || auth.is_empty() || imap_host.is_empty() || smtp_host.is_empty() {
        return TestConnectionResult {
            success: false,
            imap_ok: false,
            smtp_ok: false,
            latency_ms: 0,
            message: "请完整填写邮箱地址、授权码以及 IMAP/SMTP 服务器地址".into(),
        };
    }

    // 1. Test IMAP TLS login + RFC 2971 ID + INBOX access
    let imap_res = (|| -> Result<(), String> {
        let mut session = login_imap_session(imap_host, input.imap_port, email, auth)
            .map_err(|e| format!("IMAP 认证失败，请核对邮箱授权码 ({})", e))?;
        session
            .select("INBOX")
            .map_err(|e| format!("IMAP 登录成功但打开收件箱失败 ({})", e))?;
        let _ = session.logout();
        Ok(())
    })();

    let imap_ok = imap_res.is_ok();
    if let Err(err) = imap_res {
        return TestConnectionResult {
            success: false,
            imap_ok: false,
            smtp_ok: false,
            latency_ms: start.elapsed().as_millis() as u64,
            message: err,
        };
    }

    // 2. Test SMTP TLS login
    let smtp_res = (|| -> Result<(), String> {
        let mailer = build_smtp_transport(smtp_host, input.smtp_port, email, auth)?;
        let ok = mailer
            .test_connection()
            .map_err(|e| format!("SMTP 认证失败，请检查端口与授权码 ({})", e))?;
        if !ok {
            return Err("SMTP 服务器拒绝连接".into());
        }
        Ok(())
    })();

    let latency_ms = start.elapsed().as_millis() as u64;
    match smtp_res {
        Ok(()) => TestConnectionResult {
            success: true,
            imap_ok,
            smtp_ok: true,
            latency_ms,
            message: format!("IMAP 与 SMTP 加密握手均已通过（{}ms）", latency_ms),
        },
        Err(err) => TestConnectionResult {
            success: false,
            imap_ok,
            smtp_ok: false,
            latency_ms,
            message: err,
        },
    }
}

fn build_smtp_transport(
    smtp_host: &str,
    smtp_port: u16,
    email: &str,
    auth_code: &str,
) -> Result<SmtpTransport, String> {
    let creds = Credentials::new(email.to_string(), auth_code.to_string());
    let builder = if smtp_port == 587 {
        SmtpTransport::starttls_relay(smtp_host)
            .map_err(|e| format!("SMTP STARTTLS 配置失败: {}", e))?
    } else {
        SmtpTransport::relay(smtp_host)
            .map_err(|e| format!("SMTP SSL/TLS 配置失败: {}", e))?
    };
    Ok(builder.port(smtp_port).credentials(creds).build())
}

#[derive(Debug, Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
#[allow(dead_code)]
pub struct SyncedMailNotification {
    pub email_id: String,
    pub account_id: Option<String>,
    pub sender: String,
    pub sender_email: String,
    pub initials: String,
    pub subject: String,
    pub preview: String,
    pub time_label: String,
    pub folder: String,
    pub tag: Option<String>,
    pub has_attachment: bool,
    pub rule_id: Option<String>,
    pub rule_name: Option<String>,
    pub notify_color: Option<String>,
    pub notify_style: Option<String>,
}

pub fn sync_account_blocking(
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
) -> Result<(usize, Vec<SyncedMailNotification>), String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok((0, vec![]));
    }

    let is_initial_sync = rec.last_uid == 0;

    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;

    // Discover all user-created & system IMAP folders on every sync
    let _ = discover_imap_folders_in_session(&mut session, db_mutex, rec);

    session
        .select("INBOX")
        .map_err(|e| format!("打开收件箱失败: {}", e))?;

    let uid_query = if !is_initial_sync {
        format!("UID {}:*", rec.last_uid + 1)
    } else {
        "ALL".to_string()
    };

    let mut uids: Vec<u32> = session
        .uid_search(&uid_query)
        .map_err(|e| format!("检索邮件 UID 失败: {}", e))?
        .into_iter()
        .filter(|&u| u > rec.last_uid)
        .collect();
    uids.sort_unstable();
    uids.dedup();

    // Preserve the server's true highest UID watermark before truncating initial sync
    // so an ancient migrated email with a huge UID will not trigger a false new-mail
    // arrival on the next incremental sync (it remains fetchable via load_older).
    let server_max_uid = uids.iter().copied().max().unwrap_or(rec.last_uid);

    // On initial sync, keep it snappy by pulling the truly newest 30 messages by INTERNALDATE
    if is_initial_sync && uids.len() > 30 {
        let uid_dates = fetch_uid_internal_dates_in_session(
            &mut session,
            &rec.account.id,
            "inbox",
            &uids,
            30,
        );
        let empty_existing = std::collections::HashSet::new();
        let (selected, _) = select_older_uids_by_time(
            &uids,
            &empty_existing,
            if uid_dates.is_empty() {
                None
            } else {
                Some(&uid_dates)
            },
            30,
        );
        uids = selected;
    }

    if uids.is_empty() {
        let _ = repair_stored_replacement_emails(&mut session, db_mutex, rec, "inbox");
        let now_str = Local::now().format("%H:%M:%S").to_string();
        if let Ok(db) = db_mutex.lock() {
            let _ = db.update_account_sync_cursor(&rec.account.id, rec.last_uid, &now_str);
        }
        let _ = session.logout();
        return Ok((0, vec![]));
    }

    // Never emit Windows desktop notifications during initial sync!
    let (fetched_count, max_uid, notifications) = fetch_and_store_uids(
        &mut session,
        db_mutex,
        rec,
        &uids,
        rec.last_uid,
        "inbox",
        !is_initial_sync,
    )?;

    let _ = repair_stored_replacement_emails(&mut session, db_mutex, rec, "inbox");

    let final_cursor_uid = if is_initial_sync {
        max_uid.max(server_max_uid)
    } else {
        max_uid
    };
    let now_str = Local::now().format("%H:%M:%S").to_string();
    if let Ok(db) = db_mutex.lock() {
        let _ = db.update_account_sync_cursor(&rec.account.id, final_cursor_uid, &now_str);
    }
    let _ = session.logout();
    Ok((fetched_count, notifications))
}

/// Returns true when a decoded IMAP mailbox name represents a provider-specific
/// virtual container node (e.g. QQ/Exmail "其他文件夹", Gmail "[Gmail]") rather than
/// a selectable user folder.
pub fn is_virtual_container_folder(
    decoded: &str,
    delimiter: &str,
    all_decoded: &[String],
) -> bool {
    let trimmed = decoded.trim();
    if trimmed.is_empty() {
        return true;
    }
    let lower = trimmed.to_lowercase();
    if matches!(
        lower.as_str(),
        "其他文件夹"
            | "我的文件夹"
            | "other folders"
            | "[gmail]"
            | "[google mail]"
            | "[qqmail]"
            | "[exmail]"
    ) {
        return true;
    }
    let clean_delim = if delimiter.is_empty() { "/" } else { delimiter };
    let prefix_lower = format!("{}{}", lower, clean_delim.to_lowercase());
    let has_children = all_decoded
        .iter()
        .any(|other| other.trim().to_lowercase().starts_with(&prefix_lower));
    if has_children && lower.starts_with('[') && lower.ends_with(']') {
        return true;
    }
    false
}

fn discover_imap_folders_in_session<T: std::io::Read + std::io::Write>(
    session: &mut imap::Session<T>,
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
) -> Result<Vec<ImapFolderItem>, String> {
    let mailboxes = session
        .list(Some(""), Some("*"))
        .map_err(|e| format!("获取邮箱文件夹列表失败: {}", e))?;

    let all_decoded: Vec<String> = mailboxes
        .iter()
        .map(|mbx| decode_imap_utf7(mbx.name()))
        .collect();

    let mut discovered: Vec<ImapFolderItem> = Vec::new();
    for (idx, mbx) in mailboxes.iter().enumerate() {
        if mbx
            .attributes()
            .iter()
            .any(|a| matches!(a, imap::types::NameAttribute::NoSelect))
        {
            continue;
        }
        let raw_name = mbx.name().to_string();
        if raw_name.trim().is_empty() || raw_name.eq_ignore_ascii_case("INBOX") {
            continue;
        }
        let delimiter = mbx.delimiter().map(|d| d.to_string()).unwrap_or_else(|| "/".into());
        let decoded = all_decoded
            .get(idx)
            .cloned()
            .unwrap_or_else(|| decode_imap_utf7(&raw_name));
        if is_virtual_container_folder(&decoded, &delimiter, &all_decoded) {
            continue;
        }
        let (kind, display_name) = classify_imap_folder(&raw_name, &decoded);

        let folder_id = format!("{}:{}", rec.account.id, raw_name);
        let folder_key = format!("imap:{}:{}", rec.account.id, raw_name);
        discovered.push(ImapFolderItem {
            id: folder_id,
            account_id: rec.account.id.clone(),
            account_email: rec.account.email.clone(),
            raw_name,
            display_name,
            folder_key,
            delimiter,
            kind,
            last_uid: 0,
            synced_at: None,
            email_count: 0,
            unread_count: 0,
        });
    }

    if let Ok(db) = db_mutex.lock() {
        let _ = db.replace_account_imap_folders(&rec.account.id, &discovered);
    }
    Ok(discovered)
}

pub fn refresh_imap_folders_blocking(
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
) -> Result<Vec<ImapFolderItem>, String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok(vec![]);
    }
    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;

    let res = discover_imap_folders_in_session(&mut session, db_mutex, rec);
    let _ = session.logout();
    res
}

/// Creates a new mailbox folder on the remote IMAP server (with Modified UTF-7 encoding for Chinese names)
/// and refreshes the local SQLite folder registry.
pub fn create_imap_folder_blocking(
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
    folder_name: &str,
) -> Result<ImapFolderItem, String> {
    let clean_name = folder_name.trim();
    if clean_name.is_empty() {
        return Err("文件夹名称不能为空".into());
    }
    if clean_name.contains('/') || clean_name.contains('\\') {
        return Err("文件夹名称不能包含斜杠 / 或 \\".into());
    }

    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Err("请先配置并连接邮箱账户后再创建文件夹".into());
    }

    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;

    // Inspect existing server hierarchy to match QQ/Exmail ("其他文件夹/") or INBOX prefix conventions
    let mut delimiter = "/".to_string();
    let mut uses_qq_root = false;
    let mut uses_inbox_prefix = false;
    if let Ok(mailboxes) = session.list(Some(""), Some("*")) {
        for mbx in mailboxes.iter() {
            if let Some(d) = mbx.delimiter() {
                if !d.is_empty() {
                    delimiter = d.to_string();
                }
            }
            let decoded = decode_imap_utf7(mbx.name());
            if decoded.starts_with("其他文件夹/") || decoded.starts_with("其他文件夹.") {
                uses_qq_root = true;
            } else if decoded.starts_with("INBOX.") || decoded.starts_with("INBOX/") {
                uses_inbox_prefix = true;
            }
        }
    }

    let encoded_leaf = encode_imap_utf7(clean_name);
    let mut candidates: Vec<String> = Vec::new();
    if uses_qq_root {
        candidates.push(format!("{}{}{}", encode_imap_utf7("其他文件夹"), delimiter, encoded_leaf));
        candidates.push(encoded_leaf.clone());
    } else if uses_inbox_prefix {
        candidates.push(format!("INBOX{}{}", delimiter, encoded_leaf));
        candidates.push(encoded_leaf.clone());
    } else {
        candidates.push(encoded_leaf.clone());
        candidates.push(format!("{}{}{}", encode_imap_utf7("其他文件夹"), delimiter, encoded_leaf));
        candidates.push(format!("INBOX{}{}", delimiter, encoded_leaf));
    }

    let mut created_raw: Option<String> = None;
    let mut last_err = String::new();
    for cand in &candidates {
        match session.create(cand) {
            Ok(()) => {
                created_raw = Some(cand.clone());
                break;
            }
            Err(e) => {
                last_err = format!("{}", e);
            }
        }
    }

    let raw_name = match created_raw {
        Some(r) => r,
        None => {
            let _ = session.logout();
            return Err(format!("服务器创建文件夹失败：{}", last_err));
        }
    };

    let discovered = discover_imap_folders_in_session(&mut session, db_mutex, rec).unwrap_or_default();
    let _ = session.logout();

    if let Some(found) = discovered
        .into_iter()
        .find(|f| f.raw_name == raw_name || f.display_name == clean_name)
    {
        return Ok(found);
    }

    // Fallback: insert immediately if remote LIST lags briefly behind CREATE
    let folder_id = format!("{}:{}", rec.account.id, raw_name);
    let folder_key = format!("imap:{}:{}", rec.account.id, raw_name);
    let fallback = ImapFolderItem {
        id: folder_id,
        account_id: rec.account.id.clone(),
        account_email: rec.account.email.clone(),
        raw_name,
        display_name: clean_name.to_string(),
        folder_key,
        delimiter,
        kind: "custom".into(),
        last_uid: 0,
        synced_at: None,
        email_count: 0,
        unread_count: 0,
    };
    if let Ok(db) = db_mutex.lock() {
        let _ = db.upsert_single_imap_folder(&fallback);
    }
    Ok(fallback)
}

/// Builds the new Modified UTF-7 IMAP mailbox path when renaming a folder leaf,
/// preserving any provider parent prefix (e.g. "&UXZO1mWHTvZZOQ-/").
pub fn build_renamed_raw_folder_name(
    old_raw_name: &str,
    delimiter: &str,
    new_leaf_name: &str,
) -> Result<String, String> {
    let clean_leaf = new_leaf_name.trim();
    if clean_leaf.is_empty() {
        return Err("新文件夹名称不能为空".into());
    }
    if clean_leaf.contains('/')
        || clean_leaf.contains('\\')
        || clean_leaf.contains('*')
        || clean_leaf.contains('%')
    {
        return Err("文件夹名称不能包含 /、\\、* 或 % 等特殊字符".into());
    }
    let encoded_leaf = encode_imap_utf7(clean_leaf);
    let sep = if delimiter.is_empty() { "/" } else { delimiter };
    if let Some(idx) = old_raw_name.rfind(sep) {
        let prefix = &old_raw_name[..idx + sep.len()];
        Ok(format!("{}{}", prefix, encoded_leaf))
    } else {
        Ok(encoded_leaf)
    }
}

/// Renames an existing custom IMAP mailbox on the remote server and returns the new raw mailbox name.
pub fn rename_imap_folder_blocking(
    rec: &AccountSecretRecord,
    old_raw_name: &str,
    delimiter: &str,
    new_leaf_name: &str,
) -> Result<String, String> {
    let new_raw_name = build_renamed_raw_folder_name(old_raw_name, delimiter, new_leaf_name)?;
    if new_raw_name == old_raw_name {
        return Err("新文件夹名称与当前名称相同".into());
    }
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Err("请先配置并连接邮箱账户后再重命名文件夹".into());
    }

    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    let res = session
        .rename(old_raw_name, &new_raw_name)
        .map_err(|e| format!("重命名服务器文件夹失败：{}", e));
    let _ = session.logout();
    res?;
    Ok(new_raw_name)
}

/// Deletes an existing custom IMAP mailbox on the remote server.
pub fn delete_imap_folder_blocking(
    rec: &AccountSecretRecord,
    raw_name: &str,
) -> Result<(), String> {
    let clean_raw = raw_name.trim();
    if clean_raw.is_empty() || clean_raw.eq_ignore_ascii_case("INBOX") {
        return Err("不允许删除系统收件箱".into());
    }
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Err("请先配置并连接邮箱账户后再删除文件夹".into());
    }

    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    let res = session
        .delete(clean_raw)
        .map_err(|e| format!("删除服务器文件夹失败（请先清空该文件夹内邮件或检查权限）：{}", e));
    let _ = session.logout();
    res
}

/// Moves an email between IMAP mailboxes using RFC 3501 UID COPY + STORE \Deleted + EXPUNGE.
pub fn move_email_to_folder_blocking(
    rec: &AccountSecretRecord,
    source_mailbox: &str,
    uid: u32,
    target_mailbox: &str,
) -> Result<(), String> {
    if source_mailbox.eq_ignore_ascii_case(target_mailbox) {
        return Ok(());
    }
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok(());
    }

    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;

    session
        .select(source_mailbox)
        .map_err(|e| format!("打开源文件夹失败: {}", e))?;

    let uid_str = uid.to_string();
    session
        .uid_copy(&uid_str, target_mailbox)
        .map_err(|e| format!("复制邮件到目标文件夹失败: {}", e))?;
    let _ = session.uid_store(&uid_str, "+FLAGS.SILENT (\\Deleted)");
    let _ = session.expunge();
    let _ = session.logout();
    Ok(())
}

/// Moves multiple emails into a target IMAP folder in a single TLS IMAP session, grouped by source mailbox.
pub fn move_emails_to_folder_batch_blocking(
    rec: &AccountSecretRecord,
    items: &[(u32, String)],
    target_mailbox: &str,
) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok(());
    }

    let mut by_source: std::collections::HashMap<&str, Vec<u32>> = std::collections::HashMap::new();
    for (uid, src) in items {
        if !src.eq_ignore_ascii_case(target_mailbox) {
            by_source.entry(src.as_str()).or_default().push(*uid);
        }
    }
    if by_source.is_empty() {
        return Ok(());
    }

    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;

    for (src_mbx, uids) in by_source {
        if session.select(src_mbx).is_err() {
            continue;
        }
        for chunk in uids.chunks(50) {
            let uid_set = chunk
                .iter()
                .map(|u| u.to_string())
                .collect::<Vec<_>>()
                .join(",");
            if session.uid_copy(&uid_set, target_mailbox).is_ok() {
                let _ = session.uid_store(&uid_set, "+FLAGS.SILENT (\\Deleted)");
            }
        }
        let _ = session.expunge();
    }

    let _ = session.logout();
    Ok(())
}

/// Silently syncs one user-created or remote IMAP folder (latest 30 on first open, incremental afterwards).
pub fn sync_imap_folder_blocking(
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
    folder: &ImapFolderItem,
) -> Result<usize, String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok(0);
    }

    let is_initial = folder.last_uid == 0;

    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;

    session
        .select(&folder.raw_name)
        .map_err(|e| format!("打开文件夹「{}」失败: {}", folder.display_name, e))?;

    let uid_query = if !is_initial {
        format!("UID {}:*", folder.last_uid + 1)
    } else {
        "ALL".to_string()
    };

    let mut uids: Vec<u32> = session
        .uid_search(&uid_query)
        .map_err(|e| format!("检索文件夹邮件 UID 失败: {}", e))?
        .into_iter()
        .filter(|&u| u > folder.last_uid)
        .collect();
    uids.sort_unstable();
    uids.dedup();

    let server_max_uid = uids.iter().copied().max().unwrap_or(folder.last_uid);

    if is_initial && uids.len() > 30 {
        let uid_dates = fetch_uid_internal_dates_in_session(
            &mut session,
            &rec.account.id,
            &folder.folder_key,
            &uids,
            30,
        );
        let empty_existing = std::collections::HashSet::new();
        let (selected, _) = select_older_uids_by_time(
            &uids,
            &empty_existing,
            if uid_dates.is_empty() {
                None
            } else {
                Some(&uid_dates)
            },
            30,
        );
        uids = selected;
    }

    let now_str = Local::now().format("%H:%M:%S").to_string();
    if uids.is_empty() {
        let _ = repair_stored_replacement_emails(&mut session, db_mutex, rec, &folder.folder_key);
        if let Ok(db) = db_mutex.lock() {
            let _ = db.update_imap_folder_cursor(&folder.id, folder.last_uid, &now_str);
        }
        let _ = session.logout();
        return Ok(0);
    }

    let (fetched_count, max_uid, _notifs) = fetch_and_store_uids(
        &mut session,
        db_mutex,
        rec,
        &uids,
        folder.last_uid,
        &folder.folder_key,
        false,
    )?;

    let _ = repair_stored_replacement_emails(&mut session, db_mutex, rec, &folder.folder_key);

    let final_cursor_uid = if is_initial {
        max_uid.max(server_max_uid)
    } else {
        max_uid
    };
    if let Ok(db) = db_mutex.lock() {
        let _ = db.update_imap_folder_cursor(&folder.id, final_cursor_uid, &now_str);
    }
    let _ = session.logout();
    Ok(fetched_count)
}

/// Silently re-fetches previously synced emails that contain U+FFFD replacement chars
/// (caused by legacy GBK/GB2312 headers or CESU-8 emojis from Chinese enterprise mailers)
/// and updates their subject, sender, preview, paragraphs, and HTML in place.
fn repair_stored_replacement_emails<T: std::io::Read + std::io::Write>(
    session: &mut imap::Session<T>,
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
    folder_key: &str,
) -> usize {
    let candidates = {
        let Ok(db) = db_mutex.lock() else {
            return 0;
        };
        db.list_unrepaired_replacement_emails(&rec.account.id, folder_key)
    };
    if candidates.is_empty() {
        return 0;
    }

    let uid_to_id: std::collections::HashMap<u32, String> = candidates
        .iter()
        .map(|(id, uid)| (*uid, id.clone()))
        .collect();
    let uid_set = candidates
        .iter()
        .map(|(_, u)| u.to_string())
        .collect::<Vec<_>>()
        .join(",");
    let attempted_ids: Vec<String> = candidates.iter().map(|(id, _)| id.clone()).collect();

    let mut repaired_count = 0usize;
    if let Ok(fetches) = session.uid_fetch(&uid_set, "(UID BODY.PEEK[])") {
        let parser = MessageParser::default();
        for fetch in fetches.iter() {
            let (Some(uid), Some(raw)) = (fetch.uid, fetch.body()) else {
                continue;
            };
            let Some(email_id) = uid_to_id.get(&uid) else {
                continue;
            };
            let repaired_raw = repair_raw_mime_cesu8(raw);
            let Some(parsed) = parser.parse(&*repaired_raw) else {
                continue;
            };

            let sender_opt = parsed.from().and_then(|a| a.first()).and_then(|addr| {
                addr.name()
                    .map(|n| decode_html_entities(n.trim()))
                    .filter(|n| !n.is_empty())
            });

            let subject = parsed
                .subject()
                .map(|s| decode_html_entities(s.trim()))
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| "（无主题）".into());
            let plain_body = extract_clean_body_text(&parsed);
            let mut paragraphs: Vec<String> = plain_body
                .lines()
                .map(|l| l.trim())
                .filter(|l| !l.is_empty())
                .map(|l| l.to_string())
                .collect();
            if paragraphs.is_empty() {
                paragraphs.push("（此邮件暂无纯文本正文）".into());
            }
            let preview: String = paragraphs
                .first()
                .cloned()
                .unwrap_or_default()
                .chars()
                .take(80)
                .collect();

            let body_html = extract_clean_body_html(&parsed);
            if let Ok(db) = db_mutex.lock() {
                if db
                    .update_email_repaired_content(
                        email_id,
                        sender_opt.as_deref(),
                        &subject,
                        &preview,
                        &paragraphs,
                    )
                    .is_ok()
                {
                    if let Some(html) = body_html.as_deref() {
                        let _ = db.update_email_html(email_id, html);
                    }
                    repaired_count += 1;
                }
            }
        }
    }

    if let Ok(db) = db_mutex.lock() {
        db.mark_replacement_emails_attempted(&attempted_ids);
    }
    repaired_count
}

const UID_DATE_CACHE_TTL: Duration = Duration::from_secs(15 * 60);
const SMALL_MAILBOX_DATE_SCAN_LIMIT: usize = 8_000;
const LARGE_MAILBOX_NON_MONOTONIC_SCAN_LIMIT: usize = 20_000;
const MIN_VALID_EMAIL_TS_MS: i64 = 631_152_000_000; // 1990-01-01T00:00:00Z
const MAX_FUTURE_EMAIL_SKEW_MS: i64 = 7 * 86_400_000; // +7 days

struct CachedUidDates {
    updated_at: Instant,
    dates: std::collections::HashMap<u32, i64>,
    is_monotonic: Option<bool>,
}

static UID_DATE_CACHE: OnceLock<
    Mutex<std::collections::HashMap<(String, String), CachedUidDates>>,
> = OnceLock::new();

fn uid_date_cache() -> &'static Mutex<std::collections::HashMap<(String, String), CachedUidDates>> {
    UID_DATE_CACHE.get_or_init(|| Mutex::new(std::collections::HashMap::new()))
}

/// Compresses a slice of IMAP UIDs into an RFC 3501 sequence set string
/// (e.g. `[1, 2, 3, 5, 7, 8, 9]` -> `"1:3,5,7:9"`). Filters out `0`, sorts and deduplicates.
pub fn compress_uid_sequence_set(sorted_uids: &[u32]) -> String {
    let mut uids: Vec<u32> = sorted_uids.iter().copied().filter(|&u| u > 0).collect();
    uids.sort_unstable();
    uids.dedup();
    if uids.is_empty() {
        return String::new();
    }
    compress_sorted_unique_uids_to_tokens(&uids).join(",")
}

fn compress_sorted_unique_uids_to_tokens(uids: &[u32]) -> Vec<String> {
    if uids.is_empty() {
        return Vec::new();
    }
    let mut parts: Vec<String> = Vec::new();
    let mut start = uids[0];
    let mut prev = uids[0];
    for &u in &uids[1..] {
        if prev.checked_add(1) == Some(u) {
            prev = u;
        } else {
            if start == prev {
                parts.push(start.to_string());
            } else {
                parts.push(format!("{}:{}", start, prev));
            }
            start = u;
            prev = u;
        }
    }
    if start == prev {
        parts.push(start.to_string());
    } else {
        parts.push(format!("{}:{}", start, prev));
    }
    parts
}

/// Splits UIDs into safe RFC 3501 compressed sequence-set chunks bounded by both
/// maximum UID count per IMAP round-trip and maximum command string length.
pub fn chunk_uid_sequence_sets(
    sorted_uids: &[u32],
    max_uids_per_chunk: usize,
    max_str_len: usize,
) -> Vec<String> {
    let mut uids: Vec<u32> = sorted_uids.iter().copied().filter(|&u| u > 0).collect();
    uids.sort_unstable();
    uids.dedup();
    if uids.is_empty() {
        return Vec::new();
    }

    let max_uids = max_uids_per_chunk.max(1);
    let mut chunks: Vec<String> = Vec::new();

    for uid_slice in uids.chunks(max_uids) {
        let tokens = compress_sorted_unique_uids_to_tokens(uid_slice);
        let mut current = String::new();
        for token in tokens {
            if current.is_empty() {
                current = token;
            } else if current.len() + 1 + token.len() <= max_str_len {
                current.push(',');
                current.push_str(&token);
            } else {
                chunks.push(std::mem::take(&mut current));
                current = token;
            }
        }
        if !current.is_empty() {
            chunks.push(current);
        }
    }

    chunks
}

fn sample_uids_for_monotonic_check(sorted_uids: &[u32]) -> Vec<u32> {
    let len = sorted_uids.len();
    if len <= 24 {
        return sorted_uids.to_vec();
    }
    let mut samples: Vec<u32> = Vec::with_capacity(24);
    samples.extend_from_slice(&sorted_uids[..6]);
    let mid_span = len.saturating_sub(12);
    for i in 0..12 {
        let idx = 6 + (mid_span.saturating_mul(i + 1)) / 13;
        if let Some(&uid) = sorted_uids.get(idx) {
            samples.push(uid);
        }
    }
    samples.extend_from_slice(&sorted_uids[len - 6..]);
    samples.sort_unstable();
    samples.dedup();
    samples
}

fn is_sampled_dates_monotonic(
    sample_uids: &[u32],
    dates: &std::collections::HashMap<u32, i64>,
) -> bool {
    let mut ordered_dates: Vec<i64> = Vec::with_capacity(sample_uids.len());
    for uid in sample_uids {
        if let Some(&ms) = dates.get(uid) {
            ordered_dates.push(ms);
        }
    }
    if ordered_dates.len() < 2 {
        return false;
    }
    let total_pairs = ordered_dates.len() - 1;
    let mut monotonic_pairs = 0usize;
    for pair in ordered_dates.windows(2) {
        if pair[0] <= pair[1].saturating_add(86_400_000) {
            monotonic_pairs += 1;
        }
    }
    monotonic_pairs.saturating_mul(10) >= total_pairs.saturating_mul(9)
}

fn fetch_internal_dates_chunks<T: std::io::Read + std::io::Write>(
    session: &mut imap::Session<T>,
    uids: &[u32],
    out: &mut std::collections::HashMap<u32, i64>,
) {
    if uids.is_empty() {
        return;
    }
    let chunks = chunk_uid_sequence_sets(uids, 500, 3500);
    for seq_set in chunks {
        if seq_set.is_empty() {
            continue;
        }
        match session.uid_fetch(&seq_set, "(UID INTERNALDATE)") {
            Ok(fetches) => {
                for fetch in fetches.iter() {
                    if let (Some(uid), Some(dt)) = (fetch.uid, fetch.internal_date()) {
                        out.insert(uid, dt.timestamp_millis());
                    }
                }
            }
            Err(err) => {
                eprintln!(
                    "[LinenMail] UID FETCH (UID INTERNALDATE) 降级跳过分片: {}",
                    err
                );
                break;
            }
        }
    }
}

/// Fetches server `INTERNALDATE` timestamps (in epoch ms) for `target_uids` with a
/// 15-minute process-level cache so repeated history pagination hits memory with 0 extra I/O.
/// Gracefully degrades to partial/empty map on servers that reject `(UID INTERNALDATE)`.
fn fetch_uid_internal_dates_in_session<T: std::io::Read + std::io::Write>(
    session: &mut imap::Session<T>,
    account_id: &str,
    folder_key: &str,
    target_uids: &[u32],
    limit: usize,
) -> std::collections::HashMap<u32, i64> {
    let mut sorted_targets: Vec<u32> = target_uids.iter().copied().filter(|&u| u > 0).collect();
    sorted_targets.sort_unstable();
    sorted_targets.dedup();
    if sorted_targets.is_empty() {
        return std::collections::HashMap::new();
    }

    let cache_key = (account_id.to_string(), folder_key.to_string());
    let mut result: std::collections::HashMap<u32, i64> = std::collections::HashMap::new();
    let mut uncached: Vec<u32> = Vec::new();
    let mut cached_monotonic: Option<bool> = None;

    {
        let mut guard = uid_date_cache()
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        let is_valid = guard
            .get(&cache_key)
            .map(|entry| entry.updated_at.elapsed() < UID_DATE_CACHE_TTL)
            .unwrap_or(false);
        if !is_valid {
            guard.remove(&cache_key);
            uncached = sorted_targets.clone();
        } else if let Some(entry) = guard.get(&cache_key) {
            cached_monotonic = entry.is_monotonic;
            for &uid in &sorted_targets {
                if let Some(&ms) = entry.dates.get(&uid) {
                    result.insert(uid, ms);
                } else {
                    uncached.push(uid);
                }
            }
        }
    }

    if uncached.is_empty() {
        return result;
    }

    let mut newly_fetched: std::collections::HashMap<u32, i64> = std::collections::HashMap::new();
    let mut detected_monotonic = cached_monotonic;

    if uncached.len() <= SMALL_MAILBOX_DATE_SCAN_LIMIT {
        fetch_internal_dates_chunks(session, &uncached, &mut newly_fetched);
    } else {
        match cached_monotonic {
            Some(true) => {
                // Already verified monotonic within TTL: skip network if tail window is warm.
                let tail_needed = limit.max(200).min(sorted_targets.len());
                let tail_start = sorted_targets.len().saturating_sub(tail_needed);
                let tail_warm = sorted_targets[tail_start..]
                    .iter()
                    .all(|u| result.contains_key(u));
                if !tail_warm {
                    let tail_count = limit.saturating_mul(5).max(1000).min(uncached.len());
                    let fetch_start = uncached.len().saturating_sub(tail_count);
                    fetch_internal_dates_chunks(session, &uncached[fetch_start..], &mut newly_fetched);
                }
            }
            Some(false) => {
                // Already scanned up to 20k on non-monotonic huge mailbox; reuse cached entries until depleted.
                if result.len() < limit {
                    let scan_start = uncached
                        .len()
                        .saturating_sub(LARGE_MAILBOX_NON_MONOTONIC_SCAN_LIMIT);
                    fetch_internal_dates_chunks(session, &uncached[scan_start..], &mut newly_fetched);
                }
            }
            None => {
                let sample_uids = sample_uids_for_monotonic_check(&uncached);
                fetch_internal_dates_chunks(session, &sample_uids, &mut newly_fetched);
                if !newly_fetched.is_empty() {
                    let monotonic = is_sampled_dates_monotonic(&sample_uids, &newly_fetched);
                    detected_monotonic = Some(monotonic);
                    if monotonic {
                        let tail_count = limit.saturating_mul(5).max(1000).min(uncached.len());
                        let fetch_start = uncached.len().saturating_sub(tail_count);
                        let tail_uids: Vec<u32> = uncached[fetch_start..]
                            .iter()
                            .copied()
                            .filter(|u| !newly_fetched.contains_key(u))
                            .collect();
                        fetch_internal_dates_chunks(session, &tail_uids, &mut newly_fetched);
                    } else {
                        let scan_start = uncached
                            .len()
                            .saturating_sub(LARGE_MAILBOX_NON_MONOTONIC_SCAN_LIMIT);
                        let scan_uids: Vec<u32> = uncached[scan_start..]
                            .iter()
                            .copied()
                            .filter(|u| !newly_fetched.contains_key(u))
                            .collect();
                        fetch_internal_dates_chunks(session, &scan_uids, &mut newly_fetched);
                    }
                }
            }
        }
    }

    if !newly_fetched.is_empty() || detected_monotonic != cached_monotonic {
        for (&uid, &ms) in &newly_fetched {
            result.insert(uid, ms);
        }
        let mut guard = uid_date_cache()
            .lock()
            .unwrap_or_else(|e| e.into_inner());
        guard.retain(|_, v| v.updated_at.elapsed() < UID_DATE_CACHE_TTL);
        let entry = guard.entry(cache_key).or_insert_with(|| CachedUidDates {
            updated_at: Instant::now(),
            dates: std::collections::HashMap::new(),
            is_monotonic: detected_monotonic,
        });
        entry.updated_at = Instant::now();
        entry.dates.extend(newly_fetched);
        if detected_monotonic.is_some() {
            entry.is_monotonic = detected_monotonic;
        }
    }

    result
}

/// Resolves an authoritative email timestamp in epoch milliseconds.
/// Prefers a valid RFC 5322 `Date` header within `[1990-01-01, now + 7d]`, falls back to
/// the server's `INTERNALDATE` within the same valid range, and finally falls back to `now`.
pub fn resolve_email_timestamp_ms(
    parsed_date_secs: Option<i64>,
    internal_date_ms: Option<i64>,
) -> i64 {
    let now_ms = Local::now().timestamp_millis();
    let max_valid_ts_ms = now_ms.saturating_add(MAX_FUTURE_EMAIL_SKEW_MS);

    if let Some(secs) = parsed_date_secs {
        if let Some(ms) = secs.checked_mul(1000) {
            if (MIN_VALID_EMAIL_TS_MS..=max_valid_ts_ms).contains(&ms) {
                return ms;
            }
        }
    }

    if let Some(ms) = internal_date_ms {
        if (MIN_VALID_EMAIL_TS_MS..=max_valid_ts_ms).contains(&ms) {
            return ms;
        }
    }

    now_ms
}

/// Pure helper selecting the next batch of unsynced historical UIDs strictly ordered by
/// server receive time `(internal_date DESC, uid DESC)` (falling back to `uid DESC` when
/// timestamps are unavailable). Computes full local set difference with zero `MIN(remote_uid)`
/// truncation so ancient outlier UIDs never cause middle years to be skipped.
pub fn select_older_uids_by_time(
    server_uids: &[u32],
    existing_uids: &std::collections::HashSet<u32>,
    uid_dates_ms: Option<&std::collections::HashMap<u32, i64>>,
    limit: usize,
) -> (Vec<u32>, usize) {
    if limit == 0 {
        return (Vec::new(), 0);
    }
    let mut missing: Vec<u32> = server_uids
        .iter()
        .copied()
        .filter(|&u| u > 0 && !existing_uids.contains(&u))
        .collect();
    missing.sort_unstable();
    missing.dedup();

    let total_missing = missing.len();
    if total_missing == 0 {
        return (Vec::new(), 0);
    }

    let active_dates = uid_dates_ms.filter(|map| {
        !map.is_empty() && missing.iter().any(|u| map.contains_key(u))
    });

    if let Some(map) = active_dates {
        missing.sort_unstable_by(|a, b| {
            let da = map.get(a).copied().unwrap_or(i64::MIN);
            let db = map.get(b).copied().unwrap_or(i64::MIN);
            db.cmp(&da).then_with(|| b.cmp(a))
        });
    } else {
        missing.reverse();
    }

    missing.truncate(limit);
    let remaining_after_batch = total_missing.saturating_sub(missing.len());
    (missing, remaining_after_batch)
}

/// Backwards-compatible wrapper around `select_older_uids_by_time` without timestamps.
/// No longer truncates by `oldest_local_uid` so middle gaps are never skipped.
pub fn select_older_uids_batch(
    server_uids: &[u32],
    existing_uids: &std::collections::HashSet<u32>,
    _oldest_local_uid: Option<u32>,
    limit: usize,
) -> (Vec<u32>, usize) {
    select_older_uids_by_time(server_uids, existing_uids, None, limit)
}

fn prepare_header_bytes_for_parser(raw_header: &[u8]) -> Vec<u8> {
    let repaired = repair_raw_mime_cesu8(raw_header);
    let mut buf = repaired.into_owned();
    if !buf.ends_with(b"\r\n\r\n") && !buf.ends_with(b"\n\n") {
        if buf.ends_with(b"\r\n") {
            buf.extend_from_slice(b"\r\n");
        } else if buf.ends_with(b"\n") {
            buf.push(b'\n');
        } else {
            buf.extend_from_slice(b"\r\n\r\n");
        }
    }
    buf
}

fn header_indicates_attachment(header_bytes: &[u8]) -> bool {
    let lower = String::from_utf8_lossy(header_bytes).to_ascii_lowercase();
    lower.contains("multipart/mixed")
        || lower.contains("multipart/related")
        || lower.contains("content-disposition: attachment")
}

/// Silently loads one batch of older historical emails for this account & folder using
/// `UID SEARCH ALL` (with `UID 1:*` and `UID 1:N` fallback), cached server `INTERNALDATE`
/// chronological sorting (`(internal_date DESC, uid DESC)`), full local UID set-difference
/// pagination, and fast 50-mail header-only (`BODY.PEEK[HEADER]`) chunked indexing. Full bodies
/// and attachments are hydrated on-demand when an email is opened. Never triggers notifications.
pub fn load_older_emails_blocking(
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
    batch_size: usize,
    folder_key: &str,
    mailbox_name: &str,
) -> Result<(usize, bool, usize), String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok((0, false, 0));
    }

    let (oldest_uid, existing_uids) = {
        let db = db_mutex.lock().map_err(|_| "数据库锁异常".to_string())?;
        let oldest = db.get_oldest_remote_uid(&rec.account.id, folder_key);
        let existing = db.list_remote_uids_for_folder(&rec.account.id, folder_key)?;
        (oldest, existing)
    };

    let mut session = login_imap_session_with_timeout(host, port, &rec.account.email, &rec.auth_code, 50)?;

    session
        .select(mailbox_name)
        .map_err(|e| format!("打开文件夹失败: {}", e))?;

    let server_uids: Vec<u32> = match session.uid_search("ALL") {
        Ok(set) => set.into_iter().collect(),
        Err(all_err) => match session.uid_search("UID 1:*") {
            Ok(set) => set.into_iter().collect(),
            Err(star_err) => {
                if let Some(min_u) = oldest_uid.filter(|&u| u > 1) {
                    let range_query = format!("UID 1:{}", min_u - 1);
                    session
                        .uid_search(&range_query)
                        .map_err(|e| {
                            format!(
                                "检索历史邮件 UID 失败: {} (UID 1:*: {}, ALL: {})",
                                e, star_err, all_err
                            )
                        })?
                        .into_iter()
                        .collect()
                } else {
                    let _ = session.logout();
                    return Err(format!(
                        "检索历史邮件 UID 失败: {} (ALL: {})",
                        star_err, all_err
                    ));
                }
            }
        },
    };

    let mut missing_uids: Vec<u32> = server_uids
        .iter()
        .copied()
        .filter(|&u| u > 0 && !existing_uids.contains(&u))
        .collect();
    missing_uids.sort_unstable();
    missing_uids.dedup();

    if missing_uids.is_empty() {
        let _ = session.logout();
        return Ok((0, false, 0));
    }

    let limit = batch_size.clamp(10, 200);
    let uid_dates = fetch_uid_internal_dates_in_session(
        &mut session,
        &rec.account.id,
        folder_key,
        &missing_uids,
        limit,
    );
    let (batch_uids, remaining_after_batch) = select_older_uids_by_time(
        &server_uids,
        &existing_uids,
        if uid_dates.is_empty() {
            None
        } else {
            Some(&uid_dates)
        },
        limit,
    );

    if batch_uids.is_empty() {
        let _ = session.logout();
        return Ok((0, false, 0));
    }

    // Fetch & persist header-only metadata in 50-mail chunks (~75 KB/chunk) for 10-30x speed.
    let mut total_fetched = 0usize;
    for chunk in batch_uids.chunks(50) {
        match fetch_and_store_headers_uids(&mut session, db_mutex, rec, chunk, folder_key) {
            Ok(fetched) => {
                total_fetched += fetched;
            }
            Err(err) => {
                let _ = session.logout();
                if total_fetched > 0 {
                    let unretrieved = batch_uids.len().saturating_sub(total_fetched);
                    let remaining_est = remaining_after_batch.saturating_add(unretrieved);
                    return Ok((total_fetched, true, remaining_est));
                }
                return Err(err);
            }
        }
    }

    let _ = session.logout();
    Ok((total_fetched, remaining_after_batch > 0, remaining_after_batch))
}

/// Unhydrated header-only emails must never be moved across IMAP folders before full body
/// hydration, otherwise `remote_uid` would be cleared and on-demand body loading would break.
fn sanitize_header_only_rule_folder(mail: &mut EmailItem, original_folder_key: &str) {
    if mail.folder != original_folder_key && mail.folder.starts_with("imap:") {
        mail.folder = original_folder_key.to_string();
    }
}

fn fetch_and_store_headers_uids<T: std::io::Read + std::io::Write>(
    session: &mut imap::Session<T>,
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
    uids: &[u32],
    folder_key: &str,
) -> Result<usize, String> {
    let uid_set = compress_uid_sequence_set(uids);
    if uid_set.is_empty() {
        return Ok(0);
    }

    let fetches = session
        .uid_fetch(&uid_set, "(UID FLAGS INTERNALDATE BODY.PEEK[HEADER])")
        .map_err(|e| format!("批量拉取历史邮件信头失败: {}", e))?;

    let mut fetched_count = 0usize;
    let parser = MessageParser::default();

    for fetch in fetches.iter() {
        let uid = match fetch.uid {
            Some(u) => u,
            None => continue,
        };
        let Some(raw_header) = fetch.header().or_else(|| fetch.body()) else {
            continue;
        };
        let header_buf = prepare_header_bytes_for_parser(raw_header);
        let Some(parsed) = parser.parse(&header_buf) else {
            continue;
        };

        let msg_id = parsed.message_id().and_then(normalize_message_id);
        let in_reply_to = extract_raw_header_message_ids(&header_buf, "in-reply-to")
            .into_iter()
            .next();
        let references = extract_raw_header_message_ids(&header_buf, "references");
        let is_seen = fetch.flags().iter().any(|f| matches!(f, Flag::Seen));
        let is_flagged = fetch.flags().iter().any(|f| matches!(f, Flag::Flagged));

        let (sender_name, sender_email) = parsed
            .from()
            .and_then(|a| a.first())
            .map(|addr| {
                let email_addr = addr.address().unwrap_or("unknown@unknown").to_string();
                let name = addr
                    .name()
                    .map(|n| n.trim().to_string())
                    .filter(|n| !n.is_empty())
                    .unwrap_or_else(|| email_addr.split('@').next().unwrap_or("发件人").to_string());
                (name, email_addr)
            })
            .unwrap_or_else(|| ("未知发件人".into(), "unknown@unknown".into()));

        let mut harvested_contacts: Vec<DirectoryContact> = Vec::new();
        let now_contact_ts = Local::now().format("%Y-%m-%d %H:%M").to_string();
        if sender_email.contains('@') && sender_email != "unknown@unknown" {
            harvested_contacts.push(DirectoryContact {
                email: sender_email.to_lowercase(),
                name: sender_name.clone(),
                role: String::new(),
                department: String::new(),
                source: "email".into(),
                updated_at: now_contact_ts.clone(),
            });
        }

        let mut to_emails: Vec<String> = Vec::new();
        if let Some(to_field) = parsed.to() {
            for addr in to_field.iter() {
                if let Some(email_addr) = addr.address() {
                    let clean_email = email_addr.trim().to_lowercase();
                    if clean_email.contains('@') {
                        to_emails.push(clean_email.clone());
                        let name = addr
                            .name()
                            .map(|n| decode_html_entities(n.trim()))
                            .filter(|n| !n.is_empty())
                            .unwrap_or_default();
                        harvested_contacts.push(DirectoryContact {
                            email: clean_email,
                            name,
                            role: String::new(),
                            department: String::new(),
                            source: "email".into(),
                            updated_at: now_contact_ts.clone(),
                        });
                    }
                }
            }
        }
        let recipient_str = if to_emails.is_empty() {
            rec.account.email.clone()
        } else {
            to_emails.join(", ")
        };

        let mut cc_emails: Vec<String> = Vec::new();
        if let Some(cc_field) = parsed.cc() {
            for addr in cc_field.iter() {
                if let Some(email_addr) = addr.address() {
                    let clean_email = email_addr.trim().to_lowercase();
                    if clean_email.contains('@') {
                        cc_emails.push(clean_email.clone());
                        let name = addr
                            .name()
                            .map(|n| decode_html_entities(n.trim()))
                            .filter(|n| !n.is_empty())
                            .unwrap_or_default();
                        harvested_contacts.push(DirectoryContact {
                            email: clean_email,
                            name,
                            role: String::new(),
                            department: String::new(),
                            source: "email".into(),
                            updated_at: now_contact_ts.clone(),
                        });
                    }
                }
            }
        }
        let cc_opt = if cc_emails.is_empty() {
            None
        } else {
            Some(cc_emails.join(", "))
        };

        let subject = parsed
            .subject()
            .map(|s| decode_html_entities(s.trim()))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "（无主题）".into());

        let ts_ms = resolve_email_timestamp_ms(
            parsed.date().map(|d| d.to_timestamp()),
            fetch.internal_date().map(|dt| dt.timestamp_millis()),
        );

        let has_attachment_hint = header_indicates_attachment(&header_buf);
        let preview = if has_attachment_hint {
            "含附件".to_string()
        } else {
            String::new()
        };

        let initials = sender_name
            .chars()
            .next()
            .map(|c| c.to_uppercase().to_string())
            .unwrap_or_else(|| "邮".into());

        let email_id = if folder_key == "inbox" {
            format!("mail-imap-{}-{}", rec.account.id, uid)
        } else {
            format!("mail-imap-{}-{:x}-{}", rec.account.id, fnv1a_hash(folder_key), uid)
        };

        let db = db_mutex.lock().map_err(|_| "数据库锁异常".to_string())?;
        if db.has_email_by_uid_or_msgid(&rec.account.id, folder_key, uid, msg_id.as_deref()) {
            continue;
        }
        if folder_key != "inbox"
            && db.link_local_sent_if_matching(
                &rec.account.id,
                folder_key,
                uid,
                msg_id.as_deref(),
                &subject,
                ts_ms,
            )
        {
            continue;
        }

        let mut mail = EmailItem {
            id: email_id,
            account_id: Some(rec.account.id.clone()),
            remote_uid: Some(uid),
            sender: sender_name,
            email: sender_email,
            recipient: Some(recipient_str),
            cc: cc_opt,
            avatar_img: None,
            initials,
            subject: subject.clone(),
            preview,
            time: format_short_time(ts_ms),
            full_time: format_full_time(ts_ms),
            timestamp_ms: ts_ms,
            unread: !is_seen,
            starred: is_flagged,
            archived: false,
            folder: folder_key.to_string(),
            tag: infer_default_tag(&subject),
            attachment: None,
            attachments: Vec::new(),
            paragraphs: Vec::new(),
            body_html: None,
            signoff: String::new(),
            message_id: msg_id.clone(),
            in_reply_to,
            references,
        };

        if folder_key == "inbox" {
            let outcome = db.evaluate_incoming_email(&mut mail);
            if outcome.blocked {
                continue;
            }
            sanitize_header_only_rule_folder(&mut mail, folder_key);
        }

        db.insert_email(&mail, msg_id.as_deref())?;
        let _ = db.upsert_directory_contacts_batch(&harvested_contacts);
        fetched_count += 1;
    }

    Ok(fetched_count)
}

fn fetch_and_store_uids<T: std::io::Read + std::io::Write>(
    session: &mut imap::Session<T>,
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
    uids: &[u32],
    initial_max_uid: u32,
    folder_key: &str,
    collect_notifications: bool,
) -> Result<(usize, u32, Vec<SyncedMailNotification>), String> {
    let uid_set = compress_uid_sequence_set(uids);
    if uid_set.is_empty() {
        return Ok((0, initial_max_uid, Vec::new()));
    }

    let fetches = session
        .uid_fetch(&uid_set, "(UID FLAGS INTERNALDATE BODY.PEEK[])")
        .map_err(|e| format!("拉取邮件内容失败: {}", e))?;

    let mut fetched_count = 0usize;
    let mut max_uid = initial_max_uid;
    let mut notifications = Vec::new();
    let mut pending_imap_moves: Vec<(u32, String)> = Vec::new();
    let parser = MessageParser::default();

    for fetch in fetches.iter() {
        let uid = match fetch.uid {
            Some(u) => u,
            None => continue,
        };
        if uid > max_uid {
            max_uid = uid;
        }
        let Some(raw) = fetch.body() else {
            continue;
        };
        let repaired_raw = repair_raw_mime_cesu8(raw);
        let Some(parsed) = parser.parse(&*repaired_raw) else {
            continue;
        };

        let msg_id = parsed.message_id().and_then(normalize_message_id);
        let in_reply_to = extract_raw_header_message_ids(&*repaired_raw, "in-reply-to")
            .into_iter()
            .next();
        let references = extract_raw_header_message_ids(&*repaired_raw, "references");
        let is_seen = fetch.flags().iter().any(|f| matches!(f, Flag::Seen));
        let is_flagged = fetch.flags().iter().any(|f| matches!(f, Flag::Flagged));

        let (sender_name, sender_email) = parsed
            .from()
            .and_then(|a| a.first())
            .map(|addr| {
                let email_addr = addr.address().unwrap_or("unknown@unknown").to_string();
                let name = addr
                    .name()
                    .map(|n| n.trim().to_string())
                    .filter(|n| !n.is_empty())
                    .unwrap_or_else(|| email_addr.split('@').next().unwrap_or("发件人").to_string());
                (name, email_addr)
            })
            .unwrap_or_else(|| ("未知发件人".into(), "unknown@unknown".into()));

        let mut harvested_contacts: Vec<DirectoryContact> = Vec::new();
        let now_contact_ts = Local::now().format("%Y-%m-%d %H:%M").to_string();
        if sender_email.contains('@') && sender_email != "unknown@unknown" {
            harvested_contacts.push(DirectoryContact {
                email: sender_email.to_lowercase(),
                name: sender_name.clone(),
                role: String::new(),
                department: String::new(),
                source: "email".into(),
                updated_at: now_contact_ts.clone(),
            });
        }

        let mut to_emails: Vec<String> = Vec::new();
        if let Some(to_field) = parsed.to() {
            for addr in to_field.iter() {
                if let Some(email_addr) = addr.address() {
                    let clean_email = email_addr.trim().to_lowercase();
                    if clean_email.contains('@') {
                        to_emails.push(clean_email.clone());
                        let name = addr
                            .name()
                            .map(|n| decode_html_entities(n.trim()))
                            .filter(|n| !n.is_empty())
                            .unwrap_or_default();
                        harvested_contacts.push(DirectoryContact {
                            email: clean_email,
                            name,
                            role: String::new(),
                            department: String::new(),
                            source: "email".into(),
                            updated_at: now_contact_ts.clone(),
                        });
                    }
                }
            }
        }
        let recipient_str = if to_emails.is_empty() {
            rec.account.email.clone()
        } else {
            to_emails.join(", ")
        };

        let mut cc_emails: Vec<String> = Vec::new();
        if let Some(cc_field) = parsed.cc() {
            for addr in cc_field.iter() {
                if let Some(email_addr) = addr.address() {
                    let clean_email = email_addr.trim().to_lowercase();
                    if clean_email.contains('@') {
                        cc_emails.push(clean_email.clone());
                        let name = addr
                            .name()
                            .map(|n| decode_html_entities(n.trim()))
                            .filter(|n| !n.is_empty())
                            .unwrap_or_default();
                        harvested_contacts.push(DirectoryContact {
                            email: clean_email,
                            name,
                            role: String::new(),
                            department: String::new(),
                            source: "email".into(),
                            updated_at: now_contact_ts.clone(),
                        });
                    }
                }
            }
        }
        let cc_opt = if cc_emails.is_empty() {
            None
        } else {
            Some(cc_emails.join(", "))
        };

        let subject = parsed
            .subject()
            .map(|s| decode_html_entities(s.trim()))
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| "（无主题）".into());

        let ts_ms = resolve_email_timestamp_ms(
            parsed.date().map(|d| d.to_timestamp()),
            fetch.internal_date().map(|dt| dt.timestamp_millis()),
        );

        let plain_body = extract_clean_body_text(&parsed);
        let body_html = extract_clean_body_html(&parsed);

        let mut paragraphs: Vec<String> = plain_body
            .lines()
            .map(|l| l.trim())
            .filter(|l| !l.is_empty() && !looks_like_css_or_html_line(l))
            .map(|l| l.to_string())
            .collect();

        if paragraphs.is_empty() {
            paragraphs.push("（此邮件暂无纯文本正文）".into());
        }

        let preview: String = paragraphs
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

        let initials = sender_name
            .chars()
            .next()
            .map(|c| c.to_uppercase().to_string())
            .unwrap_or_else(|| "邮".into());

        let email_id = if folder_key == "inbox" {
            format!("mail-imap-{}-{}", rec.account.id, uid)
        } else {
            format!("mail-imap-{}-{:x}-{}", rec.account.id, fnv1a_hash(folder_key), uid)
        };

        let db = db_mutex.lock().map_err(|_| "数据库锁异常".to_string())?;
        if db.has_email_by_uid_or_msgid(&rec.account.id, folder_key, uid, msg_id.as_deref()) {
            continue;
        }
        if folder_key != "inbox"
            && db.link_local_sent_if_matching(
                &rec.account.id,
                folder_key,
                uid,
                msg_id.as_deref(),
                &subject,
                ts_ms,
            )
        {
            continue;
        }

        // Extract and safely cache attachments
        let mut att_list = Vec::new();
        for att_part in parsed.attachments() {
            let att_id = format!("att-{}", Uuid::new_v4());
            let raw_name = att_part
                .attachment_name()
                .unwrap_or("attachment.bin");
            let clean_name = sanitize_filename(raw_name);
            let bytes = att_part.contents();
            let mime = att_part
                .content_type()
                .map(|ct| match ct.subtype() {
                    Some(sub) => format!("{}/{}", ct.ctype(), sub),
                    None => ct.ctype().to_string(),
                })
                .unwrap_or_else(|| "application/octet-stream".into());

            let rel_path = db.write_attachment_to_cache(&att_id, &clean_name, bytes).ok();
            let size_bytes = bytes.len() as i64;
            att_list.push(EmailAttachment {
                id: att_id,
                name: clean_name,
                size: format_bytes(size_bytes),
                size_bytes,
                mime_type: mime,
                local_path: rel_path.clone(),
                cached: rel_path.is_some(),
                content_base64: None,
            });
        }

        let first_att = att_list.first().cloned();
        let mut mail = EmailItem {
            id: email_id,
            account_id: Some(rec.account.id.clone()),
            remote_uid: Some(uid),
            sender: sender_name.clone(),
            email: sender_email,
            recipient: Some(recipient_str),
            cc: cc_opt,
            avatar_img: None,
            initials,
            subject: subject.clone(),
            preview,
            time: format_short_time(ts_ms),
            full_time: format_full_time(ts_ms),
            timestamp_ms: ts_ms,
            unread: !is_seen,
            starred: is_flagged,
            archived: false,
            folder: folder_key.to_string(),
            tag: infer_default_tag(&subject),
            attachment: first_att,
            attachments: att_list,
            paragraphs,
            body_html: Some(body_html.unwrap_or_default()),
            signoff: String::new(),
            message_id: msg_id.clone(),
            in_reply_to,
            references,
        };

        // Run blocklist & filter rules only for INBOX messages so custom folder emails stay in place
        let filter_outcome = if folder_key == "inbox" {
            let outcome = db.evaluate_incoming_email(&mut mail);
            if outcome.blocked {
                continue;
            }
            outcome
        } else {
            crate::db::IncomingFilterOutcome::default()
        };

        // If a filter rule moved this incoming INBOX email into a remote IMAP folder, queue server-side move
        if folder_key == "inbox" && mail.folder.starts_with("imap:") {
            if let Ok(Some(target_folder)) = db.get_imap_folder(&mail.folder) {
                if target_folder.account_id == rec.account.id {
                    pending_imap_moves.push((uid, target_folder.raw_name));
                    mail.remote_uid = None;
                }
            }
        }

        db.insert_email(&mail, msg_id.as_deref())?;
        let _ = db.upsert_directory_contacts_batch(&harvested_contacts);
        fetched_count += 1;

        if collect_notifications && mail.unread && !mail.archived && !filter_outcome.notify_muted {
            let clean_tag = if mail.tag.trim().is_empty() {
                None
            } else {
                Some(mail.tag.clone())
            };
            notifications.push(SyncedMailNotification {
                email_id: mail.id,
                account_id: mail.account_id,
                sender: mail.sender,
                sender_email: mail.email,
                initials: mail.initials,
                subject: mail.subject,
                preview: mail.preview,
                time_label: mail.time,
                folder: mail.folder,
                tag: clean_tag,
                has_attachment: mail.attachment.is_some() || !mail.attachments.is_empty(),
                rule_id: filter_outcome.matched_rule_id,
                rule_name: filter_outcome.matched_rule_name,
                notify_color: filter_outcome.notify_color,
                notify_style: filter_outcome.notify_style,
            });
        }
    }

    if !pending_imap_moves.is_empty() {
        let mut expunge_needed = false;
        for (move_uid, target_raw) in pending_imap_moves {
            let uid_str = move_uid.to_string();
            if session.uid_copy(&uid_str, &target_raw).is_ok() {
                let _ = session.uid_store(&uid_str, "+FLAGS.SILENT (\\Deleted)");
                expunge_needed = true;
            }
        }
        if expunge_needed {
            let _ = session.expunge();
        }
    }

    Ok((fetched_count, max_uid, notifications))
}

pub fn sync_flag_to_imap_blocking(
    rec: &AccountSecretRecord,
    mailbox_name: &str,
    remote_uid: u32,
    flag_cmd: &str,
) -> Result<(), String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok(());
    }
    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    session.select(mailbox_name).map_err(|e| e.to_string())?;
    let _ = session.uid_store(remote_uid.to_string(), flag_cmd);
    let _ = session.logout();
    Ok(())
}

/// Permanently deletes a single message on IMAP (`+FLAGS.SILENT (\Deleted)` + `EXPUNGE`).
pub fn expunge_email_from_imap_blocking(
    rec: &AccountSecretRecord,
    mailbox_name: &str,
    remote_uid: u32,
) -> Result<(), String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok(());
    }
    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    session.select(mailbox_name).map_err(|e| e.to_string())?;
    let _ = session.uid_store(remote_uid.to_string(), "+FLAGS.SILENT (\\Deleted)");
    let _ = session.expunge();
    let _ = session.logout();
    Ok(())
}

/// Permanently expunges multiple messages grouped by source mailbox in a single IMAP TLS session.
pub fn expunge_emails_batch_blocking(
    rec: &AccountSecretRecord,
    items: &[(u32, String)],
) -> Result<(), String> {
    if items.is_empty() {
        return Ok(());
    }
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok(());
    }
    let mut by_mailbox: std::collections::HashMap<&str, Vec<u32>> = std::collections::HashMap::new();
    for (uid, mbx) in items {
        by_mailbox.entry(mbx.as_str()).or_default().push(*uid);
    }
    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    for (mbx, uids) in by_mailbox {
        if session.select(mbx).is_err() {
            continue;
        }
        for chunk in uids.chunks(50) {
            let uid_set = chunk
                .iter()
                .map(|u| u.to_string())
                .collect::<Vec<_>>()
                .join(",");
            let _ = session.uid_store(&uid_set, "+FLAGS.SILENT (\\Deleted)");
        }
        let _ = session.expunge();
    }
    let _ = session.logout();
    Ok(())
}

/// Syncs IMAP flags (`+FLAGS.SILENT` / `-FLAGS.SILENT`) for multiple messages grouped by mailbox
/// in a single TLS IMAP session, chunked by 200 UIDs per command.
pub fn sync_flags_batch_to_imap_blocking(
    rec: &AccountSecretRecord,
    items: &[(u32, String)],
    add_flags: &[&str],
    remove_flags: &[&str],
) -> Result<(), String> {
    if items.is_empty() || (add_flags.is_empty() && remove_flags.is_empty()) {
        return Ok(());
    }
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok(());
    }

    let mut by_mailbox: std::collections::HashMap<&str, Vec<u32>> = std::collections::HashMap::new();
    for (uid, mbx) in items {
        by_mailbox.entry(mbx.as_str()).or_default().push(*uid);
    }

    let add_cmd = if !add_flags.is_empty() {
        Some(format!("+FLAGS.SILENT ({})", add_flags.join(" ")))
    } else {
        None
    };
    let remove_cmd = if !remove_flags.is_empty() {
        Some(format!("-FLAGS.SILENT ({})", remove_flags.join(" ")))
    } else {
        None
    };

    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    for (mbx, mut uids) in by_mailbox {
        if session.select(mbx).is_err() {
            continue;
        }
        uids.sort_unstable();
        uids.dedup();
        for chunk in uids.chunks(200) {
            let uid_set = chunk
                .iter()
                .map(|u| u.to_string())
                .collect::<Vec<_>>()
                .join(",");
            if let Some(ref cmd) = add_cmd {
                let _ = session.uid_store(&uid_set, cmd);
            }
            if let Some(ref cmd) = remove_cmd {
                let _ = session.uid_store(&uid_set, cmd);
            }
        }
    }
    let _ = session.logout();
    Ok(())
}

/// Marks all unread messages in a remote IMAP mailbox as `\Seen` in a single session.
/// Uses `UID SEARCH UNSEEN` + 200-UID chunked `UID STORE`, falling back to `STORE 1:*`
/// on servers that reject `UID SEARCH UNSEEN`.
pub fn mark_mailbox_all_read_blocking(
    rec: &AccountSecretRecord,
    mailbox_name: &str,
) -> Result<usize, String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Ok(0);
    }

    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    let mailbox = session
        .select(mailbox_name)
        .map_err(|e| format!("打开文件夹「{}」失败: {}", mailbox_name, e))?;

    let marked = match session.uid_search("UNSEEN") {
        Ok(unseen) => {
            let mut uids: Vec<u32> = unseen.into_iter().collect();
            uids.sort_unstable();
            uids.dedup();
            let count = uids.len();
            for chunk in uids.chunks(200) {
                let uid_set = chunk
                    .iter()
                    .map(|u| u.to_string())
                    .collect::<Vec<_>>()
                    .join(",");
                let _ = session.uid_store(&uid_set, "+FLAGS.SILENT (\\Seen)");
            }
            count
        }
        Err(_) => {
            if mailbox.exists > 0 {
                let _ = session.store("1:*", "+FLAGS.SILENT (\\Seen)");
            }
            mailbox.exists as usize
        }
    };

    let _ = session.logout();
    Ok(marked)
}

pub fn refetch_attachment_blocking(
    rec: &AccountSecretRecord,
    mailbox_name: &str,
    remote_uid: u32,
    part_index: usize,
) -> Result<Vec<u8>, String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Err("账户缺少 IMAP 凭证，无法重新拉取附件".into());
    }
    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    session.select(mailbox_name).map_err(|e| format!("打开文件夹失败: {}", e))?;

    let fetches = session
        .uid_fetch(remote_uid.to_string(), "BODY.PEEK[]")
        .map_err(|e| format!("拉取原邮件失败: {}", e))?;
    let raw = fetches
        .iter()
        .next()
        .and_then(|f| f.body())
        .ok_or_else(|| "服务器上已找不到该邮件".to_string())?;
    let parsed = MessageParser::default()
        .parse(raw)
        .ok_or_else(|| "解析邮件 MIME 失败".to_string())?;

    let part = parsed
        .attachments()
        .nth(part_index)
        .ok_or_else(|| "原邮件中未找到对应附件".to_string())?;
    let bytes = part.contents().to_vec();
    let _ = session.logout();
    Ok(bytes)
}

pub fn fetch_email_html_blocking(
    rec: &AccountSecretRecord,
    mailbox_name: &str,
    remote_uid: u32,
) -> Result<String, String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Err("账户缺少 IMAP 凭证，无法拉取富文本正文".into());
    }
    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    session
        .select(mailbox_name)
        .map_err(|e| format!("打开文件夹失败: {}", e))?;

    let fetches = session
        .uid_fetch(remote_uid.to_string(), "BODY.PEEK[]")
        .map_err(|e| format!("拉取原邮件失败: {}", e))?;
    let raw = fetches
        .iter()
        .next()
        .and_then(|f| f.body())
        .ok_or_else(|| "服务器上已找不到该邮件".to_string())?;
    let repaired_raw = repair_raw_mime_cesu8(raw);
    let parsed = MessageParser::default()
        .parse(&*repaired_raw)
        .ok_or_else(|| "解析邮件 MIME 失败".to_string())?;

    let html = extract_clean_body_html(&parsed).unwrap_or_default();
    let _ = session.logout();
    Ok(html)
}

pub struct HydratedEmailContent {
    pub preview: String,
    pub paragraphs: Vec<String>,
    pub body_html: String,
    pub signoff: String,
    pub attachments: Vec<EmailAttachment>,
}

pub fn fetch_email_full_content_blocking(
    db_mutex: &Mutex<Database>,
    rec: &AccountSecretRecord,
    mailbox_name: &str,
    remote_uid: u32,
) -> Result<HydratedEmailContent, String> {
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim();
    let port = rec.account.imap_port.unwrap_or(993);
    if host.is_empty() || rec.auth_code.is_empty() {
        return Err("账户缺少 IMAP 凭证，无法拉取完整邮件正文".into());
    }
    let mut session = login_imap_session(host, port, &rec.account.email, &rec.auth_code)?;
    session
        .select(mailbox_name)
        .map_err(|e| format!("打开文件夹失败: {}", e))?;

    let fetches = session
        .uid_fetch(remote_uid.to_string(), "BODY.PEEK[]")
        .map_err(|e| format!("拉取原邮件失败: {}", e))?;
    let raw = fetches
        .iter()
        .next()
        .and_then(|f| f.body())
        .ok_or_else(|| "服务器上已找不到该邮件".to_string())?;
    let repaired_raw = repair_raw_mime_cesu8(raw);
    let parsed = MessageParser::default()
        .parse(&*repaired_raw)
        .ok_or_else(|| "解析邮件 MIME 失败".to_string())?;

    let plain_body = extract_clean_body_text(&parsed);
    let body_html = extract_clean_body_html(&parsed).unwrap_or_default();

    let mut paragraphs: Vec<String> = plain_body
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !looks_like_css_or_html_line(l))
        .map(|l| l.to_string())
        .collect();

    if paragraphs.is_empty() {
        paragraphs.push("（此邮件暂无纯文本正文）".into());
    }

    let preview: String = paragraphs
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

    let mut att_list = Vec::new();
    {
        let db = db_mutex.lock().map_err(|_| "数据库锁异常".to_string())?;
        for att_part in parsed.attachments() {
            let att_id = format!("att-{}", Uuid::new_v4());
            let raw_name = att_part.attachment_name().unwrap_or("attachment.bin");
            let clean_name = sanitize_filename(raw_name);
            let bytes = att_part.contents();
            let mime = att_part
                .content_type()
                .map(|ct| match ct.subtype() {
                    Some(sub) => format!("{}/{}", ct.ctype(), sub),
                    None => ct.ctype().to_string(),
                })
                .unwrap_or_else(|| "application/octet-stream".into());

            let rel_path = db.write_attachment_to_cache(&att_id, &clean_name, bytes).ok();
            let size_bytes = bytes.len() as i64;
            att_list.push(EmailAttachment {
                id: att_id,
                name: clean_name,
                size: format_bytes(size_bytes),
                size_bytes,
                mime_type: mime,
                local_path: rel_path.clone(),
                cached: rel_path.is_some(),
                content_base64: None,
            });
        }
    }

    let _ = session.logout();
    Ok(HydratedEmailContent {
        preview,
        paragraphs,
        body_html,
        signoff: String::new(),
        attachments: att_list,
    })
}

const MAX_SINGLE_INLINE_IMAGE_BYTES: usize = 2 * 1024 * 1024;
const MAX_TOTAL_INLINE_IMAGE_BYTES: usize = 6 * 1024 * 1024;

#[derive(Debug, Clone)]
struct ValidatedInlineImage {
    cid: String,
    mime_type: String,
    content_type: ContentType,
    bytes: Vec<u8>,
    content_base64: String,
}

fn is_allowed_inline_image_mime(mime: &str) -> bool {
    matches!(
        mime.trim().to_ascii_lowercase().as_str(),
        "image/png" | "image/jpeg" | "image/webp" | "image/gif"
    )
}

fn is_valid_inline_cid(cid: &str) -> bool {
    !cid.is_empty()
        && cid.len() <= 200
        && cid
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'@' | b'-'))
}

fn wrap_outgoing_html_document(fragment: &str) -> String {
    let trimmed = fragment.trim();
    let lower = trimmed.to_ascii_lowercase();
    if lower.starts_with("<!doctype") || lower.starts_with("<html") {
        return trimmed.to_string();
    }
    format!(
        "<!DOCTYPE html><html><head><meta charset=\"utf-8\"></head><body style=\"margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif;font-size:15px;line-height:1.65;color:#231914;\">{}</body></html>",
        trimmed
    )
}

fn prepare_validated_inline_images(
    body_html: Option<&str>,
    inline_images: &[InlineImageAttachment],
) -> Result<Vec<ValidatedInlineImage>, String> {
    let html = match body_html.map(str::trim).filter(|s| !s.is_empty()) {
        Some(h) => h,
        None => return Ok(Vec::new()),
    };
    let html_lower = html.to_ascii_lowercase();

    let mut validated: Vec<ValidatedInlineImage> = Vec::new();
    let mut seen_cids: std::collections::HashSet<String> = std::collections::HashSet::new();
    let mut total_bytes: usize = 0;

    for img in inline_images {
        let cid = img.cid.trim();
        if !is_valid_inline_cid(cid) {
            return Err(format!("内联图片标识格式无效: {}", cid));
        }
        let cid_lower = cid.to_ascii_lowercase();
        let needle = format!("cid:{}", cid_lower);
        if !html_lower.contains(&needle) {
            // Skip orphan inline images that were deleted from the editor body
            continue;
        }
        if !seen_cids.insert(cid_lower) {
            continue;
        }

        let mime_norm = img.mime_type.trim().to_ascii_lowercase();
        if !is_allowed_inline_image_mime(&mime_norm) {
            return Err(format!("不支持的内联图片格式: {}", img.mime_type));
        }
        let content_type = mime_norm
            .parse::<ContentType>()
            .map_err(|_| format!("内联图片 MIME 类型解析失败: {}", mime_norm))?;

        let compact_b64: String = img
            .content_base64
            .chars()
            .filter(|c| !c.is_whitespace())
            .collect();
        let bytes = B64
            .decode(&compact_b64)
            .map_err(|e| format!("内联图片解码失败 ({}): {}", img.name, e))?;

        if bytes.is_empty() {
            return Err(format!("内联图片内容为空: {}", img.name));
        }
        if bytes.len() > MAX_SINGLE_INLINE_IMAGE_BYTES {
            return Err(format!("内联图片 {} 超过 2 MB 上限", img.name));
        }
        total_bytes = total_bytes.saturating_add(bytes.len());
        if total_bytes > MAX_TOTAL_INLINE_IMAGE_BYTES {
            return Err("内联图片总大小超过 6 MB 上限，请适当删减或转为常规附件".into());
        }

        let canonical_b64 = B64.encode(&bytes);
        validated.push(ValidatedInlineImage {
            cid: cid.to_string(),
            mime_type: mime_norm,
            content_type,
            bytes,
            content_base64: canonical_b64,
        });
    }

    Ok(validated)
}

const MAX_PARSED_REFERENCES: usize = 30;
const MAX_OUTGOING_REFERENCES: usize = 20;
const MAX_RAW_HEADER_SCAN_BYTES: usize = 65_536;

/// Strictly normalize and validate an RFC 5322 Message-ID (without angle brackets).
/// Rejects empty values, values over 255 bytes, values lacking `@`, or any ASCII control /
/// whitespace / `<` / `>` / non-ASCII character to prevent SMTP/MIME header injection.
fn normalize_message_id(raw: &str) -> Option<String> {
    let trimmed = raw
        .trim()
        .trim_start_matches('<')
        .trim_end_matches('>')
        .trim();
    if trimmed.is_empty() || trimmed.len() > 255 || !trimmed.contains('@') {
        return None;
    }
    if !trimmed
        .bytes()
        .all(|b| b > 0x20 && b < 0x7f && b != b'<' && b != b'>')
    {
        return None;
    }
    Some(trimmed.to_string())
}

/// Extract normalized RFC 5322 Message-IDs from raw email header bytes for a given field
/// name (e.g. `"in-reply-to"` or `"references"`), handling RFC 5322 header folding and
/// preserving order while deduplicating up to `MAX_PARSED_REFERENCES`.
fn extract_raw_header_message_ids(raw: &[u8], header_name: &str) -> Vec<String> {
    let scan_len = raw.len().min(MAX_RAW_HEADER_SCAN_BYTES);
    let slice = &raw[..scan_len];
    let text = String::from_utf8_lossy(slice);
    let mut unfolded_values: Vec<String> = Vec::new();
    let mut current_matches = false;

    for raw_line in text.split('\n') {
        let line = raw_line.trim_end_matches('\r');
        if line.is_empty() {
            break;
        }
        if line.starts_with(' ') || line.starts_with('\t') {
            if current_matches {
                if let Some(last) = unfolded_values.last_mut() {
                    last.push(' ');
                    last.push_str(line.trim());
                }
            }
            continue;
        }
        if let Some((name, val)) = line.split_once(':') {
            if name.trim().eq_ignore_ascii_case(header_name) {
                current_matches = true;
                unfolded_values.push(val.trim().to_string());
            } else {
                current_matches = false;
            }
        } else {
            current_matches = false;
        }
    }

    let mut seen = std::collections::HashSet::new();
    let mut result = Vec::new();
    for val in unfolded_values {
        let separated = val.replace("><", "> <");
        for token in separated.split(|c: char| c.is_ascii_whitespace() || c == ',' || c == ';') {
            if let Some(clean) = normalize_message_id(token) {
                if seen.insert(clean.clone()) {
                    result.push(clean);
                    if result.len() >= MAX_PARSED_REFERENCES {
                        return result;
                    }
                }
            }
        }
    }
    result
}

/// Sanitize, deduplicate, and bound outgoing RFC 5322 `In-Reply-To` and `References` headers.
/// Keeps the root message ID (index 0) plus the latest 19 IDs when exceeding 20 entries.
fn build_sanitized_outgoing_references(
    in_reply_to: Option<&str>,
    references: &[String],
) -> (Option<String>, Vec<String>) {
    let clean_in_reply_to = in_reply_to.and_then(normalize_message_id);
    let mut seen = std::collections::HashSet::new();
    let mut clean_refs: Vec<String> = Vec::new();

    for raw_ref in references {
        if let Some(clean) = normalize_message_id(raw_ref) {
            if seen.insert(clean.clone()) {
                clean_refs.push(clean);
            }
        }
    }

    if let Some(ref parent_id) = clean_in_reply_to {
        if seen.insert(parent_id.clone()) {
            clean_refs.push(parent_id.clone());
        }
    }

    if clean_refs.len() > MAX_OUTGOING_REFERENCES {
        let tail_start = clean_refs.len() - (MAX_OUTGOING_REFERENCES - 1);
        let mut trimmed = Vec::with_capacity(MAX_OUTGOING_REFERENCES);
        trimmed.push(clean_refs[0].clone());
        trimmed.extend_from_slice(&clean_refs[tail_start..]);
        clean_refs = trimmed;
    }

    (clean_in_reply_to, clean_refs)
}

fn generate_outgoing_message_id(sender_email: Option<&str>, now_ms: i64) -> String {
    let domain = sender_email
        .and_then(|addr| addr.rsplit_once('@').map(|(_, d)| d.trim()))
        .filter(|d| {
            !d.is_empty()
                && d.len() <= 128
                && d.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'.' || b == b'-')
        })
        .unwrap_or("linenmail.local");
    format!("{}.{}.linenmail@{}", now_ms, Uuid::new_v4().simple(), domain)
}

fn build_outgoing_mime_message(
    from_mailbox: Mailbox,
    payload: &SendEmailPayload,
    prepared_attachments: &[(EmailAttachment, Vec<u8>)],
    validated_inline_images: &[ValidatedInlineImage],
    outgoing_message_id: Option<&str>,
) -> Result<Message, String> {
    let mut builder = Message::builder()
        .from(from_mailbox)
        .subject(&payload.subject);

    if let Some(clean_mid) = outgoing_message_id.and_then(normalize_message_id) {
        builder = builder.message_id(Some(format!("<{}>", clean_mid)));
    }

    let (clean_in_reply_to, clean_references) =
        build_sanitized_outgoing_references(payload.in_reply_to.as_deref(), &payload.references);
    if let Some(ref reply_id) = clean_in_reply_to {
        builder = builder.in_reply_to(format!("<{}>", reply_id));
    }
    if !clean_references.is_empty() {
        let joined_refs = clean_references
            .iter()
            .map(|r| format!("<{}>", r))
            .collect::<Vec<_>>()
            .join(" ");
        builder = builder.references(joined_refs);
    }

    for rcpt in &payload.recipients {
        let cleaned = rcpt.trim();
        if cleaned.is_empty() {
            continue;
        }
        let mb: Mailbox = cleaned
            .parse()
            .map_err(|e| format!("收件人地址 {} 格式无效: {}", cleaned, e))?;
        builder = builder.to(mb);
    }

    if !payload.cc.trim().is_empty() {
        for cc_addr in payload.cc.split(|c| c == ',' || c == ';') {
            let cleaned = cc_addr.trim();
            if cleaned.is_empty() {
                continue;
            }
            let mb: Mailbox = cleaned
                .parse()
                .map_err(|e| format!("抄送地址 {} 格式无效: {}", cleaned, e))?;
            builder = builder.cc(mb);
        }
    }

    let has_normal_attachments = prepared_attachments.iter().any(|(_, b)| !b.is_empty());
    let trimmed_html = payload
        .body_html
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let append_normal_attachments = |mut mixed: MultiPart| -> MultiPart {
        let fallback_ct =
            ContentType::parse("application/octet-stream").unwrap_or(ContentType::TEXT_PLAIN);
        for (att, bytes) in prepared_attachments {
            if bytes.is_empty() {
                continue;
            }
            let content_type = att
                .mime_type
                .parse::<ContentType>()
                .unwrap_or_else(|_| fallback_ct.clone());
            mixed = mixed.singlepart(
                Attachment::new(sanitize_filename(&att.name)).body(bytes.clone(), content_type),
            );
        }
        mixed
    };

    if let Some(html_frag) = trimmed_html {
        let html_doc = wrap_outgoing_html_document(html_frag);
        let alt = MultiPart::alternative()
            .singlepart(SinglePart::plain(payload.body.clone()))
            .singlepart(SinglePart::html(html_doc));

        if !validated_inline_images.is_empty() {
            let mut related = MultiPart::related().multipart(alt);
            for img in validated_inline_images {
                related = related.singlepart(
                    Attachment::new_inline(img.cid.clone())
                        .body(img.bytes.clone(), img.content_type.clone()),
                );
            }
            if has_normal_attachments {
                let mixed = append_normal_attachments(MultiPart::mixed().multipart(related));
                builder
                    .multipart(mixed)
                    .map_err(|e| format!("构建图文附件邮件失败: {}", e))
            } else {
                builder
                    .multipart(related)
                    .map_err(|e| format!("构建内联图文邮件失败: {}", e))
            }
        } else if has_normal_attachments {
            let mixed = append_normal_attachments(MultiPart::mixed().multipart(alt));
            builder
                .multipart(mixed)
                .map_err(|e| format!("构建富文本附件邮件失败: {}", e))
        } else {
            builder
                .multipart(alt)
                .map_err(|e| format!("构建富文本邮件失败: {}", e))
        }
    } else if has_normal_attachments {
        let mixed = append_normal_attachments(
            MultiPart::mixed().singlepart(SinglePart::plain(payload.body.clone())),
        );
        builder
            .multipart(mixed)
            .map_err(|e| format!("构建带附件邮件失败: {}", e))
    } else {
        builder
            .body(payload.body.clone())
            .map_err(|e| format!("构建邮件正文失败: {}", e))
    }
}

pub fn send_email_blocking(
    db_mutex: &Mutex<Database>,
    payload: &SendEmailPayload,
) -> Result<EmailItem, String> {
    if payload.recipients.is_empty() {
        return Err("请至少填写一位收件人".into());
    }

    let validated_inline_images =
        prepare_validated_inline_images(payload.body_html.as_deref(), &payload.inline_images)?;

    let (secret_rec_opt, profile) = {
        let db = db_mutex.lock().map_err(|_| "数据库锁异常".to_string())?;
        let acc = db.get_account_with_secret(payload.account_id.as_deref())?;
        let prof = db.get_user_profile()?;
        (acc, prof)
    };

    let mut prepared_attachments: Vec<(EmailAttachment, Vec<u8>)> = Vec::new();
    for att in &payload.attachments {
        let bytes = if let Some(ref b64) = att.content_base64 {
            B64.decode(b64).map_err(|e| format!("解码附件内容失败: {}", e))?
        } else if let Some(ref path_str) = att.local_path {
            let p = Path::new(path_str);
            if p.exists() && p.is_file() {
                fs::read(p).map_err(|e| format!("读取本地附件失败: {}", e))?
            } else {
                let cached_path = db_mutex
                    .lock()
                    .ok()
                    .and_then(|db| db.safe_cache_path(path_str).ok());
                if let Some(cp) = cached_path.filter(|cp| cp.exists() && cp.is_file()) {
                    fs::read(cp).map_err(|e| format!("读取缓存附件失败: {}", e))?
                } else {
                    Vec::new()
                }
            }
        } else {
            Vec::new()
        };
        let mut cloned = att.clone();
        if cloned.id.is_empty() {
            cloned.id = format!("att-{}", Uuid::new_v4());
        }
        if !bytes.is_empty() {
            cloned.size_bytes = bytes.len() as i64;
            cloned.size = format_bytes(cloned.size_bytes);
        }
        prepared_attachments.push((cloned, bytes));
    }

    // Prepare RFC 5322 threading headers and explicit outgoing Message-ID before SMTP send
    let now_ms = Local::now().timestamp_millis();
    let generated_msg_id = generate_outgoing_message_id(
        secret_rec_opt.as_ref().map(|r| r.account.email.as_str()),
        now_ms,
    );
    let (clean_in_reply_to, clean_references) =
        build_sanitized_outgoing_references(payload.in_reply_to.as_deref(), &payload.references);

    // If a configured SMTP account with credentials exists, send via real SMTP TLS!
    let mut used_account_id = None;
    if let Some(rec) = secret_rec_opt {
        used_account_id = Some(rec.account.id.clone());
        let smtp_host = rec.account.smtp_host.as_deref().unwrap_or("").trim();
        let smtp_port = rec.account.smtp_port.unwrap_or(465);
        if !smtp_host.is_empty() && !rec.auth_code.is_empty() {
            let from_mailbox: Mailbox = format!("{} <{}>", profile.name, rec.account.email)
                .parse()
                .or_else(|_| rec.account.email.parse())
                .map_err(|e| format!("发件人邮箱格式无效: {}", e))?;

            let email_msg = build_outgoing_mime_message(
                from_mailbox,
                payload,
                &prepared_attachments,
                &validated_inline_images,
                Some(&generated_msg_id),
            )?;

            let mailer = build_smtp_transport(smtp_host, smtp_port, &rec.account.email, &rec.auth_code)?;
            mailer
                .send(&email_msg)
                .map_err(|e| format!("SMTP 发送失败: {}", e))?;
        }
    }

    // Store sent email + cached attachments in local SQLite
    let sent_id = format!("mail-sent-{}", Uuid::new_v4());
    let db = db_mutex.lock().map_err(|_| "数据库锁异常".to_string())?;

    let mut stored_atts = Vec::new();
    for (mut att, bytes) in prepared_attachments {
        if !bytes.is_empty() {
            if let Ok(rel) = db.write_attachment_to_cache(&att.id, &att.name, &bytes) {
                att.local_path = Some(rel);
                att.cached = true;
            }
        }
        att.content_base64 = None;
        stored_atts.push(att);
    }

    let local_body_html = payload
        .body_html
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(|html| {
            if validated_inline_images.is_empty() {
                html.to_string()
            } else {
                let mut cid_map = std::collections::HashMap::new();
                for img in &validated_inline_images {
                    cid_map.insert(
                        img.cid.to_ascii_lowercase(),
                        format!("data:{};base64,{}", img.mime_type, img.content_base64),
                    );
                }
                resolve_cid_references(html, &cid_map)
            }
        });

    let lines: Vec<String> = payload
        .body
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty())
        .map(|l| l.to_string())
        .collect();
    let preview = lines
        .first()
        .cloned()
        .unwrap_or_else(|| {
            if !validated_inline_images.is_empty() {
                "[图片]".into()
            } else {
                "（无正文）".into()
            }
        })
        .chars()
        .take(72)
        .collect();

    let has_explicit_signoff =
        local_body_html.is_some() || payload.body.contains("\n--\n") || payload.body.contains("\r\n--\r\n");

    let first_rcpt = payload.recipients[0].clone();
    let mail = EmailItem {
        id: sent_id,
        account_id: used_account_id,
        remote_uid: None,
        sender: format!("我 → {}", first_rcpt.split('@').next().unwrap_or(&first_rcpt)),
        email: first_rcpt,
        recipient: Some(payload.recipients.join(", ")),
        cc: if payload.cc.trim().is_empty() {
            None
        } else {
            Some(payload.cc.trim().to_string())
        },
        avatar_img: None,
        initials: profile.initial.clone(),
        subject: payload.subject.clone(),
        preview,
        time: format_short_time(now_ms),
        full_time: format_full_time(now_ms),
        timestamp_ms: now_ms,
        unread: false,
        starred: false,
        archived: false,
        folder: "sent".into(),
        tag: infer_default_tag(&payload.subject),
        attachment: stored_atts.first().cloned(),
        attachments: stored_atts,
        paragraphs: if lines.is_empty() {
            vec![if !validated_inline_images.is_empty() {
                "[图片]".into()
            } else {
                "（无正文）".into()
            }]
        } else {
            lines
        },
        body_html: local_body_html,
        signoff: if has_explicit_signoff {
            String::new()
        } else {
            format!("祝好，{}", profile.name)
        },
        message_id: Some(generated_msg_id.clone()),
        in_reply_to: clean_in_reply_to,
        references: clean_references,
    };

    db.insert_email(&mail, Some(&generated_msg_id))?;

    // Harvest sent recipients & cc into directory_contacts for instant autocomplete
    let now_contact_ts = Local::now().format("%Y-%m-%d %H:%M").to_string();
    let mut sent_contacts: Vec<DirectoryContact> = Vec::new();
    for rcpt in &payload.recipients {
        for (n, e) in crate::db::parse_address_list_str(rcpt) {
            sent_contacts.push(DirectoryContact {
                email: e,
                name: n,
                role: String::new(),
                department: String::new(),
                source: "email".into(),
                updated_at: now_contact_ts.clone(),
            });
        }
    }
    if !payload.cc.trim().is_empty() {
        for (n, e) in crate::db::parse_address_list_str(&payload.cc) {
            sent_contacts.push(DirectoryContact {
                email: e,
                name: n,
                role: String::new(),
                department: String::new(),
                source: "email".into(),
                updated_at: now_contact_ts.clone(),
            });
        }
    }
    let _ = db.upsert_directory_contacts_batch(&sent_contacts);

    Ok(mail)
}

fn infer_default_tag(_subject: &str) -> String {
    String::new()
}

fn fnv1a_hash(s: &str) -> u64 {
    let mut h: u64 = 0xcbf29ce484222325;
    for b in s.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x100000001b3);
    }
    h
}

/// Decodes RFC 3501 Modified UTF-7 mailbox names (e.g. `&XfJT0ZAB-` -> `已发送`, `&U9dP4TDN-` -> Chinese folder).
pub fn decode_imap_utf7(input: &str) -> String {
    if !input.contains('&') {
        return input.to_string();
    }
    let bytes = input.as_bytes();
    let len = bytes.len();
    let mut out = String::with_capacity(len);
    let mut i = 0usize;

    while i < len {
        if bytes[i] == b'&' {
            if i + 1 < len && bytes[i + 1] == b'-' {
                out.push('&');
                i += 2;
                continue;
            }
            if let Some(dash_rel) = input[i + 1..].find('-') {
                let b64_mod = &input[i + 1..i + 1 + dash_rel];
                let standard_b64: String = b64_mod
                    .chars()
                    .map(|c| if c == ',' { '/' } else { c })
                    .collect();
                if let Ok(raw_bytes) = B64_NO_PAD.decode(standard_b64.as_bytes()) {
                    let utf16_units: Vec<u16> = raw_bytes
                        .chunks_exact(2)
                        .map(|pair| u16::from_be_bytes([pair[0], pair[1]]))
                        .collect();
                    let decoded: String = char::decode_utf16(utf16_units)
                        .map(|r| r.unwrap_or('\u{FFFD}'))
                        .collect();
                    out.push_str(&decoded);
                    i += 1 + dash_rel + 1;
                    continue;
                }
            }
        }
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Encodes a Unicode mailbox name into RFC 3501 Modified UTF-7 (e.g. `测试` -> `&bUuL1Q-`).
pub fn encode_imap_utf7(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    let mut non_ascii: Vec<u16> = Vec::new();

    let flush_non_ascii = |buf: &mut Vec<u16>, dest: &mut String| {
        if buf.is_empty() {
            return;
        }
        let mut bytes = Vec::with_capacity(buf.len() * 2);
        for unit in buf.iter() {
            bytes.extend_from_slice(&unit.to_be_bytes());
        }
        let b64 = B64_NO_PAD.encode(&bytes).replace('/', ",");
        dest.push('&');
        dest.push_str(&b64);
        dest.push('-');
        buf.clear();
    };

    for ch in input.chars() {
        let code = ch as u32;
        if (0x20..=0x7E).contains(&code) {
            flush_non_ascii(&mut non_ascii, &mut out);
            if ch == '&' {
                out.push_str("&-");
            } else {
                out.push(ch);
            }
        } else {
            let mut units = [0u16; 2];
            let encoded = ch.encode_utf16(&mut units);
            non_ascii.extend_from_slice(encoded);
        }
    }
    flush_non_ascii(&mut non_ascii, &mut out);
    out
}

pub(crate) fn classify_imap_folder(raw_name: &str, decoded: &str) -> (String, String) {
    let lower = decoded.trim().to_lowercase();
    let raw_lower = raw_name.trim().to_lowercase();

    if matches!(
        lower.as_str(),
        "sent" | "sent messages" | "sent items" | "sent mail" | "[gmail]/sent mail" | "已发送"
    ) || raw_lower == "&xfjt0zab-"
    {
        return ("sent".into(), "已发送".into());
    }
    if matches!(
        lower.as_str(),
        "drafts" | "draft" | "[gmail]/drafts" | "草稿箱" | "草稿"
    ) {
        return ("drafts".into(), "草稿箱".into());
    }
    if matches!(
        lower.as_str(),
        "junk" | "spam" | "junk e-mail" | "junk email" | "[gmail]/spam" | "垃圾邮件" | "垃圾箱"
    ) {
        return ("junk".into(), "垃圾邮件".into());
    }
    if matches!(
        lower.as_str(),
        "trash" | "deleted messages" | "deleted items" | "[gmail]/trash" | "已删除" | "废纸篓"
    ) {
        return ("trash".into(), "已删除".into());
    }
    if matches!(
        lower.as_str(),
        "archive" | "all mail" | "[gmail]/all mail" | "归档"
    ) {
        return ("archive".into(), "归档".into());
    }

    // User-created custom folder! Strip noisy QQ/Exmail root wrapper like "其他文件夹/" if present
    let clean_display = decoded
        .strip_prefix("其他文件夹/")
        .or_else(|| decoded.strip_prefix("其他文件夹."))
        .or_else(|| decoded.strip_prefix("INBOX/"))
        .or_else(|| decoded.strip_prefix("INBOX."))
        .unwrap_or(decoded)
        .trim()
        .to_string();

    (
        "custom".into(),
        if clean_display.is_empty() {
            decoded.to_string()
        } else {
            clean_display
        },
    )
}

/// Picks the cleanest body text between `text/plain` and `text/html`:
/// - `mail-parser` 0.9 auto-converts `text/html` in `body_text(0)` when no `text/plain` part exists,
///   which can leak raw `<style>` CSS selectors (e.g. `.fix_media, .netease_mail_readhtml ...`).
/// - Whenever `text/plain` looks like raw CSS/HTML noise or contains more U+FFFD replacement chars
///   than `text/html`, prefer our hardened `strip_html_safely(&html)`.
fn extract_clean_body_text(parsed: &mail_parser::Message<'_>) -> String {
    let text_opt = parsed
        .body_text(0)
        .map(|t| strip_css_noise_from_text(&decode_html_entities(&t)));
    let html_opt = parsed.body_html(0).map(|h| strip_html_safely(&h));

    match (text_opt, html_opt) {
        (Some(text), Some(html)) => {
            let text_trimmed = text.trim();
            let html_trimmed = html.trim();
            if text_trimmed.is_empty() {
                return html;
            }
            if !html_trimmed.is_empty() {
                if looks_like_css_or_html_blob(text_trimmed) {
                    return html;
                }
                let text_bad = text.chars().filter(|&c| c == '\u{FFFD}').count();
                if text_bad > 0 {
                    let html_bad = html.chars().filter(|&c| c == '\u{FFFD}').count();
                    if html_bad < text_bad {
                        return html;
                    }
                }
            }
            text
        }
        (Some(text), None) => text,
        (None, Some(html)) => html,
        (None, None) => String::new(),
    }
}

/// Extracts the HTML body part (if present) and resolves safe inline `cid:` raster images
/// (`png`, `jpeg`, `gif`, `webp`) into `data:image/...;base64,...` URLs so embedded images
/// render reliably offline without leaking external requests.
fn extract_clean_body_html(parsed: &mail_parser::Message<'_>) -> Option<String> {
    let raw_html = parsed.body_html(0)?;
    let trimmed = raw_html.trim();
    if trimmed.is_empty() {
        return None;
    }

    // Collect safe inline raster image parts keyed by normalized Content-ID
    let mut cid_map: std::collections::HashMap<String, String> = std::collections::HashMap::new();
    let mut total_inline_bytes: usize = 0;
    const MAX_SINGLE_INLINE_BYTES: usize = 2 * 1024 * 1024;
    const MAX_TOTAL_INLINE_BYTES: usize = 6 * 1024 * 1024;

    for part in &parsed.parts {
        let Some(raw_cid) = part.content_id() else {
            continue;
        };
        let norm_cid = raw_cid
            .trim()
            .trim_start_matches('<')
            .trim_end_matches('>')
            .trim()
            .to_lowercase();
        if norm_cid.is_empty() {
            continue;
        }

        let Some(ct) = part.content_type() else {
            continue;
        };
        if !ct.ctype().eq_ignore_ascii_case("image") {
            continue;
        }
        let subtype = ct.subtype().unwrap_or("").to_lowercase();
        let safe_mime = match subtype.as_str() {
            "png" => "image/png",
            "jpeg" | "jpg" => "image/jpeg",
            "gif" => "image/gif",
            "webp" => "image/webp",
            _ => continue,
        };

        let bytes = part.contents();
        if bytes.is_empty()
            || bytes.len() > MAX_SINGLE_INLINE_BYTES
            || total_inline_bytes + bytes.len() > MAX_TOTAL_INLINE_BYTES
        {
            continue;
        }
        total_inline_bytes += bytes.len();
        let data_url = format!("data:{};base64,{}", safe_mime, B64.encode(bytes));
        cid_map.insert(norm_cid, data_url);
    }

    let resolved = if cid_map.is_empty() {
        trimmed.to_string()
    } else {
        resolve_cid_references(trimmed, &cid_map)
    };

    // Guard against pathologically huge HTML payloads
    const MAX_HTML_BYTES: usize = 8 * 1024 * 1024;
    if resolved.len() > MAX_HTML_BYTES {
        return None;
    }
    Some(resolved)
}

fn resolve_cid_references(
    html: &str,
    cid_map: &std::collections::HashMap<String, String>,
) -> String {
    let bytes = html.as_bytes();
    let len = bytes.len();
    let mut out = String::with_capacity(len);
    let mut i = 0usize;

    while i < len {
        if i + 4 <= len
            && bytes[i].eq_ignore_ascii_case(&b'c')
            && bytes[i + 1].eq_ignore_ascii_case(&b'i')
            && bytes[i + 2].eq_ignore_ascii_case(&b'd')
            && bytes[i + 3] == b':'
        {
            let mut end = i + 4;
            while end < len {
                let b = bytes[end];
                if b == b'"'
                    || b == b'\''
                    || b == b' '
                    || b == b'\t'
                    || b == b'\r'
                    || b == b'\n'
                    || b == b'>'
                    || b == b'<'
                    || b == b')'
                {
                    break;
                }
                end += 1;
            }
            let raw_key = &html[i + 4..end];
            let norm_key = raw_key
                .replace("%40", "@")
                .replace("%2B", "+")
                .replace("%2b", "+")
                .trim_start_matches('<')
                .trim_end_matches('>')
                .to_lowercase();
            if let Some(data_url) = cid_map.get(&norm_key) {
                out.push_str(data_url);
                i = end;
                continue;
            }
        }

        let ch = html[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

/// Repairs CESU-8 / UTF-16 surrogate-pair UTF-8 sequences (e.g. `ED A0 BC ED BE 89` for 🎉)
/// Repairs legacy CJK header encodings (raw 8-bit GBK/GB18030/GB2312/Big5 headers,
/// misdeclared `=?UTF-8?B?...?=` containing GBK bytes, split multi-chunk RFC 2047 tokens)
/// as well as CESU-8 surrogate-pair emojis across raw 8-bit, Quoted-Printable, and Base64 parts.
fn repair_raw_mime_cesu8(raw: &[u8]) -> std::borrow::Cow<'_, [u8]> {
    let mut current = std::borrow::Cow::Borrowed(raw);

    let (step0, c0) = repair_raw_header_encoding(current.as_ref());
    if c0 {
        current = std::borrow::Cow::Owned(step0);
    }

    let (step1, c1) = repair_cesu8_bytes(current.as_ref());
    if c1 {
        current = std::borrow::Cow::Owned(step1);
    }

    let (step2, c2) = repair_qp_cesu8(current.as_ref());
    if c2 {
        current = std::borrow::Cow::Owned(step2);
    }

    let (step4, c4) = repair_base64_mime_parts_cesu8(current.as_ref());
    if c4 {
        current = std::borrow::Cow::Owned(step4);
    }

    current
}

fn find_header_end(raw: &[u8]) -> usize {
    let len = raw.len();
    let mut i = 0usize;
    while i < len {
        if i + 3 < len
            && raw[i] == b'\r'
            && raw[i + 1] == b'\n'
            && raw[i + 2] == b'\r'
            && raw[i + 3] == b'\n'
        {
            return i + 2;
        }
        if i + 1 < len && raw[i] == b'\n' && raw[i + 1] == b'\n' {
            return i + 1;
        }
        i += 1;
    }
    len
}

fn resolve_legacy_header_encoding(charset_lower: &str) -> Option<&'static encoding_rs::Encoding> {
    match charset_lower {
        "gb2312"
        | "gbk"
        | "gb18030"
        | "gb_2312"
        | "gb_2312-80"
        | "gb2312_charset"
        | "csgb2312"
        | "cp936"
        | "ms936"
        | "x-gbk"
        | "chinese" => Some(encoding_rs::GB18030),
        "big5" | "big5-hkscs" | "x-x-big5" => Some(encoding_rs::BIG5),
        "shift_jis" | "shift-jis" | "sjis" | "x-sjis" | "cp932" | "ms932" => {
            Some(encoding_rs::SHIFT_JIS)
        }
        "euc-kr" | "ks_c_5601-1987" | "ksc5601" | "cp949" => Some(encoding_rs::EUC_KR),
        "utf-8" | "utf8" | "us-ascii" | "ascii" => None,
        other => {
            let enc = encoding_rs::Encoding::for_label(other.as_bytes())?;
            if std::ptr::eq(enc, encoding_rs::UTF_8) {
                None
            } else {
                Some(enc)
            }
        }
    }
}

fn decode_legacy_bytes_to_utf8(bytes: &[u8]) -> Option<String> {
    if std::str::from_utf8(bytes).is_ok() {
        return None;
    }
    let (cesu_fixed, cesu_changed) = repair_cesu8_bytes(bytes);
    if cesu_changed {
        if let Ok(s) = String::from_utf8(cesu_fixed) {
            return Some(s);
        }
    }
    for enc in [
        encoding_rs::GB18030,
        encoding_rs::BIG5,
        encoding_rs::SHIFT_JIS,
        encoding_rs::EUC_KR,
    ] {
        let (cow, had_errors) = enc.decode_without_bom_handling(bytes);
        if !had_errors {
            return Some(cow.into_owned());
        }
    }
    let utf8_lossy_bad = String::from_utf8_lossy(bytes)
        .chars()
        .filter(|&c| c == '\u{FFFD}')
        .count();
    let (gb_cow, _) = encoding_rs::GB18030.decode_without_bom_handling(bytes);
    let gb_bad = gb_cow.chars().filter(|&c| c == '\u{FFFD}').count();
    if gb_bad < utf8_lossy_bad {
        return Some(gb_cow.into_owned());
    }
    None
}

fn decode_base64_lenient(payload: &[u8]) -> Option<Vec<u8>> {
    let compact: Vec<u8> = payload
        .iter()
        .copied()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if compact.is_empty() {
        return Some(Vec::new());
    }
    B64.decode(&compact).ok().or_else(|| {
        let trimmed: Vec<u8> = compact.into_iter().filter(|&b| b != b'=').collect();
        B64_NO_PAD.decode(&trimmed).ok()
    })
}

fn decode_rfc2047_q_bytes(payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(payload.len());
    let mut i = 0usize;
    let len = payload.len();
    while i < len {
        if payload[i] == b'_' {
            out.push(b' ');
            i += 1;
        } else if payload[i] == b'=' && i + 2 < len {
            if let (Some(hi), Some(lo)) = (hex_nibble(payload[i + 1]), hex_nibble(payload[i + 2])) {
                out.push((hi << 4) | lo);
                i += 3;
                continue;
            }
            out.push(payload[i]);
            i += 1;
        } else {
            out.push(payload[i]);
            i += 1;
        }
    }
    out
}

fn parse_rfc2047_token(slice: &[u8]) -> Option<(String, u8, &[u8], usize)> {
    if slice.len() < 8 || slice[0] != b'=' || slice[1] != b'?' {
        return None;
    }
    let search_end = slice.len().min(512);
    let window = &slice[..search_end];
    let end_rel = window[2..]
        .windows(2)
        .position(|w| w == b"?=")
        .map(|p| p + 2)?;
    if end_rel <= 6 {
        return None;
    }
    let inner = &window[2..end_rel];
    let q1 = inner.iter().position(|&b| b == b'?')?;
    if q1 == 0 || q1 + 2 >= inner.len() || inner[q1 + 2] != b'?' {
        return None;
    }
    let enc_upper = inner[q1 + 1].to_ascii_uppercase();
    if enc_upper != b'B' && enc_upper != b'Q' {
        return None;
    }
    let payload = &inner[q1 + 3..];
    if payload.iter().any(|&b| b.is_ascii_whitespace() || b == b'?') {
        return None;
    }
    let charset_raw = String::from_utf8_lossy(&inner[..q1]).to_lowercase();
    // Strip optional RFC 2231 language tag (e.g. "gbk*zh-cn" -> "gbk")
    let charset = charset_raw
        .split('*')
        .next()
        .unwrap_or("")
        .trim()
        .to_string();
    if charset.is_empty() {
        return None;
    }
    Some((charset, enc_upper, payload, end_rel + 2))
}

fn repair_raw_8bit_header_lines(headers: &[u8]) -> (Vec<u8>, bool) {
    let mut out = Vec::new();
    let mut changed = false;
    let mut pos = 0usize;
    let len = headers.len();

    while pos < len {
        let nl_rel = headers[pos..].iter().position(|&b| b == b'\n');
        let line_end = match nl_rel {
            Some(r) => pos + r + 1,
            None => len,
        };
        let line = &headers[pos..line_end];
        let body = strip_crlf(line);
        let ending = &line[body.len()..];

        let mut line_fixed: Option<String> = None;
        if body.iter().any(|&b| b >= 0x80) && std::str::from_utf8(body).is_err() {
            line_fixed = decode_legacy_bytes_to_utf8(body);
        }

        if let Some(fixed) = line_fixed {
            if !changed {
                out.reserve(len + 64);
                out.extend_from_slice(&headers[..pos]);
                changed = true;
            }
            out.extend_from_slice(fixed.as_bytes());
            out.extend_from_slice(ending);
        } else if changed {
            out.extend_from_slice(line);
        }

        pos = line_end;
    }

    (out, changed)
}

fn repair_raw_header_encoding(raw: &[u8]) -> (Vec<u8>, bool) {
    let header_end = find_header_end(raw);
    let mut header_cow = std::borrow::Cow::Borrowed(&raw[..header_end]);
    let mut any_changed = false;

    let (h1, c1) = repair_raw_8bit_header_lines(header_cow.as_ref());
    if c1 {
        header_cow = std::borrow::Cow::Owned(h1);
        any_changed = true;
    }

    let (h2, c2) = repair_rfc2047_headers(header_cow.as_ref());
    if c2 {
        header_cow = std::borrow::Cow::Owned(h2);
        any_changed = true;
    }

    if !any_changed {
        return (Vec::new(), false);
    }

    let mut out = Vec::with_capacity(header_cow.len() + (raw.len() - header_end));
    out.extend_from_slice(header_cow.as_ref());
    out.extend_from_slice(&raw[header_end..]);
    (out, true)
}

fn decode_cesu8_pair(b: &[u8]) -> Option<char> {
    if b.len() < 6 {
        return None;
    }
    if b[0] == 0xED
        && (0xA0..=0xAF).contains(&b[1])
        && (0x80..=0xBF).contains(&b[2])
        && b[3] == 0xED
        && (0xB0..=0xBF).contains(&b[4])
        && (0x80..=0xBF).contains(&b[5])
    {
        let high = ((b[0] as u32 & 0x0F) << 12)
            | ((b[1] as u32 & 0x3F) << 6)
            | (b[2] as u32 & 0x3F);
        let low = ((b[3] as u32 & 0x0F) << 12)
            | ((b[4] as u32 & 0x3F) << 6)
            | (b[5] as u32 & 0x3F);
        let cp = 0x10000 + ((high - 0xD800) << 10) + (low - 0xDC00);
        return char::from_u32(cp);
    }
    None
}

fn repair_cesu8_bytes(input: &[u8]) -> (Vec<u8>, bool) {
    let mut out = Vec::new();
    let mut changed = false;
    let mut i = 0usize;
    let len = input.len();

    while i < len {
        if input[i] == 0xED && i + 5 < len {
            if let Some(ch) = decode_cesu8_pair(&input[i..i + 6]) {
                if !changed {
                    out.reserve(len);
                    out.extend_from_slice(&input[..i]);
                    changed = true;
                }
                let mut buf = [0u8; 4];
                out.extend_from_slice(ch.encode_utf8(&mut buf).as_bytes());
                i += 6;
                continue;
            }
        }
        if changed {
            out.push(input[i]);
        }
        i += 1;
    }
    (out, changed)
}

fn hex_nibble(b: u8) -> Option<u8> {
    match b {
        b'0'..=b'9' => Some(b - b'0'),
        b'a'..=b'f' => Some(b - b'a' + 10),
        b'A'..=b'F' => Some(b - b'A' + 10),
        _ => None,
    }
}

/// Reads 6 Quoted-Printable `=XX` bytes (skipping soft line breaks `=\r\n` / `=\n`) starting at `start`.
fn read_six_qp_bytes(input: &[u8], start: usize) -> Option<([u8; 6], usize)> {
    let mut bytes = [0u8; 6];
    let mut idx = start;
    let len = input.len();
    for slot in &mut bytes {
        loop {
            if idx + 1 < len && input[idx] == b'=' && input[idx + 1] == b'\n' {
                idx += 2;
                continue;
            }
            if idx + 2 < len && input[idx] == b'=' && input[idx + 1] == b'\r' && input[idx + 2] == b'\n' {
                idx += 3;
                continue;
            }
            break;
        }
        if idx + 2 >= len || input[idx] != b'=' {
            return None;
        }
        let hi = hex_nibble(input[idx + 1])?;
        let lo = hex_nibble(input[idx + 2])?;
        *slot = (hi << 4) | lo;
        idx += 3;
    }
    Some((bytes, idx))
}

fn repair_qp_cesu8(input: &[u8]) -> (Vec<u8>, bool) {
    let mut out = Vec::new();
    let mut changed = false;
    let mut i = 0usize;
    let len = input.len();

    while i < len {
        if input[i] == b'=' && i + 2 < len {
            if let (Some(h), Some(l)) = (hex_nibble(input[i + 1]), hex_nibble(input[i + 2])) {
                if ((h << 4) | l) == 0xED {
                    if let Some((six, next_idx)) = read_six_qp_bytes(input, i) {
                        if let Some(ch) = decode_cesu8_pair(&six) {
                            if !changed {
                                out.reserve(len);
                                out.extend_from_slice(&input[..i]);
                                changed = true;
                            }
                            let mut buf = [0u8; 4];
                            for &b in ch.encode_utf8(&mut buf).as_bytes() {
                                out.extend_from_slice(format!("={:02X}", b).as_bytes());
                            }
                            i = next_idx;
                            continue;
                        }
                    }
                }
            }
        }
        if changed {
            out.push(input[i]);
        }
        i += 1;
    }
    (out, changed)
}

fn repair_rfc2047_headers(input: &[u8]) -> (Vec<u8>, bool) {
    let mut out = Vec::new();
    let mut changed = false;
    let mut i = 0usize;
    let len = input.len();

    while i < len {
        if input[i] == b'=' && i + 8 <= len && input[i + 1] == b'?' {
            if let Some((charset, enc, first_payload, first_consumed)) =
                parse_rfc2047_token(&input[i..])
            {
                let mut combined_bytes: Vec<u8> = Vec::new();
                let mut token_count = 0usize;
                let mut any_chunk_invalid_utf8 = false;
                let mut run_end = i;

                let decode_chunk = |e: u8, p: &[u8]| -> Option<Vec<u8>> {
                    if e == b'B' {
                        decode_base64_lenient(p)
                    } else {
                        Some(decode_rfc2047_q_bytes(p))
                    }
                };

                if let Some(first_bytes) = decode_chunk(enc, first_payload) {
                    if std::str::from_utf8(&first_bytes).is_err() {
                        any_chunk_invalid_utf8 = true;
                    }
                    combined_bytes.extend_from_slice(&first_bytes);
                    token_count = 1;
                    run_end = i + first_consumed;

                    // Merge adjacent RFC 2047 tokens with identical charset & encoding separated only by linear whitespace
                    loop {
                        let mut ws_end = run_end;
                        while ws_end < len
                            && matches!(input[ws_end], b' ' | b'\t' | b'\r' | b'\n')
                        {
                            ws_end += 1;
                        }
                        if ws_end >= len || input[ws_end] != b'=' {
                            break;
                        }
                        if let Some((next_cs, next_enc, next_payload, next_consumed)) =
                            parse_rfc2047_token(&input[ws_end..])
                        {
                            if next_cs == charset && next_enc == enc {
                                if let Some(next_bytes) = decode_chunk(next_enc, next_payload) {
                                    if std::str::from_utf8(&next_bytes).is_err() {
                                        any_chunk_invalid_utf8 = true;
                                    }
                                    combined_bytes.extend_from_slice(&next_bytes);
                                    token_count += 1;
                                    run_end = ws_end + next_consumed;
                                    continue;
                                }
                            }
                        }
                        break;
                    }
                }

                if token_count > 0 {
                    let mut replacement_utf8: Option<String> = None;

                    if charset == "utf-8" || charset == "utf8" {
                        let (cesu_fixed, cesu_changed) = repair_cesu8_bytes(&combined_bytes);
                        if cesu_changed {
                            if let Ok(s) = String::from_utf8(cesu_fixed) {
                                replacement_utf8 = Some(s);
                            }
                        } else if std::str::from_utf8(&combined_bytes).is_err() {
                            // Misdeclared UTF-8 RFC 2047 token actually carrying GBK/GB18030/CJK bytes
                            replacement_utf8 = decode_legacy_bytes_to_utf8(&combined_bytes);
                        } else if token_count > 1 && any_chunk_invalid_utf8 {
                            // Split UTF-8 multi-byte sequence across adjacent encoded-words
                            if let Ok(s) = std::str::from_utf8(&combined_bytes) {
                                replacement_utf8 = Some(s.to_string());
                            }
                        }
                    } else if let Some(legacy_enc) = resolve_legacy_header_encoding(&charset) {
                        let (cow, had_errors) =
                            legacy_enc.decode_without_bom_handling(&combined_bytes);
                        if had_errors {
                            if let Ok(utf8_ok) = std::str::from_utf8(&combined_bytes) {
                                replacement_utf8 = Some(utf8_ok.to_string());
                            } else {
                                replacement_utf8 = Some(cow.into_owned());
                            }
                        } else {
                            replacement_utf8 = Some(cow.into_owned());
                        }
                    }

                    if let Some(clean_utf8) = replacement_utf8 {
                        if !changed {
                            out.reserve(len + 64);
                            out.extend_from_slice(&input[..i]);
                            changed = true;
                        }
                        out.extend_from_slice(b"=?UTF-8?B?");
                        out.extend_from_slice(B64.encode(clean_utf8.as_bytes()).as_bytes());
                        out.extend_from_slice(b"?=");
                        i = run_end;
                        continue;
                    }
                }
            }
        }

        if changed {
            out.push(input[i]);
        }
        i += 1;
    }

    (out, changed)
}

fn repair_base64_mime_parts_cesu8(input: &[u8]) -> (Vec<u8>, bool) {
    let mut out = Vec::with_capacity(input.len());
    let mut any_changed = false;

    let mut in_headers = true;
    let mut is_base64 = false;
    let mut saw_content_type = false;
    let mut is_text = false;
    let mut b64_buf: Vec<u8> = Vec::new();

    let flush_b64_buf = |buf: &mut Vec<u8>, out: &mut Vec<u8>, any_changed: &mut bool| {
        if buf.is_empty() {
            return;
        }
        let compact: Vec<u8> = buf
            .iter()
            .copied()
            .filter(|b| !b.is_ascii_whitespace())
            .collect();
        let decoded_opt = B64.decode(&compact).ok().or_else(|| {
            let trimmed: Vec<u8> = compact.iter().copied().filter(|&b| b != b'=').collect();
            B64_NO_PAD.decode(&trimmed).ok()
        });
        if let Some(decoded) = decoded_opt {
            let (fixed, was_fixed) = repair_cesu8_bytes(&decoded);
            if was_fixed {
                let reencoded = B64.encode(&fixed);
                for chunk in reencoded.as_bytes().chunks(76) {
                    out.extend_from_slice(chunk);
                    out.extend_from_slice(b"\r\n");
                }
                *any_changed = true;
                buf.clear();
                return;
            }
        }
        out.extend_from_slice(buf);
        buf.clear();
    };

    let mut pos = 0usize;
    let len = input.len();

    while pos < len {
        let nl_rel = input[pos..].iter().position(|&b| b == b'\n');
        let line_end = match nl_rel {
            Some(r) => pos + r + 1,
            None => len,
        };
        let line = &input[pos..line_end];
        pos = line_end;

        let trimmed_line = strip_crlf(line);

        if trimmed_line.starts_with(b"--") && trimmed_line.len() >= 4 {
            flush_b64_buf(&mut b64_buf, &mut out, &mut any_changed);
            out.extend_from_slice(line);
            in_headers = true;
            is_base64 = false;
            saw_content_type = false;
            is_text = false;
            continue;
        }

        if in_headers {
            out.extend_from_slice(line);
            if trimmed_line.is_empty() {
                in_headers = false;
                if !saw_content_type {
                    is_text = true;
                }
            } else {
                let lower = String::from_utf8_lossy(trimmed_line).to_lowercase();
                if lower.starts_with("content-transfer-encoding:") && lower.contains("base64") {
                    is_base64 = true;
                } else if lower.starts_with("content-type:") {
                    saw_content_type = true;
                    if lower.contains("text/") {
                        is_text = true;
                    }
                }
            }
            continue;
        }

        if is_base64 && is_text {
            b64_buf.extend_from_slice(line);
        } else {
            out.extend_from_slice(line);
        }
    }

    flush_b64_buf(&mut b64_buf, &mut out, &mut any_changed);
    (out, any_changed)
}

fn strip_crlf(line: &[u8]) -> &[u8] {
    let mut end = line.len();
    while end > 0 && (line[end - 1] == b'\r' || line[end - 1] == b'\n') {
        end -= 1;
    }
    &line[..end]
}

/// Case-insensitive search for a strictly-ASCII byte needle inside a UTF-8 `&str`.
/// Because ASCII bytes (< 0x80) never appear inside multi-byte UTF-8 sequences,
/// any returned index is guaranteed to be a valid UTF-8 character boundary.
fn find_ascii_ci(haystack: &str, needle_ascii: &[u8]) -> Option<usize> {
    let h = haystack.as_bytes();
    let n = needle_ascii.len();
    if n == 0 || n > h.len() {
        return None;
    }
    for idx in 0..=h.len() - n {
        if h[idx..idx + n].eq_ignore_ascii_case(needle_ascii) {
            return Some(idx);
        }
    }
    None
}

fn matches_open_tag(bytes: &[u8], tag_ascii: &[u8]) -> bool {
    // Expects `bytes` starting right after `<`
    let n = tag_ascii.len();
    if bytes.len() < n || !bytes[..n].eq_ignore_ascii_case(tag_ascii) {
        return false;
    }
    matches!(
        bytes.get(n),
        None | Some(b'>') | Some(b'/') | Some(b' ') | Some(b'\t') | Some(b'\r') | Some(b'\n')
    )
}

pub(crate) fn looks_like_css_or_html_line(line: &str) -> bool {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return false;
    }
    let lower = trimmed.to_lowercase();
    if lower.starts_with("@media")
        || lower.starts_with("@import")
        || lower.starts_with("@font-face")
        || lower.starts_with("@keyframes")
        || lower.starts_with("<!doctype")
        || lower.starts_with("<html")
        || lower.starts_with("<style")
        || lower.starts_with("<head")
        || lower.starts_with("<!--")
        || lower.starts_with("/*")
    {
        return true;
    }
    // CSS rule blocks (e.g. `.fix_media, .netease_mail_readhtml .ntes-edm-desktop { display: none; }`)
    if (lower.contains('{') || lower.contains('}'))
        && (lower.contains("display:")
            || lower.contains("font-size:")
            || lower.contains("font-family:")
            || lower.contains("margin:")
            || lower.contains("padding:")
            || lower.contains("width:")
            || lower.contains("height:")
            || lower.contains("background")
            || lower.contains("line-height:")
            || lower.contains("text-align:")
            || lower.contains("!important")
            || lower.contains("-webkit-")
            || lower.contains("-ms-"))
    {
        return true;
    }
    // Truncated CSS selector lists at the start of a preview (e.g. `.fix_media, .netease_mail_readhtml .ntes-edm-desktop ...`)
    if lower.starts_with('.') || lower.starts_with('#') {
        let mut chars = lower[1..].chars();
        if let Some(first) = chars.next() {
            if first.is_ascii_alphabetic() || first == '_' || first == '-' {
                let has_css_clue = lower.contains(", .")
                    || lower.contains(" .")
                    || lower.contains('{')
                    || lower.contains('}')
                    || lower.contains("netease")
                    || lower.contains("readhtml")
                    || lower.contains("edm")
                    || lower.contains("media")
                    || lower.contains("wrapper")
                    || lower.contains("container")
                    || lower.contains("!important");
                let has_cjk = trimmed.chars().any(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c));
                if has_css_clue && !has_cjk {
                    return true;
                }
            }
        }
    }
    false
}

pub(crate) fn looks_like_css_or_html_blob(text: &str) -> bool {
    let first_non_empty = text.lines().map(|l| l.trim()).find(|l| !l.is_empty());
    if let Some(first) = first_non_empty {
        if looks_like_css_or_html_line(first) {
            return true;
        }
    }
    let trimmed = text.trim();
    let lower = trimmed.to_lowercase();
    if lower.starts_with("<!doctype") || lower.starts_with("<html") || lower.starts_with("<style") {
        return true;
    }
    false
}

fn strip_css_noise_from_text(text: &str) -> String {
    // Also strip inline `<style>...</style>` or `<!--...-->` if a text/plain part literally embedded HTML
    let cleaned = if text.contains("<style") || text.contains("<STYLE") || text.contains("<!--") {
        strip_html_safely(text)
    } else {
        text.to_string()
    };

    let mut out_lines: Vec<&str> = Vec::new();
    let mut brace_depth: i32 = 0;

    for raw_line in cleaned.lines() {
        let trimmed = raw_line.trim();
        if trimmed.is_empty() {
            continue;
        }

        if brace_depth > 0 {
            let opens = trimmed.bytes().filter(|&b| b == b'{').count() as i32;
            let closes = trimmed.bytes().filter(|&b| b == b'}').count() as i32;
            brace_depth = (brace_depth + opens - closes).max(0);
            continue;
        }

        if looks_like_css_or_html_line(trimmed) {
            let opens = trimmed.bytes().filter(|&b| b == b'{').count() as i32;
            let closes = trimmed.bytes().filter(|&b| b == b'}').count() as i32;
            if opens > closes {
                brace_depth = opens - closes;
            }
            continue;
        }

        // Skip standalone selector lines opening a multi-line CSS block (`body, table, td {`)
        if trimmed.ends_with('{') && !trimmed.chars().any(|c| ('\u{4E00}'..='\u{9FFF}').contains(&c))
        {
            let opens = trimmed.bytes().filter(|&b| b == b'{').count() as i32;
            let closes = trimmed.bytes().filter(|&b| b == b'}').count() as i32;
            if opens > closes {
                brace_depth = opens - closes;
                continue;
            }
        }

        out_lines.push(trimmed);
    }

    out_lines.join("\n")
}

/// Safe, zero-dependency HTML-to-plain-text extractor so untrusted HTML emails
/// are never injected into the DOM as raw HTML and `<style>`/`<script>`/`<head>`/comments
/// never leak CSS selectors into email previews.
pub(crate) fn strip_html_safely(html: &str) -> String {
    let bytes = html.as_bytes();
    let len = bytes.len();
    let mut out = String::with_capacity(len / 2);
    let mut i = 0usize;

    const SKIP_BLOCKS: &[(&[u8], &[u8])] = &[
        (b"style", b"</style"),
        (b"script", b"</script"),
        (b"head", b"</head"),
        (b"title", b"</title"),
        (b"noscript", b"</noscript"),
        (b"template", b"</template"),
        (b"svg", b"</svg"),
    ];

    while i < len {
        if bytes[i] == b'<' {
            let after_lt = &bytes[i + 1..];

            // 1. HTML comments (including `<!--[if mso]>...<![endif]-->`)
            if after_lt.starts_with(b"!--") {
                if let Some(end_rel) = find_ascii_ci(&html[i + 4..], b"-->") {
                    i += 4 + end_rel + 3;
                    continue;
                } else {
                    break;
                }
            }

            // 2. Non-content blocks (`<style>`, `<script>`, `<head>`, `<title>`, `<svg>`, etc.)
            let mut skipped_block = false;
            for &(open_tag, close_tag) in SKIP_BLOCKS {
                if matches_open_tag(after_lt, open_tag) {
                    if let Some(close_rel) = find_ascii_ci(&html[i + 1..], close_tag) {
                        let close_start = i + 1 + close_rel + close_tag.len();
                        if let Some(gt_rel) = bytes[close_start..].iter().position(|&b| b == b'>') {
                            i = close_start + gt_rel + 1;
                        } else {
                            i = len;
                        }
                    } else {
                        i = len;
                    }
                    out.push('\n');
                    skipped_block = true;
                    break;
                }
            }
            if skipped_block {
                continue;
            }

            // 3. Regular HTML tags
            if let Some(gt_rel) = bytes[i + 1..].iter().position(|&b| b == b'>') {
                let tag_inner = html[i + 1..i + 1 + gt_rel].trim();
                let tag_bytes = tag_inner.as_bytes();
                if matches_open_tag(tag_bytes, b"img") {
                    if let Some(alt_text) = extract_img_emoji_alt(tag_inner) {
                        out.push_str(&alt_text);
                    }
                } else if matches_open_tag(tag_bytes, b"br")
                    || matches_open_tag(tag_bytes, b"hr")
                    || matches_open_tag(tag_bytes, b"/p")
                    || matches_open_tag(tag_bytes, b"/div")
                    || matches_open_tag(tag_bytes, b"/li")
                    || matches_open_tag(tag_bytes, b"/tr")
                    || matches_open_tag(tag_bytes, b"/td")
                    || matches_open_tag(tag_bytes, b"/th")
                    || matches_open_tag(tag_bytes, b"/blockquote")
                    || matches_open_tag(tag_bytes, b"/section")
                    || matches_open_tag(tag_bytes, b"/h1")
                    || matches_open_tag(tag_bytes, b"/h2")
                    || matches_open_tag(tag_bytes, b"/h3")
                    || matches_open_tag(tag_bytes, b"/h4")
                    || matches_open_tag(tag_bytes, b"/h5")
                    || matches_open_tag(tag_bytes, b"/h6")
                {
                    out.push('\n');
                }
                i += 1 + gt_rel + 1;
                continue;
            }
        }

        if let Some(ch) = html[i..].chars().next() {
            out.push(ch);
            i += ch.len_utf8();
        } else {
            break;
        }
    }

    let decoded = decode_html_entities(&out);
    // Final pass to filter out any stray CSS lines (e.g. from broken markup)
    decoded
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !looks_like_css_or_html_line(l))
        .collect::<Vec<_>>()
        .join("\n")
}

/// Preserves short emoji/expression alt text on inline `<img>` tags (e.g. WeCom/QQ emoji images).
fn extract_img_emoji_alt(tag_inner: &str) -> Option<String> {
    let alt_pos = tag_inner
        .as_bytes()
        .windows(4)
        .position(|w| w.eq_ignore_ascii_case(b"alt="))?;
    let rest = &tag_inner[alt_pos + 4..];
    let (quote, after_q) = if let Some(s) = rest.strip_prefix('"') {
        ('"', s)
    } else if let Some(s) = rest.strip_prefix('\'') {
        ('\'', s)
    } else {
        return None;
    };
    let end = after_q.find(quote)?;
    let val = decode_html_entities(after_q[..end].trim());
    let char_len = val.chars().count();
    if char_len == 0 || char_len > 10 {
        return None;
    }
    let val_lower = val.to_lowercase();
    if val_lower.contains(".png")
        || val_lower.contains(".jpg")
        || val_lower.contains(".gif")
        || val_lower == "image"
        || val_lower == "img"
        || val_lower == "logo"
    {
        return None;
    }
    let has_emoji = val.chars().any(|c| (c as u32) >= 0x2600);
    let is_bracket_expr = val.starts_with('[') && val.ends_with(']');
    if has_emoji || is_bracket_expr {
        Some(val)
    } else {
        None
    }
}

pub fn decode_html_entities(input: &str) -> String {
    let mut cur = input.replace('\u{00a0}', " ");
    for _ in 0..3 {
        if !cur.contains('&') {
            break;
        }
        let named = cur
            .replace("&amp;", "&")
            .replace("&AMP;", "&")
            .replace("&nbsp;", " ")
            .replace("&NBSP;", " ")
            .replace("&Nbsp;", " ")
            .replace("&ensp;", " ")
            .replace("&emsp;", " ")
            .replace("&thinsp;", " ")
            .replace("&lt;", "<")
            .replace("&gt;", ">")
            .replace("&quot;", "\"")
            .replace("&apos;", "'")
            .replace("&mdash;", "—")
            .replace("&ndash;", "–")
            .replace("&hellip;", "…");
        let next = decode_numeric_html_entities(&named);
        if next == cur {
            break;
        }
        cur = next;
    }
    cur
}

/// Decodes decimal (`&#127881;`) and hex (`&#x1F389;`) numeric HTML entities,
/// including combining UTF-16 surrogate pairs (`&#55356;&#57225;` / `&#xD83C;&#xDF89;`) into emoji.
fn decode_numeric_html_entities(input: &str) -> String {
    if !input.contains("&#") {
        return input.to_string();
    }
    let mut out = String::with_capacity(input.len());
    let mut pending_high_surrogate: Option<u32> = None;
    let bytes = input.as_bytes();
    let len = bytes.len();
    let mut i = 0usize;

    while i < len {
        if bytes[i] == b'&' && i + 2 < len && bytes[i + 1] == b'#' {
            if let Some(semi_rel) = input[i + 2..].find(';') {
                if semi_rel >= 1 && semi_rel <= 10 {
                    let body = &input[i + 2..i + 2 + semi_rel];
                    let parsed_code = if let Some(hex) = body.strip_prefix('x').or_else(|| body.strip_prefix('X')) {
                        u32::from_str_radix(hex, 16).ok()
                    } else {
                        body.parse::<u32>().ok()
                    };

                    if let Some(code) = parsed_code {
                        if (0xD800..=0xDBFF).contains(&code) {
                            pending_high_surrogate = Some(code);
                            i += 2 + semi_rel + 1;
                            continue;
                        }
                        if (0xDC00..=0xDFFF).contains(&code) {
                            if let Some(high) = pending_high_surrogate.take() {
                                let cp = 0x10000 + ((high - 0xD800) << 10) + (code - 0xDC00);
                                if let Some(ch) = char::from_u32(cp) {
                                    out.push(ch);
                                    i += 2 + semi_rel + 1;
                                    continue;
                                }
                            }
                        } else {
                            pending_high_surrogate = None;
                            if code == 0xA0 {
                                out.push(' ');
                                i += 2 + semi_rel + 1;
                                continue;
                            }
                            if code >= 0x20 {
                                if let Some(ch) = char::from_u32(code) {
                                    out.push(ch);
                                    i += 2 + semi_rel + 1;
                                    continue;
                                }
                            }
                        }
                    }
                }
            }
        }
        pending_high_surrogate = None;
        let ch = input[i..].chars().next().unwrap();
        out.push(ch);
        i += ch.len_utf8();
    }
    out
}

#[allow(dead_code)]
enum IdleSessionExit {
    Stopped,
    Unsupported,
    Disconnected(String),
}

fn escape_imap_quoted(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for ch in input.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\r' | '\n' => {}
            _ => out.push(ch),
        }
    }
    out
}

fn is_tagged_line(line: &str, tag: &str) -> bool {
    let trimmed = line.trim_start();
    matches!(
        trimmed.strip_prefix(tag),
        Some(rest) if rest.starts_with(' ') || rest.starts_with('\t')
    )
}

fn is_tagged_ok(line: &str, tag: &str) -> bool {
    let trimmed = line.trim_start();
    if let Some(rest) = trimmed.strip_prefix(tag) {
        let status = rest.trim_start();
        status
            .as_bytes()
            .get(..2)
            .map(|b| b.eq_ignore_ascii_case(b"OK"))
            .unwrap_or(false)
    } else {
        false
    }
}

fn line_advertises_idle(line: &str) -> bool {
    if !line.to_ascii_uppercase().contains("CAPABILITY") {
        return false;
    }
    line.split_whitespace()
        .any(|tok| tok.trim_matches(|c| c == '[' || c == ']' || c == '(' || c == ')').eq_ignore_ascii_case("IDLE"))
}

fn parse_untagged_exists_or_recent(line: &str) -> Option<(u32, bool)> {
    let trimmed = line.trim();
    let rest = trimmed.strip_prefix('*')?.trim_start();
    let mut parts = rest.split_whitespace();
    let num_str = parts.next()?;
    let kind = parts.next()?;
    let count = num_str.parse::<u32>().ok()?;
    if kind.eq_ignore_ascii_case("EXISTS") {
        Some((count, false))
    } else if kind.eq_ignore_ascii_case("RECENT") {
        Some((count, true))
    } else {
        None
    }
}

fn open_raw_imap_tls(
    host: &str,
    port: u16,
) -> Result<std::io::BufReader<StreamOwned<ClientConnection, TcpStream>>, String> {
    let addrs: Vec<_> = (host, port)
        .to_socket_addrs()
        .map_err(|e| format!("解析服务器 {} 失败: {}", host, e))?
        .collect();
    if addrs.is_empty() {
        return Err(format!("未解析到服务器 {} 的网络地址", host));
    }
    let mut last_err = None;
    let mut tcp_opt = None;
    for addr in addrs {
        match TcpStream::connect_timeout(&addr, Duration::from_secs(15)) {
            Ok(stream) => {
                tcp_opt = Some(stream);
                break;
            }
            Err(e) => {
                last_err = Some(e);
            }
        }
    }
    let tcp = tcp_opt.ok_or_else(|| {
        format!(
            "无法连接 IMAP IDLE {}:{} ({})",
            host,
            port,
            last_err
                .map(|e| e.to_string())
                .unwrap_or_else(|| "连接超时".into())
        )
    })?;
    let _ = tcp.set_read_timeout(Some(Duration::from_secs(2)));
    let _ = tcp.set_write_timeout(Some(Duration::from_secs(15)));

    let server_name = ServerName::try_from(host.to_string())
        .map_err(|_| format!("无效的 IMAP 服务器主机名: {}", host))?;
    let conn = ClientConnection::new(imap_tls_config(), server_name)
        .map_err(|e| format!("IMAP IDLE TLS 初始化失败: {}", e))?;
    let stream = StreamOwned::new(conn, tcp);
    Ok(std::io::BufReader::new(stream))
}

fn read_imap_line_interruptible<R: std::io::BufRead>(
    reader: &mut R,
    partial: &mut Vec<u8>,
    stop_flag: &AtomicBool,
    deadline: Instant,
    last_wall: &mut std::time::SystemTime,
) -> Result<Option<String>, String> {
    loop {
        if stop_flag.load(Ordering::Relaxed) {
            return Ok(None);
        }
        if Instant::now() >= deadline {
            return Ok(None);
        }

        match reader.read_until(b'\n', partial) {
            Ok(0) => return Err("IMAP IDLE 连接已被服务器关闭".into()),
            Ok(_) => {
                *last_wall = std::time::SystemTime::now();
                if partial.ends_with(b"\n") || partial.len() >= 65_536 {
                    let bytes = std::mem::take(partial);
                    return Ok(Some(String::from_utf8_lossy(&bytes).into_owned()));
                }
            }
            Err(e) if e.kind() == io::ErrorKind::Interrupted => continue,
            Err(e)
                if e.kind() == io::ErrorKind::WouldBlock
                    || e.kind() == io::ErrorKind::TimedOut =>
            {
                let now_wall = std::time::SystemTime::now();
                if let Ok(delta) = now_wall.duration_since(*last_wall) {
                    if delta > Duration::from_secs(30) {
                        return Err("检测到系统休眠或时间跳变，重建 IDLE 连接".into());
                    }
                }
                *last_wall = now_wall;
                if stop_flag.load(Ordering::Relaxed) || Instant::now() >= deadline {
                    return Ok(None);
                }
            }
            Err(e) => return Err(format!("IMAP IDLE 读取异常: {}", e)),
        }
    }
}

fn send_imap_raw(
    reader: &mut std::io::BufReader<StreamOwned<ClientConnection, TcpStream>>,
    cmd: &str,
) -> Result<(), String> {
    reader
        .get_mut()
        .write_all(cmd.as_bytes())
        .map_err(|e| format!("IMAP IDLE 发送失败: {}", e))?;
    reader
        .get_mut()
        .flush()
        .map_err(|e| format!("IMAP IDLE 刷新失败: {}", e))
}

fn read_until_tag(
    reader: &mut std::io::BufReader<StreamOwned<ClientConnection, TcpStream>>,
    partial: &mut Vec<u8>,
    tag: &str,
    stop_flag: &AtomicBool,
    timeout: Duration,
    last_wall: &mut std::time::SystemTime,
) -> Result<Vec<String>, String> {
    let deadline = Instant::now() + timeout;
    let mut lines = Vec::new();
    loop {
        match read_imap_line_interruptible(reader, partial, stop_flag, deadline, last_wall)? {
            Some(line) => {
                let done = is_tagged_line(&line, tag);
                lines.push(line);
                if done {
                    return Ok(lines);
                }
            }
            None => {
                if stop_flag.load(Ordering::Relaxed) {
                    return Err("STOPPED".into());
                }
                return Err(format!("等待 IMAP 命令 {} 响应超时", tag));
            }
        }
    }
}

fn run_single_idle_session<F>(
    host: &str,
    port: u16,
    email: &str,
    auth_code: &str,
    stop_flag: &AtomicBool,
    idle_active: &AtomicBool,
    on_connected_ready: &mut bool,
    on_trigger: &mut F,
) -> IdleSessionExit
where
    F: FnMut(),
{
    let mut reader = match open_raw_imap_tls(host, port) {
        Ok(r) => r,
        Err(e) => return IdleSessionExit::Disconnected(e),
    };
    let mut partial: Vec<u8> = Vec::with_capacity(256);
    let mut last_wall = std::time::SystemTime::now();

    // 1. Read server greeting (* OK ...)
    let greeting = match read_imap_line_interruptible(
        &mut reader,
        &mut partial,
        stop_flag,
        Instant::now() + Duration::from_secs(15),
        &mut last_wall,
    ) {
        Ok(Some(line)) => line,
        Ok(None) => {
            return if stop_flag.load(Ordering::Relaxed) {
                IdleSessionExit::Stopped
            } else {
                IdleSessionExit::Disconnected("等待服务器欢迎消息超时".into())
            };
        }
        Err(e) => return IdleSessionExit::Disconnected(e),
    };
    let mut supports_idle = line_advertises_idle(&greeting);

    // 2. LOGIN
    let login_cmd = format!(
        "L1 LOGIN \"{}\" \"{}\"\r\n",
        escape_imap_quoted(email),
        escape_imap_quoted(auth_code)
    );
    if let Err(e) = send_imap_raw(&mut reader, &login_cmd) {
        return IdleSessionExit::Disconnected(e);
    }
    let login_lines = match read_until_tag(
        &mut reader,
        &mut partial,
        "L1",
        stop_flag,
        Duration::from_secs(20),
        &mut last_wall,
    ) {
        Ok(lines) => lines,
        Err(e) if e == "STOPPED" => return IdleSessionExit::Stopped,
        Err(e) => return IdleSessionExit::Disconnected(e),
    };
    for l in &login_lines {
        if line_advertises_idle(l) {
            supports_idle = true;
        }
    }
    if !login_lines.last().map(|l| is_tagged_ok(l, "L1")).unwrap_or(false) {
        return IdleSessionExit::Disconnected("IMAP IDLE 登录失败".into());
    }

    // 3. RFC 2971 ID (required by NetEase 163/126 before SELECT)
    let id_cmd = "L2 ID (\"name\" \"LinenMail\" \"version\" \"1.0.1\" \"vendor\" \"LinenMail\" \"support-email\" \"support@linenmail.cn\")\r\n";
    if send_imap_raw(&mut reader, id_cmd).is_ok() {
        let _ = read_until_tag(
            &mut reader,
            &mut partial,
            "L2",
            stop_flag,
            Duration::from_secs(10),
            &mut last_wall,
        );
    }

    // 4. CAPABILITY check (if IDLE wasn't already advertised in greeting/login)
    if !supports_idle {
        if let Err(e) = send_imap_raw(&mut reader, "L3 CAPABILITY\r\n") {
            return IdleSessionExit::Disconnected(e);
        }
        let cap_lines = match read_until_tag(
            &mut reader,
            &mut partial,
            "L3",
            stop_flag,
            Duration::from_secs(10),
            &mut last_wall,
        ) {
            Ok(lines) => lines,
            Err(e) if e == "STOPPED" => return IdleSessionExit::Stopped,
            Err(e) => return IdleSessionExit::Disconnected(e),
        };
        for l in &cap_lines {
            if line_advertises_idle(l) {
                supports_idle = true;
            }
        }
        if !supports_idle {
            let _ = send_imap_raw(&mut reader, "L9 LOGOUT\r\n");
            return IdleSessionExit::Unsupported;
        }
    }

    // 5. SELECT INBOX
    if let Err(e) = send_imap_raw(&mut reader, "L4 SELECT INBOX\r\n") {
        return IdleSessionExit::Disconnected(e);
    }
    let select_lines = match read_until_tag(
        &mut reader,
        &mut partial,
        "L4",
        stop_flag,
        Duration::from_secs(15),
        &mut last_wall,
    ) {
        Ok(lines) => lines,
        Err(e) if e == "STOPPED" => return IdleSessionExit::Stopped,
        Err(e) => return IdleSessionExit::Disconnected(e),
    };
    if !select_lines.last().map(|l| is_tagged_ok(l, "L4")).unwrap_or(false) {
        return IdleSessionExit::Disconnected("IMAP IDLE 打开 INBOX 失败".into());
    }
    let mut last_exists: Option<u32> = None;
    for l in &select_lines {
        if let Some((count, false)) = parse_untagged_exists_or_recent(l) {
            last_exists = Some(count);
        }
    }

    idle_active.store(true, Ordering::SeqCst);
    // If recovering from a previous disconnect/sleep, run a catch-up sync once immediately
    if *on_connected_ready {
        on_trigger();
    } else {
        *on_connected_ready = true;
    }

    // 6. RFC 2177 IDLE keepalive loop (refreshes every 10 minutes to survive NAT/ISP timeouts)
    let mut tag_seq: u64 = 1;
    loop {
        if stop_flag.load(Ordering::Relaxed) {
            let _ = send_imap_raw(&mut reader, "Q1 LOGOUT\r\n");
            return IdleSessionExit::Stopped;
        }

        let tag = format!("I{}", tag_seq);
        tag_seq += 1;
        if let Err(e) = send_imap_raw(&mut reader, &format!("{} IDLE\r\n", tag)) {
            return IdleSessionExit::Disconnected(e);
        }

        // Wait for continuation '+' line
        let cont_deadline = Instant::now() + Duration::from_secs(15);
        let mut entered_idle = false;
        let mut trigger_before_idle = false;
        loop {
            match read_imap_line_interruptible(
                &mut reader,
                &mut partial,
                stop_flag,
                cont_deadline,
                &mut last_wall,
            ) {
                Ok(Some(line)) => {
                    let trimmed = line.trim_start();
                    if trimmed.starts_with('+') {
                        entered_idle = true;
                        break;
                    }
                    if is_tagged_line(trimmed, &tag) {
                        if !is_tagged_ok(trimmed, &tag) {
                            let _ = send_imap_raw(&mut reader, "Q1 LOGOUT\r\n");
                            return IdleSessionExit::Unsupported;
                        }
                        break;
                    }
                    if let Some((count, is_recent)) = parse_untagged_exists_or_recent(trimmed) {
                        if !is_recent {
                            if last_exists.map(|prev| count > prev).unwrap_or(true) {
                                trigger_before_idle = true;
                            }
                            last_exists = Some(count);
                        } else if count > 0 {
                            trigger_before_idle = true;
                        }
                    }
                }
                Ok(None) => {
                    return if stop_flag.load(Ordering::Relaxed) {
                        IdleSessionExit::Stopped
                    } else {
                        IdleSessionExit::Disconnected("等待 IDLE 握手超时".into())
                    };
                }
                Err(e) => return IdleSessionExit::Disconnected(e),
            }
        }

        if trigger_before_idle {
            on_trigger();
        }
        if !entered_idle {
            continue;
        }

        let idle_deadline = Instant::now() + Duration::from_secs(600);
        let mut should_trigger_sync = false;
        let mut server_ended_idle = false;

        loop {
            match read_imap_line_interruptible(
                &mut reader,
                &mut partial,
                stop_flag,
                idle_deadline,
                &mut last_wall,
            ) {
                Ok(Some(line)) => {
                    let trimmed = line.trim_start();
                    if trimmed
                        .as_bytes()
                        .get(..5)
                        .map(|b| b.eq_ignore_ascii_case(b"* BYE"))
                        .unwrap_or(false)
                    {
                        return IdleSessionExit::Disconnected("服务器主动断开 IDLE 连接".into());
                    }
                    if is_tagged_line(trimmed, &tag) {
                        server_ended_idle = true;
                        break;
                    }
                    if let Some((count, is_recent)) = parse_untagged_exists_or_recent(trimmed) {
                        if !is_recent {
                            if last_exists.map(|prev| count > prev).unwrap_or(true) {
                                should_trigger_sync = true;
                            }
                            last_exists = Some(count);
                        } else if count > 0 {
                            should_trigger_sync = true;
                        }
                        if should_trigger_sync {
                            break;
                        }
                    }
                }
                Ok(None) => {
                    // Either stop_flag set or 10-minute keepalive refresh reached
                    break;
                }
                Err(e) => return IdleSessionExit::Disconnected(e),
            }
        }

        if !server_ended_idle {
            if let Err(e) = send_imap_raw(&mut reader, "DONE\r\n") {
                return IdleSessionExit::Disconnected(e);
            }
            match read_until_tag(
                &mut reader,
                &mut partial,
                &tag,
                stop_flag,
                Duration::from_secs(10),
                &mut last_wall,
            ) {
                Ok(lines) => {
                    for l in &lines {
                        if let Some((count, is_recent)) = parse_untagged_exists_or_recent(l) {
                            if !is_recent {
                                if last_exists.map(|prev| count > prev).unwrap_or(true) {
                                    should_trigger_sync = true;
                                }
                                last_exists = Some(count);
                            } else if count > 0 {
                                should_trigger_sync = true;
                            }
                        }
                    }
                }
                Err(e) if e == "STOPPED" => return IdleSessionExit::Stopped,
                Err(e) => return IdleSessionExit::Disconnected(e),
            }
        }

        if should_trigger_sync {
            on_trigger();
        }
    }
}

/// Long-running IMAP IDLE loop for a single account.
/// Automatically reconnects with exponential backoff on network/sleep drops,
/// and exits cleanly when `stop_flag` is set or when the server does not support IDLE.
pub fn run_account_imap_idle_loop<F>(
    rec: AccountSecretRecord,
    stop_flag: Arc<AtomicBool>,
    idle_active: Arc<AtomicBool>,
    mut on_trigger: F,
) where
    F: FnMut(),
{
    let host = rec.account.imap_host.as_deref().unwrap_or("").trim().to_string();
    let port = rec.account.imap_port.unwrap_or(993);
    let email = rec.account.email.clone();
    let auth_code = rec.auth_code.clone();
    if host.is_empty() || email.is_empty() || auth_code.is_empty() {
        idle_active.store(false, Ordering::SeqCst);
        return;
    }

    let mut backoff_secs: u64 = 5;
    let mut had_connected_before = false;

    while !stop_flag.load(Ordering::Relaxed) {
        let session_started = Instant::now();
        let outcome = run_single_idle_session(
            &host,
            port,
            &email,
            &auth_code,
            &stop_flag,
            &idle_active,
            &mut had_connected_before,
            &mut on_trigger,
        );
        idle_active.store(false, Ordering::SeqCst);

        match outcome {
            IdleSessionExit::Stopped | IdleSessionExit::Unsupported => break,
            IdleSessionExit::Disconnected(_) => {
                if session_started.elapsed() >= Duration::from_secs(60) {
                    backoff_secs = 5;
                }
                let sleep_deadline = Instant::now() + Duration::from_secs(backoff_secs);
                while Instant::now() < sleep_deadline && !stop_flag.load(Ordering::Relaxed) {
                    std::thread::sleep(Duration::from_millis(500));
                }
                backoff_secs = (backoff_secs * 2).min(60);
            }
        }
    }

    idle_active.store(false, Ordering::SeqCst);
}

#[cfg(test)]
mod compose_mime_tests {
    use super::*;

    fn sample_png_b64() -> String {
        // Minimal valid 1x1 PNG bytes
        B64.encode([
            0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D, 0x49, 0x48,
            0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01, 0x08, 0x06, 0x00, 0x00,
            0x00, 0x1F, 0x15, 0xC4, 0x89,
        ])
    }

    #[test]
    fn builds_mixed_related_alternative_mime_with_inline_cid_and_attachment() {
        let cid = "img-1734160000000-ab12@linenmail.local";
        let orphan_cid = "img-orphan-9999@linenmail.local";
        let payload = SendEmailPayload {
            account_id: None,
            recipients: vec!["bob@example.com".into()],
            cc: String::new(),
            subject: "带截图与附件测试".into(),
            body: "请查收截图 [图片]".into(),
            body_html: Some(format!(
                "<p>请查收截图</p><p><img src=\"cid:{}\" alt=\"图片\"></p>",
                cid
            )),
            attachments: vec![],
            inline_images: vec![
                InlineImageAttachment {
                    cid: cid.into(),
                    name: "shot.png".into(),
                    mime_type: "image/png".into(),
                    size_bytes: 33,
                    content_base64: sample_png_b64(),
                },
                InlineImageAttachment {
                    cid: orphan_cid.into(),
                    name: "deleted.png".into(),
                    mime_type: "image/png".into(),
                    size_bytes: 33,
                    content_base64: sample_png_b64(),
                },
            ],
            in_reply_to: None,
            references: vec![],
        };

        let validated =
            prepare_validated_inline_images(payload.body_html.as_deref(), &payload.inline_images)
                .expect("valid inline image");
        assert_eq!(validated.len(), 1);
        assert_eq!(validated[0].cid, cid);

        let att = EmailAttachment {
            id: "att-1".into(),
            name: "report.pdf".into(),
            size: "4 B".into(),
            mime_type: "application/pdf".into(),
            size_bytes: 4,
            local_path: None,
            cached: false,
            content_base64: None,
        };
        let from_mb: Mailbox = "Alice <alice@example.com>".parse().expect("valid from");
        let msg = build_outgoing_mime_message(
            from_mb,
            &payload,
            &[(att, b"%PDF".to_vec())],
            &validated,
            Some("test-msg-1@linenmail.local"),
        )
        .expect("mime build ok");

        let raw = String::from_utf8_lossy(&msg.formatted()).to_string();
        assert!(raw.contains("multipart/mixed"));
        assert!(raw.contains("multipart/related"));
        assert!(raw.contains("multipart/alternative"));
        assert!(raw.contains("Content-Disposition: inline"));
        assert!(raw.contains(&format!("Content-ID: <{}>", cid)));
        assert!(raw.contains(&format!("cid:{}", cid)));
        assert!(!raw.contains(orphan_cid));
        assert!(raw.contains("Content-Disposition: attachment"));
        assert!(raw.contains("report.pdf"));
    }

    #[test]
    fn rejects_invalid_mime_cid_injection_and_oversized_inline_images() {
        let html = Some("<p><img src=\"cid:img-1@linenmail.local\"></p>");

        let svg = vec![InlineImageAttachment {
            cid: "img-1@linenmail.local".into(),
            name: "evil.svg".into(),
            mime_type: "image/svg+xml".into(),
            size_bytes: 10,
            content_base64: B64.encode(b"<svg/>"),
        }];
        assert!(prepare_validated_inline_images(html, &svg).is_err());

        let injected = vec![InlineImageAttachment {
            cid: "img-1>\r\nBcc:evil@example.com".into(),
            name: "shot.png".into(),
            mime_type: "image/png".into(),
            size_bytes: 10,
            content_base64: sample_png_b64(),
        }];
        assert!(prepare_validated_inline_images(html, &injected).is_err());

        let huge = vec![InlineImageAttachment {
            cid: "img-1@linenmail.local".into(),
            name: "huge.png".into(),
            mime_type: "image/png".into(),
            size_bytes: (MAX_SINGLE_INLINE_IMAGE_BYTES + 1) as i64,
            content_base64: B64.encode(vec![0u8; MAX_SINGLE_INLINE_IMAGE_BYTES + 1]),
        }];
        assert!(prepare_validated_inline_images(html, &huge).is_err());
    }

    #[test]
    fn writes_rfc5322_message_id_in_reply_to_and_references_headers() {
        let payload = SendEmailPayload {
            account_id: None,
            recipients: vec!["bob@example.com".into()],
            cc: String::new(),
            subject: "Re: 项目进度对齐".into(),
            body: "收到，下午同步。".into(),
            body_html: None,
            attachments: vec![],
            inline_images: vec![],
            in_reply_to: Some("<parent-2@example.com>".into()),
            references: vec![
                "<root-1@example.com>".into(),
                "parent-2@example.com".into(),
            ],
        };
        let from_mb: Mailbox = "Alice <alice@example.com>".parse().expect("valid from");
        let msg = build_outgoing_mime_message(
            from_mb,
            &payload,
            &[],
            &[],
            Some("reply-3.linenmail@example.com"),
        )
        .expect("mime build ok");

        let raw_bytes = msg.formatted();
        let raw = String::from_utf8_lossy(&raw_bytes).to_string();
        assert!(raw.contains("Message-ID: <reply-3.linenmail@example.com>"));
        assert!(raw.contains("In-Reply-To: <parent-2@example.com>"));
        assert!(raw.contains("References:"));
        assert!(raw.contains("<root-1@example.com>"));
        assert!(raw.contains("<parent-2@example.com>"));

        let parsed_reply_to = extract_raw_header_message_ids(&raw_bytes, "in-reply-to");
        let parsed_refs = extract_raw_header_message_ids(&raw_bytes, "references");
        assert_eq!(parsed_reply_to, vec!["parent-2@example.com".to_string()]);
        assert_eq!(
            parsed_refs,
            vec![
                "root-1@example.com".to_string(),
                "parent-2@example.com".to_string()
            ]
        );
    }

    #[test]
    fn trims_long_references_keeping_root_and_latest_nineteen() {
        let refs: Vec<String> = (0..25)
            .map(|i| format!("ref-{}@example.com", i))
            .collect();
        let (clean_reply_to, clean_refs) =
            build_sanitized_outgoing_references(Some("ref-24@example.com"), &refs);
        assert_eq!(clean_reply_to.as_deref(), Some("ref-24@example.com"));
        assert_eq!(clean_refs.len(), 20);
        assert_eq!(clean_refs[0], "ref-0@example.com");
        assert_eq!(clean_refs[1], "ref-6@example.com");
        assert_eq!(clean_refs[19], "ref-24@example.com");
    }

    #[test]
    fn filters_malicious_crlf_header_injection_in_reply_headers() {
        let payload = SendEmailPayload {
            account_id: None,
            recipients: vec!["bob@example.com".into()],
            cc: String::new(),
            subject: "Re: 安全测试".into(),
            body: "安全边界验证".into(),
            body_html: None,
            attachments: vec![],
            inline_images: vec![],
            in_reply_to: Some("bad@example.com>\r\nBcc: attacker@evil.com".into()),
            references: vec![
                "good-root@example.com".into(),
                "evil@example.com\nX-Injected: 1".into(),
                "no-at-sign".into(),
            ],
        };
        let from_mb: Mailbox = "Alice <alice@example.com>".parse().expect("valid from");
        let msg = build_outgoing_mime_message(
            from_mb,
            &payload,
            &[],
            &[],
            Some("safe-out@example.com"),
        )
        .expect("mime build ok without panic");

        let raw = String::from_utf8_lossy(&msg.formatted()).to_string();
        assert!(!raw.contains("attacker@evil.com"));
        assert!(!raw.contains("X-Injected"));
        assert!(!raw.contains("In-Reply-To:"));
        assert!(raw.contains("<good-root@example.com>"));
    }

    #[test]
    fn roundtrips_multi_id_folded_references_header_in_order() {
        let expected_refs: Vec<String> = vec![
            "thread-01-alpha-20261215-abcdef12@linenmail.example".into(),
            "thread-02-bravo-20261215-bcdef234@linenmail.example".into(),
            "thread-03-charlie-20261215-cdef3456@linenmail.example".into(),
            "thread-04-delta-20261215-def45678@linenmail.example".into(),
            "thread-05-echo-20261215-ef567890@linenmail.example".into(),
            "thread-06-foxtrot-20261215-f67890ab@linenmail.example".into(),
        ];
        let payload = SendEmailPayload {
            account_id: None,
            recipients: vec!["bob@example.com".into()],
            cc: String::new(),
            subject: "Re: 长会话多跳引用链测试".into(),
            body: "确认 RFC 5322 References 自动折行后顺序与数量完整保留。".into(),
            body_html: None,
            attachments: vec![],
            inline_images: vec![],
            in_reply_to: Some(format!("<{}>", expected_refs[5])),
            references: expected_refs.clone(),
        };
        let from_mb: Mailbox = "Alice <alice@example.com>".parse().expect("valid from");
        let msg = build_outgoing_mime_message(
            from_mb,
            &payload,
            &[],
            &[],
            Some("thread-07-golf-20261215-7890abcd@linenmail.example"),
        )
        .expect("mime build ok");

        let raw_bytes = msg.formatted();
        let parsed_reply_to = extract_raw_header_message_ids(&raw_bytes, "in-reply-to");
        let parsed_refs = extract_raw_header_message_ids(&raw_bytes, "references");
        assert_eq!(parsed_reply_to, vec![expected_refs[5].clone()]);
        assert_eq!(parsed_refs.len(), expected_refs.len());
        assert_eq!(parsed_refs, expected_refs);
    }

    #[test]
    fn select_older_uids_batch_paginates_normal_history() {
        let server_uids: Vec<u32> = (1..=120).collect();
        let mut existing: std::collections::HashSet<u32> = (91..=120).collect();

        let (batch1, remaining1) = select_older_uids_batch(&server_uids, &existing, Some(91), 50);
        assert_eq!(remaining1, 40);
        assert_eq!(batch1.len(), 50);
        assert_eq!(batch1.first().copied(), Some(90));
        assert_eq!(batch1.last().copied(), Some(41));

        for uid in &batch1 {
            existing.insert(*uid);
        }
        let (batch2, remaining2) = select_older_uids_batch(&server_uids, &existing, Some(41), 50);
        assert_eq!(remaining2, 0);
        assert_eq!(batch2.len(), 40);
        assert_eq!(batch2.first().copied(), Some(40));
        assert_eq!(batch2.last().copied(), Some(1));
    }

    #[test]
    fn select_older_uids_batch_recovers_middle_gap_when_uid_one_exists() {
        let server_uids: Vec<u32> = (1..=120).collect();
        let mut existing: std::collections::HashSet<u32> = (91..=120).collect();
        // Outlier ancient UID=1 already exists locally, making MIN(remote_uid) == Some(1)
        existing.insert(1);

        let (batch1, remaining1) = select_older_uids_batch(&server_uids, &existing, Some(1), 50);
        assert_eq!(remaining1, 39);
        assert_eq!(batch1.len(), 50);
        assert_eq!(batch1.first().copied(), Some(90));
        assert_eq!(batch1.last().copied(), Some(41));

        for uid in &batch1 {
            existing.insert(*uid);
        }
        let (batch2, remaining2) = select_older_uids_batch(&server_uids, &existing, Some(1), 50);
        assert_eq!(remaining2, 0);
        assert_eq!(batch2.len(), 39);
        assert_eq!(batch2.first().copied(), Some(40));
        assert_eq!(batch2.last().copied(), Some(2));
    }

    #[test]
    fn select_older_uids_batch_returns_empty_when_all_synced() {
        let server_uids: Vec<u32> = (1..=30).collect();
        let existing: std::collections::HashSet<u32> = (1..=30).collect();

        let (batch, remaining) = select_older_uids_batch(&server_uids, &existing, Some(1), 30);
        assert!(batch.is_empty());
        assert_eq!(remaining, 0);
    }

    #[test]
    fn parse_header_only_bytes_appends_crlf_and_never_panics() {
        // Header block without trailing blank line and without Date header
        let raw_header = concat!(
            "From: =?UTF-8?B?546L55m955+z?= <boss@example.com>\r\n",
            "To: team@example.com\r\n",
            "Subject: =?UTF-8?B?5Y6G5Y+y5L+h5aS05rWL6K+V?=\r\n",
            "Message-ID: <hdr-only-1@example.com>\r\n",
            "Content-Type: multipart/mixed; boundary=\"abc123\""
        )
        .as_bytes();

        let prepared = prepare_header_bytes_for_parser(raw_header);
        assert!(prepared.ends_with(b"\r\n\r\n"));
        assert!(header_indicates_attachment(&prepared));

        let parsed = MessageParser::default().parse(&prepared);
        assert!(parsed.is_some());
        if let Some(msg) = parsed {
            assert_eq!(msg.subject(), Some("历史信头测试"));
            assert_eq!(msg.message_id(), Some("hdr-only-1@example.com"));
            assert!(msg.date().is_none());
        }
    }

    #[test]
    fn header_only_rule_folder_guard_preserves_remote_uid_and_folder() {
        let mut mail = EmailItem {
            id: "mail-imap-acc1-4242".to_string(),
            account_id: Some("acc1".to_string()),
            remote_uid: Some(4242),
            sender: "Alice".to_string(),
            email: "alice@example.com".to_string(),
            recipient: Some("me@example.com".to_string()),
            cc: None,
            avatar_img: None,
            initials: "A".to_string(),
            subject: "Historical header test".to_string(),
            preview: String::new(),
            time: "12月01日".to_string(),
            full_time: "2026-12-01 09:00".to_string(),
            timestamp_ms: 1_764_550_800_000,
            unread: true,
            starred: false,
            archived: false,
            folder: "imap:acc1:CustomArchive".to_string(),
            tag: "重要".to_string(),
            attachment: None,
            attachments: Vec::new(),
            paragraphs: Vec::new(),
            body_html: None,
            signoff: String::new(),
            message_id: Some("hdr-guard-4242@example.com".to_string()),
            in_reply_to: None,
            references: Vec::new(),
        };

        sanitize_header_only_rule_folder(&mut mail, "inbox");
        assert_eq!(mail.folder, "inbox");
        assert_eq!(mail.remote_uid, Some(4242));
        assert_eq!(mail.tag, "重要");

        // Non-imap local folder moves (e.g. archive) must remain untouched.
        mail.folder = "archive".to_string();
        sanitize_header_only_rule_folder(&mut mail, "inbox");
        assert_eq!(mail.folder, "archive");
        assert_eq!(mail.remote_uid, Some(4242));
    }

    #[test]
    fn virtual_container_folder_filtering_skips_containers_and_keeps_children() {
        let all = vec![
            "INBOX".to_string(),
            "其他文件夹".to_string(),
            "其他文件夹/git合并".to_string(),
            "其他文件夹/禅道bug".to_string(),
            "[Gmail]".to_string(),
            "[Gmail]/Sent Mail".to_string(),
            "工作项目".to_string(),
            "工作项目/子目录".to_string(),
        ];

        assert!(is_virtual_container_folder("其他文件夹", "/", &all));
        assert!(is_virtual_container_folder("我的文件夹", "/", &all));
        assert!(is_virtual_container_folder("Other Folders", "/", &all));
        assert!(is_virtual_container_folder("[Gmail]", "/", &all));
        assert!(is_virtual_container_folder("[Google Mail]", "/", &all));
        assert!(is_virtual_container_folder("[QQMail]", "/", &all));
        assert!(is_virtual_container_folder("[Exmail]", "/", &all));

        // Real user folders (including children under 其他文件夹/) must NOT be filtered out
        assert!(!is_virtual_container_folder("其他文件夹/git合并", "/", &all));
        assert!(!is_virtual_container_folder("其他文件夹/禅道bug", "/", &all));
        assert!(!is_virtual_container_folder("工作项目", "/", &all));
        assert!(!is_virtual_container_folder("工作项目/子目录", "/", &all));
    }

    #[test]
    fn build_renamed_raw_folder_name_preserves_parent_prefix_and_validates_input() {
        let qq_parent = encode_imap_utf7("其他文件夹");
        let old_qq = format!("{}/{}", qq_parent, encode_imap_utf7("禅道bug"));
        let renamed_qq = build_renamed_raw_folder_name(&old_qq, "/", "缺陷追踪");
        assert!(renamed_qq.is_ok());
        if let Ok(raw) = renamed_qq {
            assert!(raw.starts_with(&format!("{}/", qq_parent)));
            let decoded = decode_imap_utf7(&raw);
            assert_eq!(decoded, "其他文件夹/缺陷追踪");
            let (kind, display) = classify_imap_folder(&raw, &decoded);
            assert_eq!(kind, "custom");
            assert_eq!(display, "缺陷追踪");
        }

        // Nested custom subfolder preserves its parent path in both raw_name and display_name
        let old_nested = format!("{}/{}", encode_imap_utf7("工作项目"), encode_imap_utf7("禅道bug"));
        let renamed_nested = build_renamed_raw_folder_name(&old_nested, "/", "缺陷追踪");
        assert!(renamed_nested.is_ok());
        if let Ok(raw) = renamed_nested {
            let decoded = decode_imap_utf7(&raw);
            assert_eq!(decoded, "工作项目/缺陷追踪");
            let (kind, display) = classify_imap_folder(&raw, &decoded);
            assert_eq!(kind, "custom");
            assert_eq!(display, "工作项目/缺陷追踪");
        }

        // Top-level folder without parent prefix
        let renamed_top = build_renamed_raw_folder_name("OldWork", "/", "项目归档");
        assert!(renamed_top.is_ok());
        if let Ok(raw) = renamed_top {
            assert_eq!(decode_imap_utf7(&raw), "项目归档");
        }

        // Validation guards
        assert!(build_renamed_raw_folder_name(&old_qq, "/", "   ").is_err());
        assert!(build_renamed_raw_folder_name(&old_qq, "/", "a/b").is_err());
        assert!(build_renamed_raw_folder_name(&old_qq, "/", "a\\b").is_err());
        assert!(build_renamed_raw_folder_name(&old_qq, "/", "a*b").is_err());
        assert!(build_renamed_raw_folder_name(&old_qq, "/", "a%b").is_err());
    }

    #[test]
    fn compress_uid_sequence_set_and_chunking_handles_edge_cases() {
        assert_eq!(compress_uid_sequence_set(&[]), "");
        assert_eq!(compress_uid_sequence_set(&[0]), "");
        assert_eq!(compress_uid_sequence_set(&[42]), "42");
        assert_eq!(compress_uid_sequence_set(&[1, 2, 3, 4]), "1:4");
        assert_eq!(
            compress_uid_sequence_set(&[1, 2, 3, 5, 7, 8, 9]),
            "1:3,5,7:9"
        );
        // Unsorted, duplicate, and zero UIDs are normalized cleanly
        assert_eq!(
            compress_uid_sequence_set(&[0, 9, 7, 8, 5, 2, 2, 1, 3]),
            "1:3,5,7:9"
        );

        assert!(chunk_uid_sequence_sets(&[], 500, 3500).is_empty());

        let dense: Vec<u32> = (1..=1200).collect();
        let dense_chunks = chunk_uid_sequence_sets(&dense, 500, 3500);
        assert_eq!(dense_chunks, vec!["1:500", "501:1000", "1001:1200"]);

        let sparse: Vec<u32> = (1..=60).map(|i| i * 10).collect();
        let sparse_chunks = chunk_uid_sequence_sets(&sparse, 500, 32);
        assert!(sparse_chunks.len() > 1);
        for chunk in &sparse_chunks {
            assert!(chunk.len() <= 32, "chunk exceeded max_str_len: {}", chunk);
        }
        // Reconstruct all UIDs from sparse chunks to ensure zero data loss
        let joined = sparse_chunks.join(",");
        let recovered: Vec<u32> = joined
            .split(',')
            .filter_map(|s| s.parse::<u32>().ok())
            .collect();
        assert_eq!(recovered, sparse);
    }

    #[test]
    fn select_older_uids_by_time_never_skips_middle_years_when_ancient_uid_exists() {
        let server_uids: Vec<u32> = (1..=5000).collect();
        let mut existing: std::collections::HashSet<u32> = (4971..=5000).collect();
        // Outlier ancient 2020 email UID=20 already stored locally
        existing.insert(20);

        // Chronological timestamps increasing from 2020 to 2026
        let base_2020_ms: i64 = 1_597_708_800_000;
        let dates: std::collections::HashMap<u32, i64> = server_uids
            .iter()
            .map(|&u| (u, base_2020_ms + (u as i64) * 36_000_000))
            .collect();

        let (batch, remaining) = select_older_uids_by_time(&server_uids, &existing, Some(&dates), 50);
        assert_eq!(batch.len(), 50);
        assert_eq!(batch.first().copied(), Some(4970));
        assert_eq!(batch.last().copied(), Some(4921));
        assert_eq!(remaining, 5000 - 31 - 50);

        // Fallback path without dates (including compatibility wrapper) must also never jump to 1..19
        let (batch_no_dates, remaining_no_dates) =
            select_older_uids_batch(&server_uids, &existing, Some(20), 50);
        assert_eq!(batch_no_dates, batch);
        assert_eq!(remaining_no_dates, remaining);
    }

    #[test]
    fn select_older_uids_by_time_orders_by_internaldate_even_when_uids_are_non_monotonic() {
        let server_uids = vec![100, 4000, 4001, 5000, 9999, 7777];
        let mut existing: std::collections::HashSet<u32> = std::collections::HashSet::new();
        existing.insert(5000); // Already synced 2026-05-01

        let mut dates: std::collections::HashMap<u32, i64> = std::collections::HashMap::new();
        // Ancient 2020-08-18 mail moved back into INBOX with huge UID 9999
        dates.insert(9999, 1_597_708_800_000);
        // 2026-04-20 and 2026-04-25 mails with smaller UIDs
        dates.insert(4000, 1_776_643_200_000);
        dates.insert(4001, 1_777_075_200_000);
        // 2025-12-01 mail
        dates.insert(100, 1_764_547_200_000);
        // UID 7777 intentionally has no cached date; must sort after all known-date UIDs

        let (batch1, remaining1) = select_older_uids_by_time(&server_uids, &existing, Some(&dates), 2);
        assert_eq!(batch1, vec![4001, 4000]);
        assert_eq!(remaining1, 3);

        for uid in &batch1 {
            existing.insert(*uid);
        }
        let (batch2, remaining2) = select_older_uids_by_time(&server_uids, &existing, Some(&dates), 2);
        assert_eq!(batch2, vec![100, 9999]);
        assert_eq!(remaining2, 1);

        for uid in &batch2 {
            existing.insert(*uid);
        }
        let (batch3, remaining3) = select_older_uids_by_time(&server_uids, &existing, Some(&dates), 2);
        assert_eq!(batch3, vec![7777]);
        assert_eq!(remaining3, 0);
    }

    #[test]
    fn resolve_email_timestamp_ms_falls_back_to_internaldate_on_missing_or_corrupt_date() {
        let internal_2020_ms: i64 = 1_597_708_800_000; // 2020-08-18T00:00:00Z
        let valid_date_2025_secs: i64 = 1_749_945_600; // 2025-06-15T00:00:00Z

        // Valid RFC Date header is preferred
        assert_eq!(
            resolve_email_timestamp_ms(Some(valid_date_2025_secs), Some(internal_2020_ms)),
            valid_date_2025_secs * 1000
        );

        // Missing Date header falls back to INTERNALDATE (never Local::now)
        assert_eq!(
            resolve_email_timestamp_ms(None, Some(internal_2020_ms)),
            internal_2020_ms
        );

        // Corrupt 1970 epoch Date header falls back to INTERNALDATE
        assert_eq!(
            resolve_email_timestamp_ms(Some(0), Some(internal_2020_ms)),
            internal_2020_ms
        );

        // Corrupt pre-1990 Date header falls back to INTERNALDATE
        assert_eq!(
            resolve_email_timestamp_ms(Some(473_385_600), Some(internal_2020_ms)),
            internal_2020_ms
        );

        // Corrupt far-future 2099 Date header falls back to INTERNALDATE
        assert_eq!(
            resolve_email_timestamp_ms(Some(4_070_908_800), Some(internal_2020_ms)),
            internal_2020_ms
        );

        // When both Date and INTERNALDATE are missing or corrupt, safely falls back to now
        let before = Local::now().timestamp_millis() - 5_000;
        let resolved_none = resolve_email_timestamp_ms(None, None);
        let resolved_corrupt = resolve_email_timestamp_ms(Some(0), Some(-10_000));
        let after = Local::now().timestamp_millis() + 5_000;
        assert!((before..=after).contains(&resolved_none));
        assert!((before..=after).contains(&resolved_corrupt));
    }
}



