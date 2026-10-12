//! Kero account (v0.9): "Sign in with Google" against Kero's license server.
//! Beta access belongs to the account (the developer invites an email, or the
//! user redeems a license key), and one account works on a few devices.
//! The session token lives in the system keychain; the config keeps a copy of
//! the last known status so Kero also starts offline (72 h grace, like keys).

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::config::AccountConfig;
use crate::license::{beta_mode, beta_request, broadcast, device_id};
use crate::state::AppState;
use anyhow::{anyhow, bail, Result};
use chrono::Utc;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Manager};

const KEYRING_SERVICE: &str = "app.kero.desktop.account";

fn env_or_none(v: Option<&'static str>) -> Option<&'static str> {
    v.map(str::trim).filter(|s| !s.is_empty())
}

/// OAuth client (type "Desktop app") used only for signing in to Kero.
fn signin_client() -> Option<(&'static str, &'static str)> {
    Some((env_or_none(option_env!("KERO_SIGNIN_CLIENT_ID"))?, env_or_none(option_env!("KERO_SIGNIN_CLIENT_SECRET")).unwrap_or("")))
}

/// Google sign-in is available in this build.
pub fn configured() -> bool {
    beta_mode() && signin_client().is_some()
}

fn entry() -> Result<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, "session").map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

pub fn session_token() -> Option<String> {
    entry().ok()?.get_password().ok().filter(|t| !t.is_empty())
}

fn save_token(t: &str) -> Result<()> {
    entry()?.set_password(t).map_err(|e| anyhow!("无法保存到系统钥匙串：{e}"))
}

fn clear_token() {
    if let Ok(e) = entry() {
        let _ = e.delete_credential();
    }
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Device {
    pub id: String,
    pub name: String,
    pub os: String,
    pub kind: String,
    pub added: String,
    pub last_seen: String,
    pub current: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Limits {
    pub desktop: u32,
    pub mobile: u32,
}

/// The account as the server reports it (shown in Settings → Account).
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct AccountView {
    pub email: String,
    pub name: String,
    pub picture: String,
    pub access: bool,
    pub access_via: String,
    pub device_ok: bool,
    pub limits: Limits,
    pub devices: Vec<Device>,
}

/// What the UI needs on every AppInfo.
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct AccountInfo {
    pub configured: bool,
    pub signed_in: bool,
    pub email: String,
    pub name: String,
    pub picture: String,
    pub access: bool,
    pub access_via: String,
    pub device_ok: bool,
    pub notice: String,
}

pub fn info(c: &AccountConfig) -> AccountInfo {
    AccountInfo {
        configured: configured(),
        signed_in: c.signed_in,
        email: c.email.clone(),
        name: c.name.clone(),
        picture: c.picture.clone(),
        access: c.access,
        access_via: c.access_via.clone(),
        device_ok: c.device_ok,
        notice: c.notice.clone(),
    }
}

fn device_body() -> Value {
    json!({
        "deviceId": device_id(),
        "deviceName": crate::github::default_device_name(),
        "os": std::env::consts::OS,
        "kind": "desktop",
        "version": crate::update::current_version(),
    })
}

fn explain(code: &str) -> String {
    match code {
        "not_configured" => "服务器还没有启用 Google 登录。".into(),
        "bad_token" | "bad_audience" => "Google 登录验证失败，请重试。如果一直失败，请联系开发者。".into(),
        "expired" => "登录凭证已过期，请重新登录。".into(),
        "no_email" => "这个 Google 账号没有已验证的邮箱。".into(),
        "revoked" => "这个账号的内测资格已被收回。".into(),
        "signed_out" => "登录已失效，请重新登录。".into(),
        "redeemed" => "这个许可证已经被另一个账号兑换了。".into(),
        "revoked_key" => "这个许可证已被收回。".into(),
        "invalid" => "许可证无效，请检查是否完整粘贴。".into(),
        other => format!("服务器返回错误：{other}"),
    }
}

fn apply(app: &AppHandle, v: &AccountView) -> Result<()> {
    let now = Utc::now().to_rfc3339();
    app.state::<AppState>().update_config(|c| {
        let a = &mut c.account;
        a.signed_in = true;
        a.email = v.email.clone();
        a.name = v.name.clone();
        a.picture = v.picture.clone();
        a.access = v.access;
        a.access_via = v.access_via.clone();
        a.device_ok = v.device_ok;
        a.last_validated = Some(now.clone());
        a.notice.clear();
    })?;
    Ok(())
}

fn forget(app: &AppHandle, notice: &str) -> Result<()> {
    clear_token();
    app.state::<AppState>().update_config(|c| {
        c.account = AccountConfig { notice: notice.to_string(), ..Default::default() };
    })?;
    Ok(())
}

fn view_of(v: &Value) -> Result<AccountView> {
    Ok(serde_json::from_value(v["account"].clone())?)
}

/// Handle an answer that says the session is over.
fn check_ok(app: &AppHandle, v: &Value) -> Result<()> {
    if v["ok"].as_bool().unwrap_or(false) {
        return Ok(());
    }
    let code = v["error"].as_str().unwrap_or("unknown").to_string();
    if code == "signed_out" || code == "revoked" {
        forget(app, &code)?;
        broadcast(app);
    }
    bail!("{}", explain(&code))
}

/// Background / on-demand re-check. Network errors keep the last status.
pub async fn validate(app: &AppHandle) -> Result<AccountView> {
    let Some(token) = session_token() else {
        forget(app, "signed_out")?;
        bail!("{}", explain("signed_out"));
    };
    let v = beta_request("auth/session", device_body(), Some(&token)).await?;
    check_ok(app, &v)?;
    let view = view_of(&v)?;
    apply(app, &view)?;
    Ok(view)
}

fn info_now(app: &AppHandle) -> AppInfo {
    AppInfo::from_config(&app.state::<AppState>().config_snapshot())
}

#[tauri::command]
pub async fn account_sign_in(app: AppHandle) -> CmdResult<AppInfo> {
    let run = async {
        let (cid, secret) = signin_client().ok_or_else(|| anyhow!("这个版本没有启用 Google 登录"))?;
        let http = reqwest::Client::builder()
            .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
            .timeout(std::time::Duration::from_secs(30))
            .build()?;
        let id_token = crate::google::oauth::sign_in(&app, &http, cid, secret).await?;
        let mut body = device_body();
        body["idToken"] = json!(id_token);
        let v = beta_request("auth/google", body, None).await?;
        if !v["ok"].as_bool().unwrap_or(false) {
            bail!("{}", explain(v["error"].as_str().unwrap_or("unknown")));
        }
        let token = v["token"].as_str().ok_or_else(|| anyhow!("服务器没有返回登录凭证"))?;
        save_token(token)?;
        apply(&app, &view_of(&v)?)?;
        broadcast(&app);
        Ok::<AppInfo, anyhow::Error>(info_now(&app))
    };
    run.await.map_err(to_err)
}

/// Current account with its devices (Settings → Account).
#[tauri::command]
pub async fn account_status(app: AppHandle) -> CmdResult<AccountView> {
    let before = crate::license::status_of(&app.state::<AppState>().config_snapshot());
    let r = validate(&app).await.map_err(to_err);
    if crate::license::status_of(&app.state::<AppState>().config_snapshot()) != before {
        broadcast(&app);
    }
    r
}

async fn action(app: &AppHandle, path: &str, body: Value) -> Result<AccountView> {
    let token = session_token().ok_or_else(|| anyhow!("{}", explain("signed_out")))?;
    let v = beta_request(path, body, Some(&token)).await?;
    check_ok(app, &v)?;
    let view = view_of(&v)?;
    apply(app, &view)?;
    broadcast(app);
    Ok(view)
}

/// Turn a license key into beta access for the account.
#[tauri::command]
pub async fn account_redeem(app: AppHandle, key: String) -> CmdResult<AccountView> {
    action(&app, "account/redeem", json!({ "key": key.trim().to_uppercase() })).await.map_err(to_err)
}

#[tauri::command]
pub async fn account_remove_device(app: AppHandle, device_id: String) -> CmdResult<AccountView> {
    let view = action(&app, "account/devices/remove", json!({ "deviceId": device_id })).await.map_err(to_err)?;
    // Removing another device may free a slot for this one.
    if !view.device_ok {
        return validate(&app).await.map_err(to_err);
    }
    Ok(view)
}

#[tauri::command]
pub async fn account_sign_out(app: AppHandle) -> CmdResult<AppInfo> {
    if let Some(token) = session_token() {
        let _ = beta_request("auth/logout", json!({}), Some(&token)).await;
    }
    forget(&app, "").map_err(to_err)?;
    broadcast(&app);
    Ok(info_now(&app))
}

/// Delete the account on the server (and sign out here).
#[tauri::command]
pub async fn account_delete(app: AppHandle) -> CmdResult<AppInfo> {
    let token = session_token().ok_or_else(|| explain("signed_out"))?;
    let v = beta_request("account/delete", json!({}), Some(&token)).await.map_err(to_err)?;
    if !v["ok"].as_bool().unwrap_or(false) {
        return Err(explain(v["error"].as_str().unwrap_or("unknown")));
    }
    forget(&app, "").map_err(to_err)?;
    broadcast(&app);
    Ok(info_now(&app))
}
