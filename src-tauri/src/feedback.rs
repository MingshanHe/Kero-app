//! Feature requests and bug reports from inside the app.
//!
//! Two channels, both optional and both opt-in per message:
//! - Direct: POST the report as JSON to a form service (Formspree,
//!   Web3Forms, …) configured at build time with `KERO_FEEDBACK_URL`
//!   (and `KERO_FEEDBACK_KEY` when the service wants an access key).
//! - GitHub: open a prefilled issue in the public feedback repository
//!   (`KERO_FEEDBACK_REPO`, default `MingshanHe/kero-feedback`).
//!
//! Nothing is sent automatically; the user sees the exact diagnostics text
//! before sending and can leave it out.

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use anyhow::{bail, Context};
use serde::{Deserialize, Serialize};
use std::time::Duration;
use tauri::{AppHandle, Manager};

const DEFAULT_REPO: &str = "MingshanHe/kero-feedback";

fn env_opt(v: Option<&'static str>) -> Option<&'static str> {
    v.map(str::trim).filter(|s| !s.is_empty())
}

fn endpoint() -> Option<&'static str> {
    env_opt(option_env!("KERO_FEEDBACK_URL"))
}

fn repo() -> &'static str {
    env_opt(option_env!("KERO_FEEDBACK_REPO")).unwrap_or(DEFAULT_REPO)
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct FeedbackInfo {
    /// Reports can be sent straight from the app.
    pub direct: bool,
    /// Public issue tracker (feature requests / bugs).
    pub issues_url: String,
}

pub fn info() -> FeedbackInfo {
    FeedbackInfo {
        direct: endpoint().is_some(),
        issues_url: format!("https://github.com/{}/issues", repo()),
    }
}

/// Plain-text environment details (no file names, no account data).
fn diagnostics_text(app: &AppHandle) -> String {
    let cfg = app.state::<AppState>().config_snapshot();
    let lic = crate::license::status_of(&cfg);
    [
        format!("Kero {}{}", crate::update::current_version(), if crate::license::beta_mode() { " (beta)" } else { "" }),
        format!("OS: {} {}", std::env::consts::OS, std::env::consts::ARCH),
        format!("Language: {}", cfg.lang()),
        format!("License: {}", lic.state),
        format!("Data folder set: {}", cfg.data_dir.is_some()),
        format!("Google accounts: {}", cfg.accounts.len()),
        format!("GitHub sync: {}", cfg.github.connected && !cfg.github.repo.is_empty()),
        format!("Desktop overview: {}", cfg.widget.enabled),
    ]
    .join("\n")
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FeedbackInput {
    /// "feature" | "bug" | "other"
    pub kind: String,
    pub title: String,
    pub body: String,
    #[serde(default)]
    pub email: String,
    #[serde(default)]
    pub include_diagnostics: bool,
}

fn kind_label(kind: &str) -> &'static str {
    match kind {
        "bug" => "bug",
        "feature" => "enhancement",
        _ => "question",
    }
}

fn compose(app: &AppHandle, input: &FeedbackInput) -> String {
    let mut text = input.body.trim().to_string();
    if input.include_diagnostics {
        text.push_str("\n\n---\n");
        text.push_str(&diagnostics_text(app));
    }
    text
}

#[tauri::command(async)]
pub fn feedback_diagnostics(app: AppHandle) -> String {
    diagnostics_text(&app)
}

#[tauri::command]
pub async fn feedback_send(app: AppHandle, input: FeedbackInput) -> CmdResult<()> {
    let run = async {
        let Some(url) = endpoint() else {
            bail!("这个版本没有配置直接发送，请改用 GitHub 提交");
        };
        if input.title.trim().is_empty() && input.body.trim().is_empty() {
            bail!("请填写标题或内容");
        }
        let message = compose(&app, &input);
        let mut payload = serde_json::json!({
            "subject": format!("[Kero {}] {}", kind_label(&input.kind), input.title.trim()),
            "kind": input.kind,
            "title": input.title.trim(),
            "message": message,
            "version": crate::update::current_version(),
            "os": format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
        });
        let email = input.email.trim();
        if !email.is_empty() {
            payload["email"] = email.into();
        }
        if let Some(key) = env_opt(option_env!("KERO_FEEDBACK_KEY")) {
            payload["access_key"] = key.into();
        }
        let resp = reqwest::Client::builder()
            .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(20))
            .build()?
            .post(url)
            .header("Accept", "application/json")
            .json(&payload)
            .send()
            .await
            .context("无法连接反馈服务")?;
        if !resp.status().is_success() {
            bail!("反馈服务返回 HTTP {}", resp.status());
        }
        Ok::<(), anyhow::Error>(())
    };
    run.await.map_err(to_err)
}

/// A prefilled "new issue" link for the public feedback repository.
#[tauri::command(async)]
pub fn feedback_issue_url(app: AppHandle, input: FeedbackInput) -> String {
    let mut body = compose(&app, &input);
    // Keep the URL well under browser / GitHub limits.
    if body.chars().count() > 5000 {
        body = body.chars().take(5000).collect::<String>() + "\n…";
    }
    format!(
        "https://github.com/{}/issues/new?labels={}&title={}&body={}",
        repo(),
        kind_label(&input.kind),
        urlencoding::encode(input.title.trim()),
        urlencoding::encode(&body),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn labels() {
        assert_eq!(kind_label("bug"), "bug");
        assert_eq!(kind_label("feature"), "enhancement");
        assert_eq!(kind_label("x"), "question");
        assert!(info().issues_url.starts_with("https://github.com/"));
    }
}
