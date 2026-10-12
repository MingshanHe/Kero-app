//! Per-machine configuration (NOT synced): which data folder to use,
//! the Google OAuth client and the list of signed-in accounts.
//! Refresh tokens live in the OS keychain, never in this file.

use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GoogleAccount {
    pub email: String,
    pub name: Option<String>,
    pub picture: Option<String>,
    pub color: String,
    /// OAuth scopes granted for this account.
    pub scopes: Vec<String>,
    /// OAuth client this account signed in with. Its refresh token only works
    /// with that client, so it's kept per account ("" = the default client).
    pub client_id: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Config {
    pub data_dir: Option<String>,
    pub google_client_id: String,
    pub google_client_secret: String,
    pub accounts: Vec<GoogleAccount>,
    /// Calendars switched off in the UI, as "email|calendarId".
    pub hidden_calendars: Vec<String>,
    /// UI preferences owned by the frontend (language, theme, …).
    pub ui: serde_json::Value,
    pub ai: AiConfig,
    pub github: GithubConfig,
    pub widget: WidgetConfig,
    pub license: LicenseConfig,
    pub update: UpdateConfig,
    pub account: AccountConfig,
}

/// Kero account (Google sign-in) on this computer; the session token is in the keychain.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AccountConfig {
    pub signed_in: bool,
    pub email: String,
    pub name: String,
    pub picture: String,
    /// Beta access (invited, or redeemed a license key).
    pub access: bool,
    /// "invite" | "license" | ""
    pub access_via: String,
    /// This computer is one of the account's devices (not over the limit).
    pub device_ok: bool,
    pub last_validated: Option<String>,
    /// Why the account stopped working ("revoked" | "signed_out" | "").
    pub notice: String,
}

/// Free in-app updates.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct UpdateConfig {
    /// Check the website for new versions in the background.
    pub auto_check: bool,
    /// A version the user chose to skip (no reminder for it).
    pub skip_version: String,
}

impl Default for UpdateConfig {
    fn default() -> Self {
        Self { auto_check: true, skip_version: String::new() }
    }
}

/// License activation on this computer (the key itself is in the keychain).
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LicenseConfig {
    pub activated: bool,
    pub instance_id: String,
    pub instance_name: String,
    pub key_hint: String,
    pub email: String,
    pub name: String,
    pub product: String,
    pub activation_limit: Option<u32>,
    pub activation_usage: Option<u32>,
    pub activated_at: Option<String>,
    pub last_validated: Option<String>,
    pub trial_started: Option<String>,
    /// Beta: why the last key stopped working (shown on the lock screen).
    pub notice: String,
}

/// The desktop overview window (per machine: screens differ).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct WidgetConfig {
    pub enabled: bool,
    /// "bottom" (on the desktop) | "normal" | "top"
    pub level: String,
    /// "blur" | "none" | "mica" (Windows 11)
    pub effect: String,
    /// Opacity of the panels, 0.2 – 1.0.
    pub opacity: f64,
    /// macOS: show on every Space.
    pub all_spaces: bool,
    /// Logical position and size of the window.
    pub x: Option<f64>,
    pub y: Option<f64>,
    pub width: Option<f64>,
    pub height: Option<f64>,
    /// Panel layout, owned by the frontend.
    pub layout: serde_json::Value,
}

impl Default for WidgetConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            level: "bottom".into(),
            effect: "blur".into(),
            opacity: 0.72,
            all_spaces: true,
            x: None,
            y: None,
            width: None,
            height: None,
            layout: serde_json::Value::Null,
        }
    }
}

/// Sync of the data folder with a GitHub repository (per machine).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct GithubConfig {
    /// OAuth App client ID used for the device-flow sign-in.
    pub client_id: String,
    /// A token is stored in the OS keychain.
    pub connected: bool,
    pub login: String,
    pub avatar: String,
    /// "owner/name"
    pub repo: String,
    pub branch: String,
    pub auto_sync: bool,
    pub interval_min: u32,
    /// Also sync PDFs and submission attachments.
    pub sync_pdfs: bool,
    /// Shown in commit messages and conflict copies.
    pub device_name: String,
}

impl Default for GithubConfig {
    fn default() -> Self {
        Self {
            client_id: String::new(),
            connected: false,
            login: String::new(),
            avatar: String::new(),
            repo: String::new(),
            branch: String::new(),
            auto_sync: true,
            interval_min: 10,
            sync_pdfs: true,
            device_name: String::new(),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiConfig {
    /// OpenAI-compatible endpoint, e.g. https://api.openai.com/v1
    pub base_url: String,
    pub model: String,
    /// The key itself lives in the OS keychain.
    pub has_key: bool,
    /// Let the assistant read calendar events and unread mail.
    pub allow_google: bool,
    /// Generate the AI summary on the Today page once a day.
    pub auto_brief: bool,
}

impl Default for AiConfig {
    fn default() -> Self {
        Self {
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-5-mini".into(),
            has_key: false,
            allow_google: true,
            auto_brief: false,
        }
    }
}

impl Config {
    pub fn lang(&self) -> String {
        self.ui.get("lang").and_then(|v| v.as_str()).unwrap_or("zh").to_string()
    }

    pub fn load(path: &Path) -> Self {
        std::fs::read_to_string(path)
            .ok()
            .and_then(|s| serde_json::from_str(&s).ok())
            .unwrap_or_default()
    }

    pub fn save(&self, path: &Path) -> anyhow::Result<()> {
        let json = serde_json::to_string_pretty(self)?;
        crate::fsutil::write_atomic(path, json.as_bytes())
    }
}
