pub mod carddav;
pub mod crypto;
pub mod db;
pub mod engine;
pub mod mail_protocol;
pub mod models;

pub use engine::{is_in_quiet_hours, MailEngine, SyncOutcome};

/// Install the pure-Rust `ring` crypto provider for `rustls` once per process
/// (used by IMAP/SMTP/HTTPS across Windows, macOS, Android, and HarmonyOS).
pub fn install_crypto_provider() {
    let _ = rustls::crypto::ring::default_provider().install_default();
}
