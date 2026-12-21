use aes_gcm::{
    aead::{Aead, KeyInit, Payload},
    Aes256Gcm, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::Path;

const KEY_FILE_NAME: &str = ".linenmail.key";

pub const BACKUP_APP_NAME: &str = "LinenMail";
pub const BACKUP_FORMAT_V1: &str = "linenmail-backup-v1";
pub const BACKUP_KDF_PBKDF2: &str = "pbkdf2-hmac-sha256";
pub const BACKUP_KDF_ITERATIONS: u32 = 150_000;
pub const BACKUP_KDF_MIN_ITERATIONS: u32 = 10_000;
pub const BACKUP_KDF_MAX_ITERATIONS: u32 = 1_000_000;
pub const BACKUP_MAX_RAW_BYTES: usize = 16 * 1024 * 1024;
pub const BACKUP_MIN_PASSPHRASE_CHARS: usize = 6;
const BACKUP_AAD: &[u8] = b"linenmail-backup-v1";
const BACKUP_DECRYPT_ERR: &str = "备份口令错误或备份文件已被篡改/损坏";

pub struct LocalCipher {
    key: [u8; 32],
}

impl LocalCipher {
    pub fn load_or_create(data_dir: &Path) -> Result<Self, String> {
        let key_path = data_dir.join(KEY_FILE_NAME);
        if key_path.exists() {
            if let Ok(encoded) = fs::read_to_string(&key_path) {
                if let Ok(bytes) = B64.decode(encoded.trim()) {
                    if bytes.len() == 32 {
                        let mut key = [0u8; 32];
                        key.copy_from_slice(&bytes);
                        return Ok(Self { key });
                    }
                }
            }
            // Key file exists but is unreadable/corrupted/truncated — back it up and regenerate
            let backup_path = data_dir.join(format!("{}.corrupt", KEY_FILE_NAME));
            let _ = fs::rename(&key_path, &backup_path);
        }

        let mut key = [0u8; 32];
        rand::thread_rng().fill_bytes(&mut key);
        let encoded = B64.encode(key);
        fs::write(&key_path, encoded).map_err(|e| format!("无法创建本地密钥文件: {}", e))?;

        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&key_path, fs::Permissions::from_mode(0o600));
        }

        Ok(Self { key })
    }

    pub fn encrypt(&self, plaintext: &str) -> Result<String, String> {
        if plaintext.is_empty() {
            return Ok(String::new());
        }
        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|e| format!("加密引擎初始化失败: {}", e))?;
        let mut nonce_bytes = [0u8; 12];
        rand::thread_rng().fill_bytes(&mut nonce_bytes);
        let nonce = Nonce::from_slice(&nonce_bytes);
        let ciphertext = cipher
            .encrypt(nonce, plaintext.as_bytes())
            .map_err(|e| format!("凭证加密失败: {}", e))?;

        let mut combined = Vec::with_capacity(12 + ciphertext.len());
        combined.extend_from_slice(&nonce_bytes);
        combined.extend_from_slice(&ciphertext);
        Ok(format!("enc:v1:{}", B64.encode(combined)))
    }

    pub fn decrypt(&self, stored: &str) -> Result<String, String> {
        if stored.is_empty() {
            return Ok(String::new());
        }
        let payload = stored
            .strip_prefix("enc:v1:")
            .ok_or_else(|| "未知的密文版本".to_string())?;
        let combined = B64
            .decode(payload)
            .map_err(|e| format!("密文解码失败: {}", e))?;
        if combined.len() <= 12 {
            return Err("密文数据不完整".to_string());
        }
        let (nonce_bytes, ciphertext) = combined.split_at(12);
        let cipher = Aes256Gcm::new_from_slice(&self.key)
            .map_err(|e| format!("解密引擎初始化失败: {}", e))?;
        let plaintext = cipher
            .decrypt(Nonce::from_slice(nonce_bytes), ciphertext)
            .map_err(|e| format!("凭证解密失败: {}", e))?;
        String::from_utf8(plaintext).map_err(|e| format!("解密文本编码无效: {}", e))
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct EncryptedBackupEnvelope {
    app: String,
    format: String,
    kdf: String,
    iterations: u32,
    salt: String,
    nonce: String,
    created_at: String,
    app_version: String,
    ciphertext: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BackupEnvelopeMeta {
    pub created_at: String,
    pub app_version: String,
}

fn prepare_hmac_sha256_states(key: &[u8]) -> (Sha256, Sha256) {
    const BLOCK_SIZE: usize = 64;
    let mut key_block = [0u8; BLOCK_SIZE];
    if key.len() > BLOCK_SIZE {
        let hashed = Sha256::digest(key);
        key_block[..32].copy_from_slice(&hashed);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }

    let mut ipad = [0u8; BLOCK_SIZE];
    let mut opad = [0u8; BLOCK_SIZE];
    for i in 0..BLOCK_SIZE {
        ipad[i] = key_block[i] ^ 0x36;
        opad[i] = key_block[i] ^ 0x5c;
    }

    let mut inner_base = Sha256::new();
    inner_base.update(ipad);
    let mut outer_base = Sha256::new();
    outer_base.update(opad);
    (inner_base, outer_base)
}

fn hmac_sha256_with_states(inner_base: &Sha256, outer_base: &Sha256, chunks: &[&[u8]]) -> [u8; 32] {
    let mut inner = inner_base.clone();
    for chunk in chunks {
        inner.update(chunk);
    }
    let inner_digest = inner.finalize();

    let mut outer = outer_base.clone();
    outer.update(inner_digest);
    let outer_digest = outer.finalize();

    let mut out = [0u8; 32];
    out.copy_from_slice(&outer_digest);
    out
}

/// RFC 2898 PBKDF2-HMAC-SHA256 deriving a 32-byte (256-bit) key.
fn pbkdf2_hmac_sha256(password: &[u8], salt: &[u8], iterations: u32) -> [u8; 32] {
    let (inner_base, outer_base) = prepare_hmac_sha256_states(password);
    let block_index = 1u32.to_be_bytes();
    let mut u = hmac_sha256_with_states(&inner_base, &outer_base, &[salt, &block_index]);
    let mut dk = u;

    for _ in 1..iterations {
        u = hmac_sha256_with_states(&inner_base, &outer_base, &[&u]);
        for j in 0..32 {
            dk[j] ^= u[j];
        }
    }
    dk
}

pub fn validate_export_passphrase(passphrase: &str) -> Result<(), String> {
    if passphrase.is_empty() || passphrase.chars().count() < BACKUP_MIN_PASSPHRASE_CHARS {
        return Err(format!(
            "备份加密口令至少需要 {} 位字符",
            BACKUP_MIN_PASSPHRASE_CHARS
        ));
    }
    Ok(())
}

fn parse_and_validate_envelope(
    raw: &str,
) -> Result<(EncryptedBackupEnvelope, Vec<u8>, Vec<u8>, Vec<u8>), String> {
    if raw.len() > BACKUP_MAX_RAW_BYTES {
        return Err("备份文件体积超过 16 MB 上限，已拒绝解析".to_string());
    }
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err("备份内容为空，请选择或粘贴有效的 .linenbackup 备份".to_string());
    }

    let envelope: EncryptedBackupEnvelope = serde_json::from_str(trimmed)
        .map_err(|_| "不是有效的素笺加密备份文件（JSON 结构无效）".to_string())?;

    if envelope.app != BACKUP_APP_NAME || envelope.format != BACKUP_FORMAT_V1 {
        return Err("不是受支持的素笺配置备份格式（仅支持 linenmail-backup-v1）".to_string());
    }
    if envelope.kdf != BACKUP_KDF_PBKDF2 {
        return Err("备份文件使用了不受支持的密钥派生算法".to_string());
    }
    if envelope.iterations < BACKUP_KDF_MIN_ITERATIONS
        || envelope.iterations > BACKUP_KDF_MAX_ITERATIONS
    {
        return Err("备份文件的加密迭代参数超出安全范围，已拒绝解密".to_string());
    }

    let salt = B64
        .decode(envelope.salt.trim())
        .map_err(|_| "备份文件缺少有效的随机盐值".to_string())?;
    if salt.len() != 16 {
        return Err("备份文件的随机盐长度无效".to_string());
    }

    let nonce = B64
        .decode(envelope.nonce.trim())
        .map_err(|_| "备份文件缺少有效的随机向量".to_string())?;
    if nonce.len() != 12 {
        return Err("备份文件的随机向量长度无效".to_string());
    }

    let ciphertext = B64
        .decode(envelope.ciphertext.trim())
        .map_err(|_| "备份密文编码无效".to_string())?;
    if ciphertext.len() <= 16 {
        return Err("备份密文数据不完整".to_string());
    }

    Ok((envelope, salt, nonce, ciphertext))
}

pub fn inspect_backup_envelope(raw: &str) -> Result<BackupEnvelopeMeta, String> {
    let (envelope, _, _, _) = parse_and_validate_envelope(raw)?;
    Ok(BackupEnvelopeMeta {
        created_at: envelope.created_at,
        app_version: envelope.app_version,
    })
}

pub fn encrypt_backup_envelope(
    plaintext_json: &str,
    passphrase: &str,
    created_at: &str,
    app_version: &str,
) -> Result<String, String> {
    validate_export_passphrase(passphrase)?;

    let mut salt = [0u8; 16];
    let mut nonce_bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut salt);
    rand::thread_rng().fill_bytes(&mut nonce_bytes);

    let key = pbkdf2_hmac_sha256(passphrase.as_bytes(), &salt, BACKUP_KDF_ITERATIONS);
    let cipher =
        Aes256Gcm::new_from_slice(&key).map_err(|_| "备份加密引擎初始化失败".to_string())?;
    let ciphertext = cipher
        .encrypt(
            Nonce::from_slice(&nonce_bytes),
            Payload {
                msg: plaintext_json.as_bytes(),
                aad: BACKUP_AAD,
            },
        )
        .map_err(|_| "配置备份加密失败".to_string())?;

    let envelope = EncryptedBackupEnvelope {
        app: BACKUP_APP_NAME.to_string(),
        format: BACKUP_FORMAT_V1.to_string(),
        kdf: BACKUP_KDF_PBKDF2.to_string(),
        iterations: BACKUP_KDF_ITERATIONS,
        salt: B64.encode(salt),
        nonce: B64.encode(nonce_bytes),
        created_at: created_at.to_string(),
        app_version: app_version.to_string(),
        ciphertext: B64.encode(ciphertext),
    };

    serde_json::to_string_pretty(&envelope).map_err(|e| format!("序列化加密备份失败: {}", e))
}

pub fn decrypt_backup_envelope(
    raw: &str,
    passphrase: &str,
) -> Result<(String, BackupEnvelopeMeta), String> {
    if passphrase.is_empty() {
        return Err("请输入备份解密口令".to_string());
    }
    let (envelope, salt, nonce, ciphertext) = parse_and_validate_envelope(raw)?;

    let key = pbkdf2_hmac_sha256(passphrase.as_bytes(), &salt, envelope.iterations);
    let cipher =
        Aes256Gcm::new_from_slice(&key).map_err(|_| BACKUP_DECRYPT_ERR.to_string())?;
    let plaintext = cipher
        .decrypt(
            Nonce::from_slice(&nonce),
            Payload {
                msg: ciphertext.as_slice(),
                aad: BACKUP_AAD,
            },
        )
        .map_err(|_| BACKUP_DECRYPT_ERR.to_string())?;

    let text = String::from_utf8(plaintext).map_err(|_| BACKUP_DECRYPT_ERR.to_string())?;
    let meta = BackupEnvelopeMeta {
        created_at: envelope.created_at,
        app_version: envelope.app_version,
    };
    Ok((text, meta))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn to_hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{:02x}", b)).collect()
    }

    #[test]
    fn test_pbkdf2_hmac_sha256_rfc_vectors() {
        let dk1 = pbkdf2_hmac_sha256(b"password", b"salt", 1);
        assert_eq!(
            to_hex(&dk1),
            "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"
        );

        let dk2 = pbkdf2_hmac_sha256(b"password", b"salt", 2);
        assert_eq!(
            to_hex(&dk2),
            "ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43"
        );
    }

    #[test]
    fn test_backup_envelope_roundtrip_and_inspect() {
        let payload = r#"{"schemaVersion":1,"accounts":[{"email":"alice@example.com"}]}"#;
        let encrypted = encrypt_backup_envelope(
            payload,
            "MySecretPass!99",
            "2026-12-11T17:00:00+08:00",
            "1.1.3",
        )
        .expect("encrypt should succeed");

        let meta = inspect_backup_envelope(&encrypted).expect("inspect should succeed");
        assert_eq!(meta.created_at, "2026-12-11T17:00:00+08:00");
        assert_eq!(meta.app_version, "1.1.3");

        let (decrypted, dec_meta) =
            decrypt_backup_envelope(&encrypted, "MySecretPass!99").expect("decrypt should succeed");
        assert_eq!(decrypted, payload);
        assert_eq!(dec_meta.app_version, "1.1.3");
    }

    #[test]
    fn test_backup_envelope_wrong_passphrase_fails() {
        let encrypted = encrypt_backup_envelope(
            r#"{"ok":true}"#,
            "CorrectPass123",
            "2026-12-11T17:00:00+08:00",
            "1.1.3",
        )
        .expect("encrypt should succeed");

        let err = decrypt_backup_envelope(&encrypted, "WrongPass123")
            .expect_err("wrong passphrase must fail");
        assert_eq!(err, BACKUP_DECRYPT_ERR);
    }

    #[test]
    fn test_backup_envelope_tampered_fields_fail() {
        let encrypted = encrypt_backup_envelope(
            r#"{"secret":"value"}"#,
            "TamperCheck123",
            "2026-12-11T17:00:00+08:00",
            "1.1.3",
        )
        .expect("encrypt should succeed");

        let mut env: EncryptedBackupEnvelope =
            serde_json::from_str(&encrypted).expect("valid envelope json");

        // 1. Tamper ciphertext
        let mut ct = B64.decode(&env.ciphertext).expect("valid ct");
        ct[0] ^= 0xff;
        let mut bad_ct = env.clone();
        bad_ct.ciphertext = B64.encode(ct);
        let raw_bad_ct = serde_json::to_string(&bad_ct).expect("serialize");
        assert!(decrypt_backup_envelope(&raw_bad_ct, "TamperCheck123").is_err());

        // 2. Tamper salt
        let mut salt = B64.decode(&env.salt).expect("valid salt");
        salt[0] ^= 0x01;
        let mut bad_salt = env.clone();
        bad_salt.salt = B64.encode(salt);
        let raw_bad_salt = serde_json::to_string(&bad_salt).expect("serialize");
        assert!(decrypt_backup_envelope(&raw_bad_salt, "TamperCheck123").is_err());

        // 3. Tamper nonce
        let mut nonce = B64.decode(&env.nonce).expect("valid nonce");
        nonce[0] ^= 0x01;
        env.nonce = B64.encode(nonce);
        let raw_bad_nonce = serde_json::to_string(&env).expect("serialize");
        assert!(decrypt_backup_envelope(&raw_bad_nonce, "TamperCheck123").is_err());
    }

    #[test]
    fn test_backup_envelope_rejects_short_passphrase_and_excessive_iterations() {
        assert!(encrypt_backup_envelope(
            r#"{"ok":true}"#,
            "12345",
            "2026-12-11T17:00:00+08:00",
            "1.1.3",
        )
        .is_err());

        let encrypted = encrypt_backup_envelope(
            r#"{"ok":true}"#,
            "ValidPass123",
            "2026-12-11T17:00:00+08:00",
            "1.1.3",
        )
        .expect("encrypt should succeed");

        let mut env: EncryptedBackupEnvelope =
            serde_json::from_str(&encrypted).expect("valid envelope json");
        env.iterations = 50_000_000;
        let raw_dos = serde_json::to_string(&env).expect("serialize");
        assert!(inspect_backup_envelope(&raw_dos).is_err());
        assert!(decrypt_backup_envelope(&raw_dos, "ValidPass123").is_err());
    }
}
