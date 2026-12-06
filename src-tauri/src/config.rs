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
    /// The paper radar's models (and, optionally, its own AI service).
    pub radar: RadarAiConfig,
    pub github: GithubConfig,
    /// Which service syncs the data folder, and the OneDrive / Dropbox connection.
    pub cloud: CloudConfig,
    pub widget: WidgetConfig,
    pub pet: PetConfig,
    pub license: LicenseConfig,
    pub update: UpdateConfig,
    pub mail: MailConfig,
    /// Folders on this computer with plugins being developed (loaded as they are, reloaded on change).
    pub dev_plugins: Vec<String>,
}

/// New-mail check in the background (per machine).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MailConfig {
    /// Desktop notifications for new mail.
    pub notify: bool,
    /// Minutes between checks.
    pub interval_min: u32,
}

impl Default for MailConfig {
    fn default() -> Self {
        Self { notify: true, interval_min: 3 }
    }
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
    /// App Store build: this Apple ID has the Kero Pro subscription (as StoreKit last said).
    pub apple: bool,
    /// End of the subscription period paid for (RFC 3339), as StoreKit last said.
    pub apple_expires: Option<String>,
    /// The purchase's original transaction id.
    pub apple_transaction: String,
    /// When StoreKit last answered.
    pub apple_checked: Option<String>,
    /// Random id sent with the purchase (appAccountToken), made once per install.
    pub apple_account: String,
}

/// The desktop pet's window (per machine: screens differ; the pet itself is in the data folder).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct PetConfig {
    pub enabled: bool,
    /// Above other windows.
    pub top: bool,
    /// Scale of the pet, 0.6 – 1.6.
    pub size: f64,
    /// White sticker border.
    pub sticker: bool,
    /// Walks along the bottom of the screen now and then.
    pub walk: bool,
    /// Bubbles for upcoming events, deadlines, focus.
    pub reminders: bool,
    /// Logical position of the window.
    pub x: Option<f64>,
    pub y: Option<f64>,
}

impl Default for PetConfig {
    fn default() -> Self {
        Self { enabled: false, top: true, size: 1.0, sticker: true, walk: false, reminders: true, x: None, y: None }
    }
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

/// Data-folder sync through OneDrive or Dropbox (the auto-sync interval, PDF and device
/// settings are shared with GitHub sync and live in `GithubConfig`).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct CloudConfig {
    /// "github" (also when empty), "onedrive" or "dropbox".
    pub provider: String,
    /// A refresh token for `account_provider` is in the OS keychain.
    pub connected: bool,
    /// Which service the connected account belongs to.
    pub account_provider: String,
    /// Account shown in settings ("Name <email>").
    pub account: String,
    /// Folder inside Kero's app folder that holds the data folder.
    pub folder: String,
    /// Your own app registrations (empty = the one built into Kero).
    pub dropbox_app_key: String,
    pub onedrive_client_id: String,
}

impl Default for CloudConfig {
    fn default() -> Self {
        Self {
            provider: String::new(),
            connected: false,
            account_provider: String::new(),
            account: String::new(),
            folder: "Kero Data".into(),
            dropbox_app_key: String::new(),
            onedrive_client_id: String::new(),
        }
    }
}

impl CloudConfig {
    /// "onedrive" / "dropbox" when one of them syncs the data folder.
    pub fn cloud_provider(&self) -> Option<&str> {
        match self.provider.as_str() {
            "onedrive" | "dropbox" => Some(self.provider.as_str()),
            _ => None,
        }
    }

    /// Signed in to the service that is chosen for sync.
    pub fn ready(&self) -> bool {
        self.cloud_provider().is_some() && self.connected && self.account_provider == self.provider
    }
}

/// The paper radar's AI (per computer): which models score new papers, write the daily reports and
/// turn texts into vectors, and optionally a second service only for the radar (for example a
/// cheaper one), its key in the keychain. Empty models fall back as `radar::model_for` says.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct RadarAiConfig {
    /// Use the service below instead of the assistant's.
    pub own: bool,
    /// "openai" (OpenAI-compatible: OpenAI, Gemini, DeepSeek, OpenRouter, Ollama…) or "anthropic".
    pub provider: String,
    pub base_url: String,
    pub has_key: bool,
    pub score_model: String,
    pub report_model: String,
    /// "" = no AI vectors: word vectors computed on this computer.
    pub embed_model: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AiConfig {
    /// "openai" (any OpenAI-compatible endpoint) or "anthropic" (Claude's own API);
    /// "" in older settings = decided by the address.
    pub provider: String,
    /// e.g. https://api.openai.com/v1, https://api.anthropic.com
    pub base_url: String,
    pub model: String,
    /// The desktop pet's chat model ("" = `model`).
    pub pet_model: String,
    /// The model that draws pet avatars ("" = `model`).
    pub avatar_model: String,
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
            provider: String::new(),
            base_url: "https://api.openai.com/v1".into(),
            model: "gpt-5-mini".into(),
            pet_model: String::new(),
            avatar_model: String::new(),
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
