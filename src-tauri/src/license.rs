//! Licensing for direct sales: one license key (emailed by Lemon Squeezy
//! after purchase) activates up to three computers. New installs get a
//! 15-day trial of everything; afterwards the core app keeps working and the
//! Pro features (AI assistant, GitHub sync, desktop overview, remote MCP)
//! need a license.
//!
//! Builds without a configured store (KERO_LS_STORE_ID unset at compile
//! time) don't check licenses at all.

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::config::{Config, LicenseConfig};
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use chrono::{DateTime, Duration, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tauri::{AppHandle, Manager, State};

const API: &str = "https://api.lemonsqueezy.com/v1/licenses";
const KEYRING_SERVICE: &str = "app.kero.desktop.license";
pub const TRIAL_DAYS: i64 = 15;
/// How often an activated license is re-checked online.
const REVALIDATE_DAYS: i64 = 7;
/// How long Kero keeps working offline after the last successful check.
const OFFLINE_GRACE_DAYS: i64 = 45;

fn env_or_none(v: Option<&'static str>) -> Option<&'static str> {
    v.map(str::trim).filter(|s| !s.is_empty())
}

pub fn store_id() -> Option<&'static str> {
    env_or_none(option_env!("KERO_LS_STORE_ID"))
}

/// Comma-separated product ids that may unlock Kero (optional).
fn product_ids() -> Vec<String> {
    env_or_none(option_env!("KERO_LS_PRODUCT_IDS"))
        .map(|s| s.split(',').map(|x| x.trim().to_string()).filter(|x| !x.is_empty()).collect())
        .unwrap_or_default()
}

pub fn buy_url() -> &'static str {
    env_or_none(option_env!("KERO_BUY_URL")).unwrap_or("https://mingshanhe.github.io/Kero-app/#pricing")
}

pub fn licensing_enabled() -> bool {
    store_id().is_some()
}

// ---------------------------------------------------------------- secrets

#[derive(Serialize, Deserialize)]
struct Secret {
    key: String,
    instance_id: String,
}

fn entry(user: &str) -> Result<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, user).map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

fn load_secret() -> Option<Secret> {
    let s = entry("license").ok()?.get_password().ok()?;
    serde_json::from_str(&s).ok()
}

fn save_secret(s: &Secret) -> Result<()> {
    entry("license")?
        .set_password(&serde_json::to_string(s)?)
        .map_err(|e| anyhow!("无法保存到系统钥匙串：{e}"))
}

fn clear_secret() {
    if let Ok(e) = entry("license") {
        let _ = e.delete_credential();
    }
}

/// The trial start is also kept in the keychain, so deleting the config
/// file doesn't restart the trial.
fn trial_start_from_keychain() -> Option<DateTime<Utc>> {
    let s = entry("trial").ok()?.get_password().ok()?;
    DateTime::parse_from_rfc3339(&s).ok().map(|d| d.with_timezone(&Utc))
}

// ---------------------------------------------------------------- status

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct LicenseStatus {
    /// "unchecked" (no store configured) | "active" | "trial" | "expired" | "offline"
    pub state: String,
    /// Pro features available right now.
    pub pro: bool,
    pub trial_days_left: i64,
    pub email: String,
    pub name: String,
    pub product: String,
    pub key_hint: String,
    pub activation_limit: Option<u32>,
    pub activation_usage: Option<u32>,
    pub device_name: String,
    pub last_validated: Option<String>,
    pub buy_url: String,
}

fn parse_time(s: &Option<String>) -> Option<DateTime<Utc>> {
    s.as_deref()
        .and_then(|v| DateTime::parse_from_rfc3339(v).ok())
        .map(|d| d.with_timezone(&Utc))
}

/// Pure status computation (no network), used for every AppInfo.
pub fn compute(lic: &LicenseConfig, enabled: bool, now: DateTime<Utc>) -> LicenseStatus {
    let mut st = LicenseStatus {
        state: "unchecked".into(),
        pro: true,
        trial_days_left: 0,
        email: lic.email.clone(),
        name: lic.name.clone(),
        product: lic.product.clone(),
        key_hint: lic.key_hint.clone(),
        activation_limit: lic.activation_limit,
        activation_usage: lic.activation_usage,
        device_name: lic.instance_name.clone(),
        last_validated: lic.last_validated.clone(),
        buy_url: buy_url().to_string(),
    };
    if !enabled {
        return st;
    }
    if lic.activated {
        let last = parse_time(&lic.last_validated).unwrap_or(now);
        if now - last <= Duration::days(OFFLINE_GRACE_DAYS) {
            st.state = "active".into();
            st.pro = true;
        } else {
            st.state = "offline".into();
            st.pro = false;
        }
        return st;
    }
    let started = parse_time(&lic.trial_started).unwrap_or(now);
    let used = (now - started).num_days().max(0);
    st.trial_days_left = (TRIAL_DAYS - used).max(0);
    if st.trial_days_left > 0 {
        st.state = "trial".into();
        st.pro = true;
    } else {
        st.state = "expired".into();
        st.pro = false;
    }
    st
}

pub fn status_of(c: &Config) -> LicenseStatus {
    compute(&c.license, licensing_enabled(), Utc::now())
}

/// Error for Pro-only features when there's no license.
pub fn require_pro(state: &AppState) -> Result<()> {
    let cfg = state.config_snapshot();
    let st = status_of(&cfg);
    if st.pro {
        return Ok(());
    }
    let msg = match (cfg.lang().as_str(), st.state.as_str()) {
        ("en", "offline") => "Kero couldn't verify your license for a while. Connect to the internet and open Settings → License.",
        ("en", _) => "Your 15-day trial has ended. This is a Kero Pro feature — enter your license key in Settings → License.",
        ("ja", "offline") => "しばらくライセンスを確認できていません。インターネットに接続して「設定 → ライセンス」を開いてください。",
        ("ja", _) => "15 日間の試用期間が終了しました。この機能は Kero Pro です。「設定 → ライセンス」でライセンスキーを入力してください。",
        (_, "offline") => "已经很久没有验证许可证了，请连接网络后打开「设置 → 许可证」。",
        _ => "15 天试用已结束，这是 Kero Pro 功能。请在「设置 → 许可证」中输入许可证。",
    };
    bail!("{msg}")
}

/// Record the first launch (trial start) once.
pub fn init(app: &AppHandle) {
    if !licensing_enabled() {
        return;
    }
    let st = app.state::<AppState>();
    let cfg = st.config_snapshot();
    let kc = trial_start_from_keychain();
    let local = parse_time(&cfg.license.trial_started);
    let start = match (kc, local) {
        (Some(a), Some(b)) => a.min(b),
        (Some(a), None) => a,
        (None, Some(b)) => b,
        (None, None) => Utc::now(),
    };
    if kc.is_none() {
        if let Ok(e) = entry("trial") {
            let _ = e.set_password(&start.to_rfc3339());
        }
    }
    if local != Some(start) {
        let _ = st.update_config(|c| c.license.trial_started = Some(start.to_rfc3339()));
    }
    // Re-check an activated license in the background when it's due.
    if cfg.license.activated {
        let due = parse_time(&cfg.license.last_validated)
            .map(|t| Utc::now() - t > Duration::days(REVALIDATE_DAYS))
            .unwrap_or(true);
        if due {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = validate(&app).await;
            });
        }
    }
}

// ---------------------------------------------------------------- Lemon Squeezy

fn http() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .expect("http client")
}

async fn post(path: &str, form: &[(&str, &str)]) -> Result<Value> {
    let resp = http()
        .post(format!("{API}/{path}"))
        .header("Accept", "application/json")
        .form(form)
        .send()
        .await
        .context("无法连接授权服务器，请检查网络")?;
    let status = resp.status();
    let v: Value = resp.json().await.unwrap_or(Value::Null);
    if v.is_null() {
        bail!("授权服务器返回错误（HTTP {status}）");
    }
    Ok(v)
}

/// Make sure a key belongs to Kero and not to some other product.
fn check_product(v: &Value) -> Result<()> {
    let meta = &v["meta"];
    if let Some(store) = store_id() {
        let got = meta["store_id"].as_i64().map(|x| x.to_string()).unwrap_or_default();
        if got != store {
            bail!("这个许可证不是 Kero 的许可证");
        }
    }
    let products = product_ids();
    if !products.is_empty() {
        let got = meta["product_id"].as_i64().map(|x| x.to_string()).unwrap_or_default();
        if !products.contains(&got) {
            bail!("这个许可证不适用于 Kero");
        }
    }
    Ok(())
}

fn hint(key: &str) -> String {
    let k: Vec<char> = key.chars().collect();
    if k.len() <= 8 {
        return "••••".into();
    }
    format!("{}…{}", k[..4].iter().collect::<String>(), k[k.len() - 4..].iter().collect::<String>())
}

fn device_label() -> String {
    format!("Kero · {}", crate::github::default_device_name())
}

fn apply_key_info(l: &mut LicenseConfig, v: &Value) {
    let lk = &v["license_key"];
    let meta = &v["meta"];
    l.activation_limit = lk["activation_limit"].as_u64().map(|x| x as u32);
    l.activation_usage = lk["activation_usage"].as_u64().map(|x| x as u32);
    if let Some(e) = meta["customer_email"].as_str() {
        l.email = e.to_string();
    }
    if let Some(n) = meta["customer_name"].as_str() {
        l.name = n.to_string();
    }
    let product = [meta["product_name"].as_str(), meta["variant_name"].as_str()]
        .into_iter()
        .flatten()
        .filter(|s| !s.is_empty() && *s != "Default")
        .collect::<Vec<_>>()
        .join(" · ");
    if !product.is_empty() {
        l.product = product;
    }
}

async fn activate(app: &AppHandle, key: &str) -> Result<()> {
    let key = key.trim();
    if key.len() < 8 {
        bail!("请粘贴完整的许可证");
    }
    if !licensing_enabled() {
        bail!("这个版本没有启用授权，所有功能都已解锁");
    }
    let name = device_label();
    let v = post("activate", &[("license_key", key), ("instance_name", &name)]).await?;
    if !v["activated"].as_bool().unwrap_or(false) {
        let err = v["error"].as_str().unwrap_or("激活失败");
        if err.to_lowercase().contains("activation limit") {
            bail!("这个许可证已经在 {} 台电脑上激活。请先在旧电脑的「设置 → 许可证」中停用，或在购买邮件的订单页面管理设备。", v["license_key"]["activation_limit"].as_u64().unwrap_or(3));
        }
        bail!("激活失败：{err}");
    }
    if let Err(e) = check_product(&v) {
        // Give the seat back.
        if let Some(id) = v["instance"]["id"].as_str() {
            let _ = post("deactivate", &[("license_key", key), ("instance_id", id)]).await;
        }
        return Err(e);
    }
    let instance_id = v["instance"]["id"].as_str().unwrap_or_default().to_string();
    save_secret(&Secret {
        key: key.to_string(),
        instance_id: instance_id.clone(),
    })?;
    let now = Utc::now().to_rfc3339();
    app.state::<AppState>().update_config(|c| {
        let l = &mut c.license;
        l.activated = true;
        l.instance_id = instance_id.clone();
        l.instance_name = name.clone();
        l.key_hint = hint(key);
        l.activated_at = Some(now.clone());
        l.last_validated = Some(now.clone());
        apply_key_info(l, &v);
    })?;
    Ok(())
}

fn forget(app: &AppHandle) -> Result<()> {
    clear_secret();
    app.state::<AppState>().update_config(|c| {
        let trial = c.license.trial_started.clone();
        c.license = LicenseConfig {
            trial_started: trial,
            ..Default::default()
        };
    })?;
    Ok(())
}

/// Online re-check. A revoked / expired key or a removed device clears the
/// activation; network errors leave it alone (offline grace period).
async fn validate(app: &AppHandle) -> Result<()> {
    let Some(sec) = load_secret() else {
        forget(app)?;
        bail!("本机没有保存许可证，请重新激活");
    };
    let v = post("validate", &[("license_key", &sec.key), ("instance_id", &sec.instance_id)]).await?;
    let valid = v["valid"].as_bool().unwrap_or(false);
    let status = v["license_key"]["status"].as_str().unwrap_or("");
    if !valid || matches!(status, "disabled" | "expired") || check_product(&v).is_err() {
        let err = v["error"].as_str().unwrap_or(status).to_string();
        forget(app)?;
        bail!("许可证已失效（{err}），请重新激活");
    }
    let now = Utc::now().to_rfc3339();
    app.state::<AppState>().update_config(|c| {
        c.license.last_validated = Some(now.clone());
        apply_key_info(&mut c.license, &v);
    })?;
    Ok(())
}

async fn deactivate(app: &AppHandle) -> Result<()> {
    if let Some(sec) = load_secret() {
        let v = post("deactivate", &[("license_key", &sec.key), ("instance_id", &sec.instance_id)]).await?;
        let ok = v["deactivated"].as_bool().unwrap_or(false);
        let err = v["error"].as_str().unwrap_or("").to_lowercase();
        if !ok && !err.contains("not found") && !err.contains("instance") {
            bail!("停用失败：{}", v["error"].as_str().unwrap_or("未知错误"));
        }
    }
    forget(app)
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub async fn license_activate(app: AppHandle, key: String) -> CmdResult<AppInfo> {
    activate(&app, &key).await.map_err(to_err)?;
    Ok(AppInfo::from_config(&app.state::<AppState>().config_snapshot()))
}

#[tauri::command]
pub async fn license_refresh(app: AppHandle) -> CmdResult<AppInfo> {
    validate(&app).await.map_err(to_err)?;
    Ok(AppInfo::from_config(&app.state::<AppState>().config_snapshot()))
}

#[tauri::command]
pub async fn license_deactivate(app: AppHandle) -> CmdResult<AppInfo> {
    deactivate(&app).await.map_err(to_err)?;
    Ok(AppInfo::from_config(&app.state::<AppState>().config_snapshot()))
}

#[tauri::command]
pub fn license_status(state: State<'_, AppState>) -> LicenseStatus {
    status_of(&state.config_snapshot())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn t(s: &str) -> DateTime<Utc> {
        DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc)
    }

    #[test]
    fn unconfigured_builds_unlock_everything() {
        let st = compute(&LicenseConfig::default(), false, Utc::now());
        assert_eq!(st.state, "unchecked");
        assert!(st.pro);
    }

    #[test]
    fn trial_counts_down_then_expires() {
        let lic = LicenseConfig {
            trial_started: Some("2026-10-01T00:00:00Z".into()),
            ..Default::default()
        };
        let st = compute(&lic, true, t("2026-10-05T12:00:00Z"));
        assert_eq!(st.state, "trial");
        assert_eq!(st.trial_days_left, 11);
        assert!(st.pro);
        let st = compute(&lic, true, t("2026-10-16T00:00:00Z"));
        assert_eq!(st.state, "expired");
        assert!(!st.pro);
    }

    #[test]
    fn activated_license_has_offline_grace() {
        let lic = LicenseConfig {
            activated: true,
            last_validated: Some("2026-10-01T00:00:00Z".into()),
            trial_started: Some("2026-01-01T00:00:00Z".into()),
            ..Default::default()
        };
        assert!(compute(&lic, true, t("2026-11-01T00:00:00Z")).pro);
        let st = compute(&lic, true, t("2026-12-31T00:00:00Z"));
        assert_eq!(st.state, "offline");
        assert!(!st.pro);
    }

    #[test]
    fn key_hint_masks_middle() {
        assert_eq!(hint("38b1460a-5104-4067-a91d-77b872934d51"), "38b1…4d51");
        assert_eq!(hint("short"), "••••");
    }

    #[test]
    fn product_check_uses_meta() {
        // With no store configured at compile time, any key passes.
        if store_id().is_none() {
            assert!(check_product(&serde_json::json!({"meta": {"store_id": 1}})).is_ok());
        }
    }
}
