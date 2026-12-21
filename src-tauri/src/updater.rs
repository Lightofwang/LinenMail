use linenmail_core::db::Database;
use linenmail_core::models::{
    AppVersionInfo, InstallUpdateResult, UpdateCheckResult, UpdateDownloadResult,
    UpdateProgressEvent,
};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::cmp::Ordering as CmpOrdering;
use std::collections::HashMap;
use std::fs::{self, File};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub const GITHUB_REPO_PATH_PREFIX: &str = "/Lightofwang/LinenMail";
pub const GITHUB_LATEST_MANIFEST_URL: &str =
    "https://github.com/Lightofwang/LinenMail/releases/latest/download/latest.json";
pub const GITHUB_RELEASES_LATEST_URL: &str =
    "https://github.com/Lightofwang/LinenMail/releases/latest";

const MANIFEST_TIMEOUT_SECS: u64 = 10;
const DOWNLOAD_CONNECT_TIMEOUT_SECS: u64 = 15;
const DOWNLOAD_CHUNK_TIMEOUT_SECS: u64 = 45;
const PROGRESS_EMIT_INTERVAL_MS: u128 = 120;

#[derive(Debug, Clone, Deserialize)]
struct RemoteManifest {
    version: String,
    #[serde(default)]
    notes: String,
    #[serde(default, alias = "publishedAt", alias = "pubDate")]
    pub_date: String,
    #[serde(default, alias = "releaseUrl")]
    release_url: String,
    #[serde(default)]
    platforms: HashMap<String, RemotePlatformAsset>,
}

#[derive(Debug, Clone, Deserialize)]
struct RemotePlatformAsset {
    url: String,
    #[serde(default)]
    sha256: String,
    #[serde(default)]
    size: u64,
    #[serde(default, alias = "fileName")]
    file_name: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum PreReleaseId {
    Numeric(u64),
    AlphaNumeric(String),
}

impl Ord for PreReleaseId {
    fn cmp(&self, other: &Self) -> CmpOrdering {
        match (self, other) {
            (PreReleaseId::Numeric(a), PreReleaseId::Numeric(b)) => a.cmp(b),
            (PreReleaseId::Numeric(_), PreReleaseId::AlphaNumeric(_)) => CmpOrdering::Less,
            (PreReleaseId::AlphaNumeric(_), PreReleaseId::Numeric(_)) => CmpOrdering::Greater,
            (PreReleaseId::AlphaNumeric(a), PreReleaseId::AlphaNumeric(b)) => a.cmp(b),
        }
    }
}

impl PartialOrd for PreReleaseId {
    fn partial_cmp(&self, other: &Self) -> Option<CmpOrdering> {
        Some(self.cmp(other))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SemVer {
    pub major: u64,
    pub minor: u64,
    pub patch: u64,
    pre: Vec<PreReleaseId>,
}

impl Ord for SemVer {
    fn cmp(&self, other: &Self) -> CmpOrdering {
        self.major
            .cmp(&other.major)
            .then_with(|| self.minor.cmp(&other.minor))
            .then_with(|| self.patch.cmp(&other.patch))
            .then_with(|| match (self.pre.is_empty(), other.pre.is_empty()) {
                (true, true) => CmpOrdering::Equal,
                (true, false) => CmpOrdering::Greater,
                (false, true) => CmpOrdering::Less,
                (false, false) => {
                    for (a, b) in self.pre.iter().zip(other.pre.iter()) {
                        let ord = a.cmp(b);
                        if ord != CmpOrdering::Equal {
                            return ord;
                        }
                    }
                    self.pre.len().cmp(&other.pre.len())
                }
            })
    }
}

impl PartialOrd for SemVer {
    fn partial_cmp(&self, other: &Self) -> Option<CmpOrdering> {
        Some(self.cmp(other))
    }
}

pub fn parse_semver(raw: &str) -> Option<SemVer> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    if trimmed.is_empty() {
        return None;
    }
    let without_build = trimmed.split('+').next().unwrap_or("");
    let (core, pre_part) = match without_build.split_once('-') {
        Some((c, p)) => (c, Some(p)),
        None => (without_build, None),
    };
    let mut nums = core.split('.');
    let major = nums.next()?.parse::<u64>().ok()?;
    let minor = nums.next()?.parse::<u64>().ok()?;
    let patch = nums.next()?.parse::<u64>().ok()?;
    if nums.next().is_some() {
        return None;
    }

    let mut pre = Vec::new();
    if let Some(p) = pre_part {
        if p.is_empty() {
            return None;
        }
        for part in p.split('.') {
            if part.is_empty() {
                return None;
            }
            if part.chars().all(|c| c.is_ascii_digit()) {
                pre.push(PreReleaseId::Numeric(part.parse::<u64>().ok()?));
            } else {
                pre.push(PreReleaseId::AlphaNumeric(part.to_string()));
            }
        }
    }

    Some(SemVer {
        major,
        minor,
        patch,
        pre,
    })
}

/// Returns true strictly when remote version > current version.
/// Never permits downgrading from a newer local/dev build.
pub fn is_remote_newer(current: &str, remote: &str) -> bool {
    match (parse_semver(current), parse_semver(remote)) {
        (Some(cur), Some(rem)) => rem > cur,
        _ => false,
    }
}

pub fn detect_app_version_info(portable_mode: bool) -> AppVersionInfo {
    let version = env!("CARGO_PKG_VERSION").to_string();

    #[cfg(target_os = "windows")]
    {
        let (channel, channel_label) = if portable_mode {
            ("windows-portable", "Windows 便携版")
        } else {
            ("windows-nsis", "Windows 安装版")
        };
        AppVersionInfo {
            version,
            platform: "windows".to_string(),
            arch: "x64".to_string(),
            channel: channel.to_string(),
            channel_label: channel_label.to_string(),
            portable_mode,
        }
    }

    #[cfg(target_os = "macos")]
    {
        AppVersionInfo {
            version,
            platform: "macos".to_string(),
            arch: "universal".to_string(),
            channel: "macos-universal".to_string(),
            channel_label: "macOS 通用版".to_string(),
            portable_mode,
        }
    }

    #[cfg(target_os = "android")]
    {
        let _ = portable_mode;
        AppVersionInfo {
            version,
            platform: "android".to_string(),
            arch: "arm64".to_string(),
            channel: "android-arm64".to_string(),
            channel_label: "Android ARM64".to_string(),
            portable_mode: false,
        }
    }

    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "android")))]
    {
        AppVersionInfo {
            version,
            platform: std::env::consts::OS.to_string(),
            arch: std::env::consts::ARCH.to_string(),
            channel: format!("{}-{}", std::env::consts::OS, std::env::consts::ARCH),
            channel_label: "桌面版".to_string(),
            portable_mode,
        }
    }
}

#[derive(Debug, Clone)]
struct ParsedUrl {
    scheme: String,
    host: String,
    path_and_query: String,
}

fn parse_url_strict(raw: &str) -> Option<ParsedUrl> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed
            .chars()
            .any(|c| c.is_control() || c.is_whitespace() || c == '\\')
    {
        return None;
    }
    let (scheme_raw, rest) = trimmed.split_once("://")?;
    let scheme = scheme_raw.to_ascii_lowercase();
    if scheme != "https" && scheme != "http" {
        return None;
    }
    if rest.is_empty() {
        return None;
    }

    let (authority, path_and_query) = match rest.find(['/', '?', '#']) {
        Some(idx) => (&rest[..idx], &rest[idx..]),
        None => (rest, "/"),
    };

    // Disallow credentials in authority (e.g. https://github.com@evil.com)
    if authority.is_empty() || authority.contains('@') {
        return None;
    }

    let host = if authority.starts_with('[') {
        let end = authority.find(']')?;
        &authority[1..end]
    } else {
        authority.split(':').next()?
    };

    let host_lower = host.to_ascii_lowercase();
    if host_lower.is_empty()
        || !host_lower
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == ':')
    {
        return None;
    }

    Some(ParsedUrl {
        scheme,
        host: host_lower,
        path_and_query: path_and_query.to_string(),
    })
}

fn is_forbidden_metadata_host(host: &str) -> bool {
    matches!(
        host,
        "169.254.169.254" | "metadata.google.internal" | "metadata"
    )
}

pub fn validate_mirror_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let parsed = parse_url_strict(trimmed)
        .ok_or_else(|| "镜像加速地址无效，请输入以 https:// 或 http:// 开头的合法 URL".to_string())?;
    if is_forbidden_metadata_host(&parsed.host) {
        return Err("不允许使用该镜像主机地址".to_string());
    }
    Ok(trimmed.to_string())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MirrorMode {
    Directory,
    ProxyPrefix,
    Template,
}

pub fn build_mirror_manifest_candidates(normalized_mirror: &str) -> Vec<(MirrorMode, String)> {
    let base = normalized_mirror.trim().trim_end_matches('/');
    if base.contains("{url}") {
        return vec![(
            MirrorMode::Template,
            base.replace("{url}", GITHUB_LATEST_MANIFEST_URL),
        )];
    }
    if base.to_ascii_lowercase().ends_with("/latest.json") {
        return vec![(MirrorMode::Directory, base.to_string())];
    }
    vec![
        (MirrorMode::Directory, format!("{}/latest.json", base)),
        (
            MirrorMode::ProxyPrefix,
            format!("{}/{}", base, GITHUB_LATEST_MANIFEST_URL),
        ),
    ]
}

pub fn build_mirror_asset_url(
    mode: MirrorMode,
    normalized_mirror: &str,
    asset_url: &str,
    file_name: &str,
) -> String {
    let base = normalized_mirror.trim().trim_end_matches('/');
    match mode {
        MirrorMode::Template => base.replace("{url}", asset_url),
        MirrorMode::ProxyPrefix => {
            if asset_url.starts_with(&format!("{}/", base)) {
                asset_url.to_string()
            } else {
                format!("{}/{}", base, asset_url)
            }
        }
        MirrorMode::Directory => {
            if base.to_ascii_lowercase().ends_with("/latest.json") {
                asset_url.to_string()
            } else if asset_url.starts_with("https://github.com/") {
                format!("{}/{}", base, file_name)
            } else {
                asset_url.to_string()
            }
        }
    }
}

/// Strips Windows extended-length verbatim path prefixes (`\\?\` and `\\?\UNC\`)
/// returned by `fs::canonicalize()` on Windows so downstream launchers and PowerShell
/// commands always receive standard Win32 paths.
#[cfg_attr(not(desktop), allow(dead_code))]
pub fn strip_windows_verbatim_prefix(path: &Path) -> PathBuf {
    if let Some(s) = path.to_str() {
        if let Some(unc_rest) = s.strip_prefix(r"\\?\UNC\") {
            return PathBuf::from(format!(r"\\{}", unc_rest));
        }
        if let Some(rest) = s.strip_prefix(r"\\?\") {
            return PathBuf::from(rest);
        }
    }
    path.to_path_buf()
}

fn is_allowed_github_url(parsed: &ParsedUrl) -> bool {
    if parsed.scheme != "https" {
        return false;
    }
    if parsed.host == "github.com" {
        let p = parsed.path_and_query.as_str();
        return p == GITHUB_REPO_PATH_PREFIX
            || p.starts_with(&format!("{}/", GITHUB_REPO_PATH_PREFIX));
    }
    parsed.host == "objects.githubusercontent.com"
        || parsed.host == "release-assets.githubusercontent.com"
}

/// Validates external links (Release page / Android APK download).
/// Strictly enforces HTTPS and allowlisted domains (github.com/Lightofwang/LinenMail or user's HTTPS mirror host).
pub fn validate_release_page_url(raw: &str, configured_mirror: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let parsed = parse_url_strict(trimmed).ok_or_else(|| "无效的外部链接地址".to_string())?;
    if parsed.scheme != "https" {
        return Err("出于安全考虑，仅允许打开 HTTPS 协议的官方或镜像链接".to_string());
    }
    if is_forbidden_metadata_host(&parsed.host) {
        return Err("链接主机不在安全白名单内".to_string());
    }
    if is_allowed_github_url(&parsed) {
        return Ok(trimmed.to_string());
    }
    if !configured_mirror.trim().is_empty() {
        if let Some(mirror_parsed) = parse_url_strict(configured_mirror) {
            if mirror_parsed.scheme == "https" && parsed.host == mirror_parsed.host {
                return Ok(trimmed.to_string());
            }
        }
    }
    Err("仅允许访问 github.com/Lightofwang/LinenMail 或已配置的 HTTPS 镜像域名".to_string())
}

/// Validates download URLs against GitHub official hosts or the configured mirror host.
fn validate_download_url(raw: &str, configured_mirror: &str) -> Result<String, String> {
    let trimmed = raw.trim();
    let parsed = parse_url_strict(trimmed).ok_or_else(|| "更新包下载地址格式无效".to_string())?;
    if is_forbidden_metadata_host(&parsed.host) {
        return Err("更新包下载地址不在允许的主机范围内".to_string());
    }
    if is_allowed_github_url(&parsed) {
        return Ok(trimmed.to_string());
    }
    if !configured_mirror.trim().is_empty() {
        if let Some(mirror_parsed) = parse_url_strict(configured_mirror) {
            if parsed.host == mirror_parsed.host && parsed.scheme == mirror_parsed.scheme {
                return Ok(trimmed.to_string());
            }
        }
    }
    Err("更新包下载地址不在安全白名单内（仅支持 GitHub 官方或已配置的镜像域名）".to_string())
}

fn is_valid_sha256_hex(s: &str) -> bool {
    let trimmed = s.trim();
    trimmed.len() == 64 && trimmed.chars().all(|c| c.is_ascii_hexdigit())
}

fn to_hex_lower(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for &b in bytes {
        out.push(HEX[(b >> 4) as usize] as char);
        out.push(HEX[(b & 0x0f) as usize] as char);
    }
    out
}

fn compute_file_sha256(path: &Path) -> Result<String, String> {
    let file = File::open(path).map_err(|e| format!("无法打开待校验更新文件: {}", e))?;
    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    loop {
        let n = reader
            .read(&mut buf)
            .map_err(|e| format!("读取待校验更新文件失败: {}", e))?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(to_hex_lower(&hasher.finalize()))
}

fn derive_safe_file_name(raw_name: &str, version: &str, channel: &str) -> String {
    let candidate = raw_name
        .trim()
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or("")
        .trim();

    let safe: String = candidate
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'))
        .collect();

    let expected_ext = match channel {
        "windows-nsis" | "windows-portable" => ".exe",
        "macos-universal" => ".dmg",
        "android-arm64" => ".apk",
        _ => "",
    };

    if !safe.is_empty()
        && !safe.starts_with('.')
        && !safe.contains("..")
        && (expected_ext.is_empty() || safe.to_ascii_lowercase().ends_with(expected_ext))
    {
        return safe;
    }

    let clean_ver: String = version
        .trim()
        .trim_start_matches(['v', 'V'])
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-'))
        .collect();
    let ver_part = if clean_ver.is_empty() {
        "latest"
    } else {
        &clean_ver
    };

    match channel {
        "windows-nsis" => format!("LinenMail_{}_x64-setup.exe", ver_part),
        "windows-portable" => format!("LinenMail_{}_x64-portable.exe", ver_part),
        "macos-universal" => format!("LinenMail_{}_universal.dmg", ver_part),
        "android-arm64" => format!("LinenMail_{}_android-arm64.apk", ver_part),
        _ => format!("LinenMail_{}_update.bin", ver_part),
    }
}

fn extract_version_from_filename(name: &str) -> Option<SemVer> {
    // Matches LinenMail_<ver>_...
    let rest = name.strip_prefix("LinenMail_")?;
    let ver_str = rest.split('_').next()?;
    parse_semver(ver_str)
}

/// Cleans up residual `.bak`/`.new` binaries next to the executable (desktop)
/// and stale/incomplete update packages inside `data_dir/updates` on startup.
pub fn cleanup_stale_update_artifacts(data_dir: &Path, current_version: &str) {
    #[cfg(desktop)]
    {
        if let Ok(raw_exe_path) = std::env::current_exe() {
            let exe_path = strip_windows_verbatim_prefix(&raw_exe_path);
            if let Some(exe_dir) = exe_path.parent() {
                if let Some(exe_name) = exe_path.file_name().and_then(|n| n.to_str()) {
                    if !exe_name.is_empty() {
                        let _ = fs::remove_file(exe_dir.join(format!("{}.bak", exe_name)));
                        let _ = fs::remove_file(exe_dir.join(format!("{}.new", exe_name)));
                    }
                }
                // Retain cleanup of legacy hardcoded filenames for smooth upgrades
                let _ = fs::remove_file(exe_dir.join("linenmail.exe.bak"));
                let _ = fs::remove_file(exe_dir.join("linenmail.exe.new"));
            }
        }
    }

    let updates_dir = data_dir.join("updates");
    let entries = match fs::read_dir(&updates_dir) {
        Ok(e) => e,
        Err(_) => return,
    };

    let current_semver = parse_semver(current_version);
    for entry in entries.flatten() {
        let path = entry.path();
        if !path.is_file() {
            continue;
        }
        let name = match path.file_name().and_then(|n| n.to_str()) {
            Some(n) => n,
            None => continue,
        };
        if name.ends_with(".part") || name.ends_with(".tmp") {
            let _ = fs::remove_file(&path);
            continue;
        }
        if let (Some(cur), Some(pkg_ver)) = (&current_semver, extract_version_from_filename(name)) {
            if &pkg_ver <= cur {
                let _ = fs::remove_file(&path);
            }
        }
    }
}

async fn fetch_manifest(client: &reqwest::Client, url: &str) -> Result<RemoteManifest, String> {
    let resp = client
        .get(url)
        .header(
            reqwest::header::CACHE_CONTROL,
            "no-cache, no-store, max-age=0",
        )
        .header(reqwest::header::PRAGMA, "no-cache")
        .send()
        .await
        .map_err(|e| format!("请求更新清单失败 ({}): {}", url, e))?;
    if !resp.status().is_success() {
        return Err(format!("更新服务器返回状态码 {}", resp.status()));
    }
    resp.json::<RemoteManifest>()
        .await
        .map_err(|e| format!("解析 latest.json 失败: {}", e))
}

pub async fn check_for_updates_async(
    portable_mode: bool,
    mirror_url: &str,
) -> Result<UpdateCheckResult, String> {
    let info = detect_app_version_info(portable_mode);
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(MANIFEST_TIMEOUT_SECS))
        .user_agent(format!("LinenMail/{}", info.version))
        .build()
        .map_err(|e| format!("初始化更新 HTTP 客户端失败: {}", e))?;

    let normalized_mirror = if mirror_url.trim().is_empty() {
        None
    } else {
        Some(validate_mirror_url(mirror_url)?)
    };

    let (manifest, matched_mirror_mode, source_used, used_fallback) =
        if let Some(ref m_base) = normalized_mirror {
            let candidates = build_mirror_manifest_candidates(m_base);
            let mut mirror_hit: Option<(RemoteManifest, MirrorMode)> = None;
            for (mode, candidate_url) in candidates {
                if let Ok(m) = fetch_manifest(&client, &candidate_url).await {
                    mirror_hit = Some((m, mode));
                    break;
                }
            }
            if let Some((m, mode)) = mirror_hit {
                (m, Some(mode), "mirror".to_string(), false)
            } else {
                let direct = fetch_manifest(&client, GITHUB_LATEST_MANIFEST_URL)
                    .await
                    .map_err(|e| format!("镜像源访问失败，回退 GitHub 官方源也失败：{}", e))?;
                (direct, None, "github".to_string(), true)
            }
        } else {
            let direct = fetch_manifest(&client, GITHUB_LATEST_MANIFEST_URL).await?;
            (direct, None, "github".to_string(), false)
        };

    let has_update = is_remote_newer(&info.version, &manifest.version);
    let asset = manifest.platforms.get(&info.channel);

    let file_name = asset
        .map(|a| {
            let candidate = if !a.file_name.trim().is_empty() {
                a.file_name.as_str()
            } else {
                a.url.rsplit('/').next().unwrap_or("")
            };
            derive_safe_file_name(candidate, &manifest.version, &info.channel)
        })
        .unwrap_or_else(|| derive_safe_file_name("", &manifest.version, &info.channel));

    let raw_download_url = if let Some(a) = asset {
        if let (Some(mode), Some(ref m_base)) = (matched_mirror_mode, normalized_mirror) {
            build_mirror_asset_url(mode, m_base, &a.url, &file_name)
        } else {
            a.url.clone()
        }
    } else {
        String::new()
    };

    let download_url = if raw_download_url.is_empty() {
        String::new()
    } else {
        validate_download_url(&raw_download_url, mirror_url)?
    };

    let release_page_url = if manifest.release_url.trim().is_empty() {
        format!(
            "https://github.com/Lightofwang/LinenMail/releases/tag/v{}",
            manifest.version.trim().trim_start_matches(['v', 'V'])
        )
    } else {
        validate_release_page_url(&manifest.release_url, mirror_url)
            .unwrap_or_else(|_| GITHUB_RELEASES_LATEST_URL.to_string())
    };

    Ok(UpdateCheckResult {
        has_update: has_update && !download_url.is_empty(),
        current_version: info.version,
        latest_version: manifest.version,
        published_at: manifest.pub_date,
        notes: manifest.notes,
        channel: info.channel,
        portable_mode: info.portable_mode,
        download_url,
        release_page_url,
        file_name,
        sha256: asset.map(|a| a.sha256.trim().to_ascii_lowercase()).unwrap_or_default(),
        size: asset.map(|a| a.size).unwrap_or(0),
        source_used,
        used_fallback,
    })
}

fn emit_progress(
    app: &AppHandle,
    stage: &str,
    downloaded_bytes: u64,
    total_bytes: u64,
    message: Option<String>,
) {
    let percent = if total_bytes > 0 {
        ((downloaded_bytes as f64 / total_bytes as f64) * 100.0).min(100.0)
    } else if stage == "completed" {
        100.0
    } else {
        0.0
    };
    let _ = app.emit(
        "linenmail://update-progress",
        UpdateProgressEvent {
            stage: stage.to_string(),
            downloaded_bytes,
            total_bytes,
            percent,
            message,
        },
    );
}

#[allow(clippy::too_many_arguments)]
pub async fn download_update_package_async(
    app: &AppHandle,
    data_dir: PathBuf,
    cancel_flag: Arc<AtomicBool>,
    download_url: String,
    version: String,
    channel: String,
    file_name: String,
    expected_sha256: String,
    expected_size: u64,
    configured_mirror: String,
) -> Result<UpdateDownloadResult, String> {
    let expected_hash = expected_sha256.trim().to_ascii_lowercase();
    if !is_valid_sha256_hex(&expected_hash) {
        return Err("更新清单缺少有效的 SHA-256 校验值，已拒绝下载".to_string());
    }

    let safe_url = validate_download_url(&download_url, &configured_mirror)?;
    let safe_name = derive_safe_file_name(&file_name, &version, &channel);

    // Extra safeguard: portable channel must never download an NSIS setup installer
    if channel == "windows-portable" && safe_name.to_ascii_lowercase().contains("-setup.exe") {
        return Err("便携版运行环境禁止下载 NSIS 安装包".to_string());
    }

    let updates_dir = data_dir.join("updates");
    fs::create_dir_all(&updates_dir).map_err(|e| format!("无法创建更新缓存目录: {}", e))?;

    let final_path = updates_dir.join(&safe_name);
    let part_path = updates_dir.join(format!("{}.part", safe_name));

    // Reuse already-downloaded package if SHA-256 matches
    if final_path.is_file() {
        let check_path = final_path.clone();
        if let Ok(Ok(existing_hash)) =
            tokio::task::spawn_blocking(move || compute_file_sha256(&check_path)).await
        {
            if existing_hash == expected_hash {
                let actual_size = fs::metadata(&final_path).map(|m| m.len()).unwrap_or(expected_size);
                emit_progress(
                    app,
                    "completed",
                    actual_size,
                    actual_size,
                    Some("更新包已就绪并通过完整性校验".to_string()),
                );
                return Ok(UpdateDownloadResult {
                    file_path: final_path.to_string_lossy().to_string(),
                    file_name: safe_name,
                    version,
                    sha256: existing_hash,
                    size: actual_size,
                    channel,
                });
            }
        }
        let _ = fs::remove_file(&final_path);
    }

    if cancel_flag.load(Ordering::SeqCst) {
        emit_progress(app, "cancelled", 0, expected_size, Some("已取消下载".to_string()));
        return Err("已取消下载更新包".to_string());
    }

    let client = reqwest::Client::builder()
        .connect_timeout(Duration::from_secs(DOWNLOAD_CONNECT_TIMEOUT_SECS))
        .user_agent(format!("LinenMail/{}", env!("CARGO_PKG_VERSION")))
        .build()
        .map_err(|e| format!("初始化下载客户端失败: {}", e))?;

    let mut resp = match client.get(&safe_url).send().await {
        Ok(r) if r.status().is_success() => r,
        Ok(r) => {
            // If mirror asset URL failed, automatically retry official GitHub release asset URL
            let fallback_github_url = format!(
                "https://github.com/Lightofwang/LinenMail/releases/download/v{}/{}",
                version.trim().trim_start_matches(['v', 'V']),
                safe_name
            );
            if safe_url != fallback_github_url {
                let r2 = client
                    .get(&fallback_github_url)
                    .send()
                    .await
                    .map_err(|e| format!("镜像下载失败且回退 GitHub 失败: {}", e))?;
                if !r2.status().is_success() {
                    return Err(format!("下载更新包失败，服务器返回 HTTP {}", r2.status()));
                }
                r2
            } else {
                return Err(format!("下载更新包失败，服务器返回 HTTP {}", r.status()));
            }
        }
        Err(first_err) => {
            let fallback_github_url = format!(
                "https://github.com/Lightofwang/LinenMail/releases/download/v{}/{}",
                version.trim().trim_start_matches(['v', 'V']),
                safe_name
            );
            if safe_url != fallback_github_url {
                let r2 = client
                    .get(&fallback_github_url)
                    .send()
                    .await
                    .map_err(|e| format!("镜像连接失败 ({})，回退 GitHub 也失败: {}", first_err, e))?;
                if !r2.status().is_success() {
                    return Err(format!("下载更新包失败，服务器返回 HTTP {}", r2.status()));
                }
                r2
            } else {
                return Err(format!("下载更新包连接失败: {}", first_err));
            }
        }
    };

    let total_bytes = resp.content_length().unwrap_or(expected_size);
    let file = File::create(&part_path).map_err(|e| format!("创建临时下载文件失败: {}", e))?;
    let mut writer = BufWriter::with_capacity(64 * 1024, file);
    let mut hasher = Sha256::new();
    let mut downloaded_bytes: u64 = 0;
    let mut last_emit = Instant::now();
    let mut last_percent: i64 = -1;

    emit_progress(app, "downloading", 0, total_bytes, Some("正在下载更新包...".to_string()));

    loop {
        if cancel_flag.load(Ordering::SeqCst) {
            drop(writer);
            let _ = fs::remove_file(&part_path);
            emit_progress(
                app,
                "cancelled",
                downloaded_bytes,
                total_bytes,
                Some("已取消下载".to_string()),
            );
            return Err("已取消下载更新包".to_string());
        }

        let chunk_res = tokio::time::timeout(
            Duration::from_secs(DOWNLOAD_CHUNK_TIMEOUT_SECS),
            resp.chunk(),
        )
        .await;

        let chunk_opt = match chunk_res {
            Ok(Ok(opt)) => opt,
            Ok(Err(e)) => {
                drop(writer);
                let _ = fs::remove_file(&part_path);
                let msg = format!("下载数据流中断: {}", e);
                emit_progress(app, "error", downloaded_bytes, total_bytes, Some(msg.clone()));
                return Err(msg);
            }
            Err(_) => {
                drop(writer);
                let _ = fs::remove_file(&part_path);
                let msg = "下载超时，请检查网络或配置镜像加速地址后重试".to_string();
                emit_progress(app, "error", downloaded_bytes, total_bytes, Some(msg.clone()));
                return Err(msg);
            }
        };

        let Some(chunk) = chunk_opt else {
            break;
        };

        if let Err(e) = writer.write_all(chunk.as_ref()) {
            drop(writer);
            let _ = fs::remove_file(&part_path);
            let msg = format!("写入更新文件失败: {}", e);
            emit_progress(app, "error", downloaded_bytes, total_bytes, Some(msg.clone()));
            return Err(msg);
        }
        hasher.update(chunk.as_ref());
        downloaded_bytes += chunk.len() as u64;

        let cur_pct = if total_bytes > 0 {
            ((downloaded_bytes * 100) / total_bytes) as i64
        } else {
            0
        };
        if last_emit.elapsed().as_millis() >= PROGRESS_EMIT_INTERVAL_MS || cur_pct > last_percent {
            last_emit = Instant::now();
            last_percent = cur_pct;
            emit_progress(app, "downloading", downloaded_bytes, total_bytes, None);
        }
    }

    if let Err(e) = writer.flush() {
        drop(writer);
        let _ = fs::remove_file(&part_path);
        return Err(format!("刷新更新文件缓冲失败: {}", e));
    }
    drop(writer);

    emit_progress(
        app,
        "verifying",
        downloaded_bytes,
        total_bytes.max(downloaded_bytes),
        Some("正在校验 SHA-256 完整性...".to_string()),
    );

    let actual_hash = to_hex_lower(&hasher.finalize());
    if actual_hash != expected_hash {
        let _ = fs::remove_file(&part_path);
        let msg = format!(
            "SHA-256 完整性校验失败，已自动删除损坏文件（预期 {}...，实际 {}...）",
            &expected_hash[..12],
            &actual_hash[..12]
        );
        emit_progress(app, "error", downloaded_bytes, total_bytes, Some(msg.clone()));
        return Err(msg);
    }

    if final_path.exists() {
        let _ = fs::remove_file(&final_path);
    }
    fs::rename(&part_path, &final_path).map_err(|e| {
        let _ = fs::remove_file(&part_path);
        format!("保存已校验更新包失败: {}", e)
    })?;

    emit_progress(
        app,
        "completed",
        downloaded_bytes,
        total_bytes.max(downloaded_bytes),
        Some("下载完成且 SHA-256 校验通过".to_string()),
    );

    Ok(UpdateDownloadResult {
        file_path: final_path.to_string_lossy().to_string(),
        file_name: safe_name,
        version,
        sha256: actual_hash,
        size: downloaded_bytes,
        channel,
    })
}

#[cfg_attr(not(any(desktop, target_os = "android")), allow(dead_code))]
fn resolve_confined_update_file(data_dir: &Path, raw_file_path: &str) -> Result<PathBuf, String> {
    let updates_dir = data_dir.join("updates");
    let canon_dir = fs::canonicalize(&updates_dir)
        .map_err(|_| "更新缓存目录不存在，请先下载更新包".to_string())?;
    let canon_file = fs::canonicalize(Path::new(raw_file_path))
        .map_err(|_| "未找到已下载的更新安装包，请重新下载".to_string())?;
    if !canon_file.starts_with(&canon_dir) || !canon_file.is_file() {
        return Err("更新文件路径不在受信任的更新目录内，已拒绝执行".to_string());
    }
    Ok(strip_windows_verbatim_prefix(&canon_file))
}

#[cfg(desktop)]
async fn prepare_safe_desktop_exit(db: &Arc<Mutex<Database>>) {
    crate::ALLOW_FORCE_EXIT.store(true, Ordering::SeqCst);
    crate::stop_all_idle_workers();

    // Acquire and release DB mutex to ensure no active SQLite transaction is in flight
    if let Ok(guard) = db.lock() {
        drop(guard);
    }
    tokio::time::sleep(Duration::from_millis(350)).await;
}

#[cfg(all(desktop, target_os = "windows"))]
fn spawn_windows_portable_swapper(
    exe_dir: &Path,
    target_exe: &Path,
    new_exe: &Path,
    bak_exe: &Path,
    current_pid: u32,
) -> Result<(), String> {
    use std::os::windows::process::CommandExt;
    const CREATE_NO_WINDOW: u32 = 0x08000000;

    // Static PowerShell script reading paths strictly from environment variables (zero shell interpolation)
    let ps_script = r#"
$ErrorActionPreference = 'Stop'
$pidVal = [int]$env:LINENMAIL_PID
$exePath = $env:LINENMAIL_EXE
$newPath = $env:LINENMAIL_NEW
$bakPath = $env:LINENMAIL_BAK
$workDir = $env:LINENMAIL_WORKDIR

for ($i = 0; $i -lt 120; $i++) {
  if (-not (Get-Process -Id $pidVal -ErrorAction SilentlyContinue)) { break }
  Start-Sleep -Milliseconds 250
}
Start-Sleep -Milliseconds 300

if (Test-Path -LiteralPath $bakPath) {
  Remove-Item -LiteralPath $bakPath -Force -ErrorAction SilentlyContinue
}

$movedOld = $false
for ($retry = 0; $retry -lt 20; $retry++) {
  try {
    if (Test-Path -LiteralPath $exePath) {
      Move-Item -LiteralPath $exePath -Destination $bakPath -Force
    }
    $movedOld = $true
    break
  } catch {
    Start-Sleep -Milliseconds 300
  }
}

if (-not $movedOld) { exit 1 }

try {
  Move-Item -LiteralPath $newPath -Destination $exePath -Force
} catch {
  if (Test-Path -LiteralPath $bakPath) {
    Move-Item -LiteralPath $bakPath -Destination $exePath -Force -ErrorAction SilentlyContinue
  }
  exit 1
}

Start-Process -FilePath $exePath -WorkingDirectory $workDir
"#;

    std::process::Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-WindowStyle",
            "Hidden",
            "-ExecutionPolicy",
            "Bypass",
            "-Command",
            ps_script,
        ])
        .env("LINENMAIL_PID", current_pid.to_string())
        .env("LINENMAIL_EXE", target_exe)
        .env("LINENMAIL_NEW", new_exe)
        .env("LINENMAIL_BAK", bak_exe)
        .env("LINENMAIL_WORKDIR", exe_dir)
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("启动便携版静默替换进程失败: {}", e))?;

    Ok(())
}

pub async fn install_downloaded_update_async(
    app: &AppHandle,
    db: Arc<Mutex<Database>>,
    downloaded: Option<UpdateDownloadResult>,
    last_check: Option<UpdateCheckResult>,
) -> Result<InstallUpdateResult, String> {
    let (data_dir, portable_mode, configured_mirror) = {
        let guard = db.lock().map_err(|_| "数据库锁异常".to_string())?;
        let mirror = guard
            .get_system_settings()
            .map(|s| s.update_mirror_url)
            .unwrap_or_default();
        (guard.data_dir.clone(), guard.portable_mode, mirror)
    };

    #[cfg(target_os = "android")]
    {
        let _ = (app, portable_mode, last_check, configured_mirror);
        let pkg = downloaded.ok_or_else(|| {
            "尚未下载并通过校验的更新安装包，请先下载更新包后再安装".to_string()
        })?;
        let expected_hash = pkg.sha256.trim().to_ascii_lowercase();
        if !is_valid_sha256_hex(&expected_hash) {
            return Err("安装前缺少有效的 SHA-256 校验值".to_string());
        }

        let canon_file = resolve_confined_update_file(&data_dir, &pkg.file_path)?;
        let file_name_lower = canon_file
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !file_name_lower.ends_with(".apk") {
            return Err("Android 更新文件必须为 .apk 安装包".to_string());
        }

        let verify_path = canon_file.clone();
        let actual_hash = tokio::task::spawn_blocking(move || compute_file_sha256(&verify_path))
            .await
            .map_err(|e| format!("校验任务异常中断: {}", e))??;

        if actual_hash != expected_hash {
            let _ = fs::remove_file(&canon_file);
            return Err("APK 安装包 SHA-256 二次校验不通过，已删除该文件，请重新下载".to_string());
        }

        Ok(InstallUpdateResult {
            action: "install_android_apk".to_string(),
            message: "正在调起 Android 系统安装器...".to_string(),
            download_url: None,
            file_path: Some(canon_file.to_string_lossy().to_string()),
        })
    }

    #[cfg(desktop)]
    {
        let _ = (last_check, configured_mirror);
        let pkg = downloaded.ok_or_else(|| {
            "尚未下载并通过校验的更新安装包，请先下载更新包后再安装".to_string()
        })?;
        let expected_hash = pkg.sha256.trim().to_ascii_lowercase();
        if !is_valid_sha256_hex(&expected_hash) {
            return Err("安装前缺少有效的 SHA-256 校验值".to_string());
        }

        let canon_file = resolve_confined_update_file(&data_dir, &pkg.file_path)?;
        let verify_path = canon_file.clone();
        let actual_hash = tokio::task::spawn_blocking(move || compute_file_sha256(&verify_path))
            .await
            .map_err(|e| format!("校验任务异常中断: {}", e))??;

        if actual_hash != expected_hash {
            let _ = fs::remove_file(&canon_file);
            return Err("安装包 SHA-256 二次校验不通过，已删除该文件，请重新下载".to_string());
        }

        #[cfg(target_os = "windows")]
        {
            let file_name_lower = canon_file
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();

            if !file_name_lower.ends_with(".exe") {
                return Err("Windows 更新文件必须为 .exe 格式".to_string());
            }

            if portable_mode {
                if file_name_lower.contains("-setup.exe") {
                    return Err("检测到便携版运行环境，已阻止启动 NSIS 安装器".to_string());
                }
                let raw_current_exe = std::env::current_exe()
                    .map_err(|e| format!("无法获取当前程序路径: {}", e))?;
                let target_exe = strip_windows_verbatim_prefix(&raw_current_exe);
                let exe_dir = target_exe
                    .parent()
                    .ok_or_else(|| "无法定位便携版程序所在目录".to_string())?;
                let exe_name = target_exe
                    .file_name()
                    .and_then(|n| n.to_str())
                    .filter(|s| !s.is_empty())
                    .ok_or_else(|| "无法解析当前便携版程序文件名".to_string())?;
                let new_exe = exe_dir.join(format!("{}.new", exe_name));
                let bak_exe = exe_dir.join(format!("{}.bak", exe_name));

                fs::copy(&canon_file, &new_exe)
                    .map_err(|e| format!("无法写入便携版新程序 ({}.new): {}", exe_name, e))?;

                prepare_safe_desktop_exit(&db).await;

                if let Err(err) = spawn_windows_portable_swapper(
                    exe_dir,
                    &target_exe,
                    &new_exe,
                    &bak_exe,
                    std::process::id(),
                ) {
                    crate::ALLOW_FORCE_EXIT.store(false, Ordering::SeqCst);
                    let _ = fs::remove_file(&new_exe);
                    return Err(err);
                }

                let exit_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(120)).await;
                    exit_handle.exit(0);
                });

                Ok(InstallUpdateResult {
                    action: "restarting_portable".to_string(),
                    message: "正在安全退出并自动替换便携版程序，您的 portable.flag 与本地数据将完整保留...".to_string(),
                    download_url: None,
                    file_path: None,
                })
            } else {
                prepare_safe_desktop_exit(&db).await;

                if let Err(e) = std::process::Command::new(&canon_file).spawn() {
                    crate::ALLOW_FORCE_EXIT.store(false, Ordering::SeqCst);
                    return Err(format!("启动 Windows 安装向导失败: {}", e));
                }

                let exit_handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    tokio::time::sleep(Duration::from_millis(120)).await;
                    exit_handle.exit(0);
                });

                Ok(InstallUpdateResult {
                    action: "restarting_nsis".to_string(),
                    message: "已启动安装程序并正在安全退出素笺，请按安装向导完成覆盖升级。".to_string(),
                    download_url: None,
                    file_path: None,
                })
            }
        }

        #[cfg(target_os = "macos")]
        {
            let _ = (app, portable_mode);
            let file_name_lower = canon_file
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("")
                .to_ascii_lowercase();
            if !file_name_lower.ends_with(".dmg") {
                return Err("macOS 更新文件必须为 .dmg 磁盘镜像".to_string());
            }

            std::process::Command::new("open")
                .arg(&canon_file)
                .spawn()
                .map_err(|e| format!("无法打开 .dmg 安装镜像: {}", e))?;

            Ok(InstallUpdateResult {
                action: "opened_dmg".to_string(),
                message: "已挂载并打开新版 .dmg，请将 LinenMail.app 拖入 Applications 文件夹替换安装。".to_string(),
                download_url: None,
                file_path: None,
            })
        }

        #[cfg(not(any(target_os = "windows", target_os = "macos")))]
        {
            let _ = (app, portable_mode, canon_file);
            Ok(InstallUpdateResult {
                action: "unsupported".to_string(),
                message: "当前系统暂不支持自动安装，请前往 GitHub Release 手动下载。".to_string(),
                download_url: Some(GITHUB_RELEASES_LATEST_URL.to_string()),
                file_path: None,
            })
        }
    }

    #[cfg(not(any(desktop, target_os = "android")))]
    {
        let _ = (app, data_dir, portable_mode, downloaded);
        let raw = last_check
            .and_then(|c| {
                if !c.download_url.trim().is_empty() {
                    Some(c.download_url)
                } else if !c.release_page_url.trim().is_empty() {
                    Some(c.release_page_url)
                } else {
                    None
                }
            })
            .unwrap_or_else(|| GITHUB_RELEASES_LATEST_URL.to_string());
        let validated = validate_release_page_url(&raw, &configured_mirror)
            .unwrap_or_else(|_| GITHUB_RELEASES_LATEST_URL.to_string());
        Ok(InstallUpdateResult {
            action: "open_url".to_string(),
            message: "请前往发布页手动下载更新包。".to_string(),
            download_url: Some(validated),
            file_path: None,
        })
    }
}

pub fn open_release_page_validated(url: &str, configured_mirror: &str) -> Result<String, String> {
    let target = if url.trim().is_empty() {
        GITHUB_RELEASES_LATEST_URL
    } else {
        url.trim()
    };
    let validated = validate_release_page_url(target, configured_mirror)?;

    #[cfg(all(desktop, target_os = "windows"))]
    {
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", &validated])
            .spawn()
            .map_err(|e| format!("无法调用系统浏览器打开链接: {}", e))?;
    }

    #[cfg(all(desktop, target_os = "macos"))]
    {
        std::process::Command::new("open")
            .arg(&validated)
            .spawn()
            .map_err(|e| format!("无法调用系统浏览器打开链接: {}", e))?;
    }

    #[cfg(all(desktop, not(any(target_os = "windows", target_os = "macos"))))]
    {
        std::process::Command::new("xdg-open")
            .arg(&validated)
            .spawn()
            .map_err(|e| format!("无法调用系统浏览器打开链接: {}", e))?;
    }

    Ok(validated)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_semver_comparison() {
        assert!(is_remote_newer("1.0.1", "1.0.2"));
        assert!(is_remote_newer("v1.0.1", "v1.1.0"));
        assert!(is_remote_newer("1.0.2-beta.1", "1.0.2-beta.2"));
        assert!(is_remote_newer("1.0.2-rc.1", "1.0.2"));
        assert!(!is_remote_newer("1.0.2", "1.0.2"));
        assert!(!is_remote_newer("1.0.3", "1.0.2"));
        assert!(!is_remote_newer("1.0.2", "1.0.2-rc.1"));
        assert!(!is_remote_newer("invalid", "1.0.2"));
    }

    #[test]
    fn test_release_url_allowlist() {
        assert!(validate_release_page_url(
            "https://github.com/Lightofwang/LinenMail/releases/latest",
            ""
        )
        .is_ok());
        assert!(validate_release_page_url(
            "https://github.com/Lightofwang/LinenMail/releases/download/v1.0.2/LinenMail_1.0.2_android-arm64.apk",
            ""
        )
        .is_ok());
        assert!(validate_release_page_url(
            "http://github.com/Lightofwang/LinenMail/releases/latest",
            ""
        )
        .is_err());
        assert!(validate_release_page_url(
            "https://github.com/OtherUser/OtherRepo/releases/latest",
            ""
        )
        .is_err());
        assert!(validate_release_page_url(
            "https://github.com@evil.com/Lightofwang/LinenMail/releases/latest",
            ""
        )
        .is_err());
        assert!(validate_release_page_url(
            "https://mirror.example.com/linenmail/LinenMail_1.0.2_android-arm64.apk",
            "https://mirror.example.com/linenmail"
        )
        .is_ok());
    }

    #[test]
    fn test_mirror_modes_and_asset_url_construction() {
        let official_asset =
            "https://github.com/Lightofwang/LinenMail/releases/download/v1.0.2/LinenMail_1.0.2_x64-setup.exe";
        let file_name = "LinenMail_1.0.2_x64-setup.exe";

        // 1. Directory & ProxyPrefix candidates for non-template mirrors
        let dir_mirror = validate_mirror_url("https://mirror.example.com/linenmail/").unwrap();
        let candidates = build_mirror_manifest_candidates(&dir_mirror);
        assert_eq!(candidates.len(), 2);
        assert_eq!(
            candidates[0],
            (
                MirrorMode::Directory,
                "https://mirror.example.com/linenmail/latest.json".to_string()
            )
        );
        assert_eq!(
            candidates[1],
            (
                MirrorMode::ProxyPrefix,
                format!(
                    "https://mirror.example.com/linenmail/{}",
                    GITHUB_LATEST_MANIFEST_URL
                )
            )
        );
        let dir_asset =
            build_mirror_asset_url(MirrorMode::Directory, &dir_mirror, official_asset, file_name);
        assert_eq!(
            dir_asset,
            "https://mirror.example.com/linenmail/LinenMail_1.0.2_x64-setup.exe"
        );
        assert!(validate_download_url(&dir_asset, &dir_mirror).is_ok());

        // 2. GitHub reverse-proxy prefix (e.g. https://ghfast.top)
        let proxy_mirror = validate_mirror_url("https://ghfast.top/").unwrap();
        let proxy_candidates = build_mirror_manifest_candidates(&proxy_mirror);
        assert_eq!(
            proxy_candidates[1],
            (
                MirrorMode::ProxyPrefix,
                format!("https://ghfast.top/{}", GITHUB_LATEST_MANIFEST_URL)
            )
        );
        let proxy_asset = build_mirror_asset_url(
            MirrorMode::ProxyPrefix,
            &proxy_mirror,
            official_asset,
            file_name,
        );
        assert_eq!(proxy_asset, format!("https://ghfast.top/{}", official_asset));
        assert!(validate_download_url(&proxy_asset, &proxy_mirror).is_ok());
        assert!(validate_release_page_url(&proxy_asset, &proxy_mirror).is_ok());

        // 3. Explicit {url} template mirror
        let tpl_mirror =
            validate_mirror_url("https://mirror.example.com/proxy?url={url}").unwrap();
        let tpl_candidates = build_mirror_manifest_candidates(&tpl_mirror);
        assert_eq!(
            tpl_candidates,
            vec![(
                MirrorMode::Template,
                format!(
                    "https://mirror.example.com/proxy?url={}",
                    GITHUB_LATEST_MANIFEST_URL
                )
            )]
        );
        let tpl_asset =
            build_mirror_asset_url(MirrorMode::Template, &tpl_mirror, official_asset, file_name);
        assert_eq!(
            tpl_asset,
            format!("https://mirror.example.com/proxy?url={}", official_asset)
        );
        assert!(validate_download_url(&tpl_asset, &tpl_mirror).is_ok());
    }

    #[test]
    fn test_strip_windows_verbatim_prefix() {
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\C:\Users\demo\LinenMail\setup.exe")),
            PathBuf::from(r"C:\Users\demo\LinenMail\setup.exe")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new(r"\\?\UNC\fileserver\share\setup.exe")),
            PathBuf::from(r"\\fileserver\share\setup.exe")
        );
        assert_eq!(
            strip_windows_verbatim_prefix(Path::new("/Users/demo/LinenMail.dmg")),
            PathBuf::from("/Users/demo/LinenMail.dmg")
        );
    }
}
