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
