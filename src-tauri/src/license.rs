//! Licensing for direct sales: one license key (emailed by Lemon Squeezy
//! after purchase) activates up to three computers. New installs get a
//! 3-day trial of everything; afterwards the core app keeps working and the
//! Pro features (AI assistant, GitHub sync, desktop overview)
//! need a license.
//!
//! Builds without a configured store (KERO_LS_STORE_ID unset at compile
//! time) don't check licenses at all.
//!
//! Beta builds (KERO_BETA_URL set at compile time) use Kero's own small
//! license server instead (beta-server/): each beta key is bound to one
//! computer on first activation, the app can't be used without a key, and a
//! key the developer revokes stops working at the next check.
//!
//! App Store builds of the iPhone app (KERO_APPSTORE set at compile time) have no lock and no
//! trial: the core app is free, and Kero Pro is unlocked by the in-app purchase (storekit.rs) or
//! by a license key bought on the website (Lemon Squeezy, as on the computer). They never show
//! a link to buy on the website (App Review guideline 3.1.1).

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
pub const TRIAL_DAYS: i64 = 3;
/// How often an activated license is re-checked online.
const REVALIDATE_DAYS: i64 = 7;
/// How long Kero keeps working offline after the last successful check.
const OFFLINE_GRACE_DAYS: i64 = 45;

fn env_or_none(v: Option<&'static str>) -> Option<&'static str> {
    v.map(str::trim).filter(|s| !s.is_empty())
}

/// App Store build of the iPhone app: in-app purchase, no beta server, no buy link.
pub fn appstore_mode() -> bool {
    env_or_none(option_env!("KERO_APPSTORE")).is_some_and(|v| v != "0" && !v.eq_ignore_ascii_case("false"))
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

const DEFAULT_BETA_URL: &str = "https://kero-beta.hemingshan1999.workers.dev";

/// Base URL of Kero's license server. Private beta: every build uses it
/// unless it was built for the Lemon Squeezy store (KERO_LS_STORE_ID), so
/// there's no build that runs without a license.
pub fn beta_url() -> Option<&'static str> {
    if appstore_mode() {
        return None;
    }
    if let Some(u) = env_or_none(option_env!("KERO_BETA_URL")) {
        return Some(u.trim_end_matches('/'));
    }
    if store_id().is_some() {
        return None;
    }
    Some(DEFAULT_BETA_URL)
}

pub fn beta_mode() -> bool {
    beta_url().is_some()
}

/// All addresses of the license server: the main one, then optional mirrors
/// (KERO_BETA_MIRRORS, comma-separated) — e.g. a custom domain that's
/// reachable where workers.dev is blocked.
pub fn beta_bases() -> Vec<String> {
    let Some(main) = beta_url() else { return Vec::new() };
    let mut out = vec![main.to_string()];
    if let Some(m) = env_or_none(option_env!("KERO_BETA_MIRRORS")) {
        for u in m.split(',').map(|x| x.trim().trim_end_matches('/')).filter(|x| x.starts_with("https://")) {
            if !out.iter().any(|o| o == u) {
                out.push(u.to_string());
            }
        }
    }
    out
}

/// Index into beta_bases() of the address that answered last.
static BETA_BASE: std::sync::atomic::AtomicUsize = std::sync::atomic::AtomicUsize::new(0);

/// A license-server URL rewritten for every known address, the one that
/// answered last first (used for downloading updates).
pub fn beta_url_candidates(url: &str) -> Vec<String> {
    let bases = beta_bases();
    let Some(base) = bases.iter().find(|b| url.starts_with(b.as_str())) else {
        return vec![url.to_string()];
    };
    let rest = &url[base.len()..];
    let first = BETA_BASE.load(std::sync::atomic::Ordering::Relaxed).min(bases.len() - 1);
    (0..bases.len()).map(|k| format!("{}{rest}", bases[(first + k) % bases.len()])).collect()
}

pub fn licensing_enabled() -> bool {
    store_id().is_some() || beta_mode() || appstore_mode()
}

/// Beta: re-check every few hours; locked after this long without a check.
const BETA_CHECK_EVERY: std::time::Duration = std::time::Duration::from_secs(6 * 3600);
const BETA_OFFLINE_GRACE_HOURS: i64 = 72;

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
    /// Beta build: Kero's own license server, one computer per key.
    pub beta: bool,
    /// The whole app is unavailable until a valid key is entered (beta).
    pub locked: bool,
    /// Why the last key stopped working ("revoked" | "other_device" | "invalid" | "").
    pub notice: String,
    /// App Store build: Kero Pro is sold as an in-app purchase here, never through a link.
    pub store: bool,
    /// Kero Pro comes from the App Store subscription on this Apple ID.
    pub apple: bool,
    /// End of the subscription period paid for (it renews then unless cancelled).
    pub apple_expires: Option<String>,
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
        beta: false,
        locked: false,
        notice: lic.notice.clone(),
        store: false,
        apple: false,
        apple_expires: None,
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

/// Beta builds: no trial — a bound, recently checked key or nothing.
pub fn compute_beta(lic: &LicenseConfig, now: DateTime<Utc>) -> LicenseStatus {
    let mut st = compute(lic, false, now);
    st.beta = true;
    st.buy_url = String::new();
    if lic.activated {
        let last = parse_time(&lic.last_validated).unwrap_or(now);
        if now - last <= Duration::hours(BETA_OFFLINE_GRACE_HOURS) {
            st.state = "active".into();
            st.pro = true;
            return st;
        }
        st.state = "offline".into();
    } else {
        st.state = "beta".into();
    }
    st.pro = false;
    st.locked = true;
    st
}

/// How long past the end of a paid period Kero Pro stays on while StoreKit has not said otherwise
/// (a renewal not seen yet: offline, or Apple still retrying the payment).
const APPLE_GRACE_DAYS: i64 = 3;

/// App Store builds: free core app; Pro from the subscription or a website license key.
pub fn compute_store(lic: &LicenseConfig, now: DateTime<Utc>) -> LicenseStatus {
    let mut st = compute(lic, true, now);
    st.store = true;
    st.buy_url = String::new();
    st.trial_days_left = 0;
    let paid = !matches!(parse_time(&lic.apple_expires), Some(end) if now - end > Duration::days(APPLE_GRACE_DAYS));
    if lic.apple && paid {
        st.apple_expires = lic.apple_expires.clone();
        st.state = "active".into();
        st.pro = true;
        st.apple = true;
        if !lic.activated {
            st.product = "Kero Pro".into();
        }
        return st;
    }
    if !lic.activated {
        st.state = "free".into();
        st.pro = false;
    }
    st
}

pub fn status_of(c: &Config) -> LicenseStatus {
    if appstore_mode() {
        compute_store(&c.license, Utc::now())
    } else if beta_mode() {
        compute_beta(&c.license, Utc::now())
    } else {
        compute(&c.license, licensing_enabled(), Utc::now())
    }
}

/// Error for Pro-only features when there's no license.
pub fn require_pro(state: &AppState) -> Result<()> {
    let cfg = state.config_snapshot();
    let st = status_of(&cfg);
    if st.pro {
        return Ok(());
    }
    if st.store {
        bail!("{}", match cfg.lang().as_str() {
            "en" => "This is a Kero Pro feature. Unlock Kero Pro in Me → Kero Pro.",
            "ja" => "この機能は Kero Pro です。「自分 → Kero Pro」でロックを解除してください。",
            "ko" => "이 기능은 Kero Pro 기능입니다. 「나 → Kero Pro」에서 잠금을 해제하세요.",
            _ => "这是 Kero Pro 功能。请在「我 → Kero Pro」中解锁。",
        });
    }
    if st.beta {
        bail!("{}", match cfg.lang().as_str() {
            "en" => "This beta build needs a valid beta license.",
            "ja" => "このベータ版には有効なベータライセンスが必要です。",
            "ko" => "이 베타 버전을 사용하려면 유효한 베타 라이선스가 필요합니다.",
            _ => "内测版需要有效的内测许可证。",
        });
    }
    let msg = match (cfg.lang().as_str(), st.state.as_str()) {
        ("en", "offline") => "Kero couldn't verify your license for a while. Connect to the internet and open Settings → License.",
        ("en", _) => "Your 3-day trial has ended. This is a Kero Pro feature — enter your license key in Settings → License.",
        ("ja", "offline") => "しばらくライセンスを確認できていません。インターネットに接続して「設定 → ライセンス」を開いてください。",
        ("ja", _) => "3 日間の試用期間が終了しました。この機能は Kero Pro です。「設定 → ライセンス」でライセンスキーを入力してください。",
        ("ko", "offline") => "한동안 라이선스를 확인하지 못했습니다. 인터넷에 연결한 뒤 「설정 → 라이선스」를 여세요.",
        ("ko", _) => "3일 체험 기간이 끝났습니다. 이 기능은 Kero Pro 기능입니다. 「설정 → 라이선스」에서 라이선스 키를 입력하세요.",
        (_, "offline") => "已经很久没有验证许可证了，请连接网络后打开「设置 → 许可证」。",
        _ => "3 天试用已结束，这是 Kero Pro 功能。请在「设置 → 许可证」中输入许可证。",
    };
    bail!("{msg}")
}

/// Record the first launch (trial start) once.
pub fn init(app: &AppHandle) {
    crate::storekit::init(app);
    if appstore_mode() {
        // Whether this Apple ID owns Kero Pro (a refund takes it away); the answer updates the
        // license by itself (apple_apply).
        tauri::async_runtime::spawn(async {
            if let Err(e) = crate::storekit::request("entitlements", Value::Null).await {
                crate::klog!("StoreKit entitlements: {e:#}");
            }
        });
    }
    if beta_mode() {
        beta_start(app.clone());
        return;
    }
    if !licensing_enabled() {
        return;
    }
    let st = app.state::<AppState>();
    let cfg = st.config_snapshot();
    if !appstore_mode() {
        record_trial_start(&st);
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

fn record_trial_start(st: &AppState) {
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
    if beta_mode() {
        return beta_activate(app, key).await;
    }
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

/// Drop the license key on this device (the App Store purchase stays: it belongs to the Apple ID).
fn forget(app: &AppHandle) -> Result<()> {
    clear_secret();
    app.state::<AppState>().update_config(|c| {
        let old = std::mem::take(&mut c.license);
        c.license = LicenseConfig {
            trial_started: old.trial_started,
            apple: old.apple,
            apple_expires: old.apple_expires,
            apple_transaction: old.apple_transaction,
            apple_checked: old.apple_checked,
            apple_account: old.apple_account,
            ..Default::default()
        };
    })?;
    Ok(())
}

/// Online re-check. A revoked / expired key or a removed device clears the
/// activation; network errors leave it alone (offline grace period).
async fn validate(app: &AppHandle) -> Result<()> {
    if beta_mode() {
        return beta_validate(app).await;
    }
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
    if beta_mode() {
        // The computer stays bound on the server; only the developer can
        // move a beta key to another computer.
        return forget(app);
    }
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

// ---------------------------------------------------------------- beta server

/// Stable, anonymous id of this computer (hash of the OS machine id).
pub fn device_id() -> String {
    use sha2::{Digest, Sha256};
    // iOS has no machine id an app may read: a random id kept in the keychain instead.
    #[cfg(not(any(target_os = "ios", target_os = "android")))]
    let raw = machine_uid::get().map(|s| s.trim().to_string()).unwrap_or_default();
    #[cfg(any(target_os = "ios", target_os = "android"))]
    let raw = String::new();
    let raw = if raw.is_empty() {
        // No machine id available: keep a random one in the keychain.
        let e = entry("device").ok();
        match e.as_ref().and_then(|e| e.get_password().ok()) {
            Some(v) => v,
            None => {
                let bytes: [u8; 16] = rand::random();
                let v: String = bytes.iter().map(|b| format!("{b:02x}")).collect();
                if let Some(e) = e {
                    let _ = e.set_password(&v);
                }
                v
            }
        }
    } else {
        raw
    };
    let digest = Sha256::digest(format!("kero-beta-device:{raw}").as_bytes());
    digest.iter().take(16).map(|b| format!("{b:02x}")).collect()
}

/// Headers for downloading beta updates from the license server.
pub fn beta_download_auth() -> Option<(String, String)> {
    if !beta_mode() {
        return None;
    }
    load_secret().map(|s| (s.key, device_id()))
}

fn beta_http() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(std::time::Duration::from_secs(10))
        .timeout(std::time::Duration::from_secs(20))
        .build()
        .expect("http client")
}

/// Explain a failed connection in plain words (most often: workers.dev is
/// blocked on this network, or a VPN is needed).
fn connect_error(e: &reqwest::Error) -> String {
    let what = if e.is_timeout() {
        "连接超时"
    } else if e.is_connect() {
        "连接失败"
    } else {
        "网络错误"
    };
    format!(
        "无法连接内测许可证服务器（{what}）。如果你在中国大陆，或者所在的公司 / 学校网络屏蔽了 workers.dev，请打开 VPN（系统代理或全局模式）后重试；也可以换一个网络（例如手机热点）。技术信息：{e}"
    )
}

/// POST to the license server, trying each address (main + mirrors) and
/// retrying once when the network is flaky.
async fn beta_post(path: &str, body: Value) -> Result<Value> {
    use std::sync::atomic::Ordering;
    let bases = beta_bases();
    if bases.is_empty() {
        bail!("not a beta build");
    }
    let start = BETA_BASE.load(Ordering::Relaxed).min(bases.len() - 1);
    let client = beta_http();
    let mut last_err: Option<String> = None;
    for round in 0..2 {
        for k in 0..bases.len() {
            let i = (start + k) % bases.len();
            let base = &bases[i];
            match client.post(format!("{base}/api/{path}")).json(&body).send().await {
                Ok(resp) => {
                    let status = resp.status();
                    let v: Value = resp.json().await.unwrap_or(Value::Null);
                    if v.is_null() {
                        // Reached a server, but not a sensible answer: try the next address.
                        last_err = Some(format!("许可证服务器返回错误（HTTP {status}）"));
                        continue;
                    }
                    BETA_BASE.store(i, Ordering::Relaxed);
                    return Ok(v);
                }
                Err(e) => {
                    crate::klog!("license server {base} unreachable (round {round}): {e}");
                    last_err = Some(connect_error(&e));
                }
            }
        }
        if round == 0 {
            tauri::async_runtime::spawn_blocking(|| std::thread::sleep(std::time::Duration::from_secs(2))).await.ok();
        }
    }
    bail!("{}", last_err.unwrap_or_else(|| "无法连接内测许可证服务器".into()))
}

fn beta_body(key: &str) -> Value {
    serde_json::json!({
        "key": key,
        "deviceId": device_id(),
        "deviceName": crate::github::default_device_name(),
        "version": crate::update::current_version(),
        "os": std::env::consts::OS,
    })
}

fn beta_error(code: &str) -> &'static str {
    match code {
        "revoked" => "这个内测许可证已被收回。",
        "other_device" => "这个内测许可证已经在另一台电脑上使用。每个内测许可证只能用于一台电脑，如需更换请联系开发者。",
        _ => "许可证无效，请检查是否完整粘贴。",
    }
}

fn apply_beta_info(l: &mut LicenseConfig, v: &Value) {
    let lic = &v["license"];
    if let Some(n) = lic["name"].as_str() {
        l.name = n.to_string();
    }
    if let Some(e) = lic["email"].as_str() {
        l.email = e.to_string();
    }
    l.product = "Kero Beta".into();
    l.activation_limit = Some(1);
    l.activation_usage = Some(1);
}

async fn beta_activate(app: &AppHandle, key: &str) -> Result<()> {
    let key = key.trim().to_uppercase();
    if key.len() < 8 {
        bail!("请粘贴完整的许可证");
    }
    let v = beta_post("activate", beta_body(&key)).await?;
    if !v["ok"].as_bool().unwrap_or(false) {
        bail!("{}", beta_error(v["error"].as_str().unwrap_or("")));
    }
    beta_store(app, &key, &v)
}

/// Remember an activation the license server accepted.
fn beta_store(app: &AppHandle, key: &str, v: &Value) -> Result<()> {
    save_secret(&Secret {
        key: key.to_string(),
        instance_id: device_id(),
    })?;
    let now = Utc::now().to_rfc3339();
    let name = device_label();
    app.state::<AppState>().update_config(|c| {
        let l = &mut c.license;
        l.activated = true;
        l.instance_id = device_id();
        l.instance_name = name.clone();
        l.key_hint = hint(key);
        l.activated_at = Some(now.clone());
        l.last_validated = Some(now.clone());
        l.notice.clear();
        apply_beta_info(l, v);
    })?;
    Ok(())
}

/// Activate with a Google account that is signed in, instead of typing the key: the license
/// server gets Google's ID token for the account (proof of the address, access to nothing) and
/// answers with the license issued to that address. Returns "ok", or why not: "no_license" (none
/// for this address), "other_device", "revoked", "google" (the server did not accept the proof,
/// e.g. the account signed in with your own OAuth client), "unavailable" (a server or a build
/// without this).
async fn beta_activate_google(app: &AppHandle, email: &str) -> Result<String> {
    if !beta_mode() {
        return Ok("unavailable".into());
    }
    let id_token = crate::google::id_token(&app.state::<AppState>(), email).await?;
    let mut body = beta_body("");
    body["idToken"] = Value::String(id_token);
    let v = beta_post("activate-google", body).await?;
    if !v["ok"].as_bool().unwrap_or(false) {
        return Ok(match v["error"].as_str().unwrap_or("") {
            code @ ("no_license" | "other_device" | "revoked" | "google") => code.to_string(),
            _ => "unavailable".to_string(),
        });
    }
    let key = v["license"]["key"].as_str().unwrap_or("").trim().to_uppercase();
    if key.len() < 8 {
        return Ok("unavailable".into());
    }
    beta_store(app, &key, &v)?;
    Ok("ok".into())
}

async fn beta_validate(app: &AppHandle) -> Result<()> {
    let Some(sec) = load_secret() else {
        forget(app)?;
        bail!("本机没有保存许可证，请重新激活");
    };
    let v = beta_post("validate", beta_body(&sec.key)).await?;
    if !v["ok"].as_bool().unwrap_or(false) {
        let code = v["error"].as_str().unwrap_or("invalid").to_string();
        forget(app)?;
        let _ = app.state::<AppState>().update_config(|c| c.license.notice = code.clone());
        bail!("{}", beta_error(&code));
    }
    let now = Utc::now().to_rfc3339();
    app.state::<AppState>().update_config(|c| {
        c.license.last_validated = Some(now.clone());
        apply_beta_info(&mut c.license, &v);
    })?;
    Ok(())
}

/// Tell the windows about a changed license state; hide the overview when
/// the app gets locked.
fn broadcast(app: &AppHandle) {
    use tauri::Emitter;
    let cfg = app.state::<AppState>().config_snapshot();
    let info = AppInfo::from_config(&cfg);
    #[cfg(desktop)]
    if info.license.locked {
        if let Some(w) = app.get_webview_window("widget") {
            let _ = w.hide();
        }
    }
    let _ = app.emit("license-changed", &info);
}

/// Beta: check at start-up, then every few hours.
fn beta_start(app: AppHandle) {
    std::thread::spawn(move || loop {
        let activated = app.state::<AppState>().config_snapshot().license.activated;
        if activated {
            let before = status_of(&app.state::<AppState>().config_snapshot());
            let _ = tauri::async_runtime::block_on(validate(&app));
            let after = status_of(&app.state::<AppState>().config_snapshot());
            if before != after {
                broadcast(&app);
            }
        }
        std::thread::sleep(BETA_CHECK_EVERY);
    });
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub async fn license_activate(app: AppHandle, key: String) -> CmdResult<AppInfo> {
    activate(&app, &key).await.map_err(to_err)?;
    Ok(AppInfo::from_config(&app.state::<AppState>().config_snapshot()))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleActivation {
    /// "ok" | "no_license" | "other_device" | "revoked" | "google" | "unavailable"
    pub status: String,
    pub info: AppInfo,
}

/// Activate with the license issued to a Google account that is signed in (see `beta_activate_google`).
#[tauri::command]
pub async fn license_activate_google(app: AppHandle, email: String) -> CmdResult<GoogleActivation> {
    let status = beta_activate_google(&app, email.trim()).await.map_err(to_err)?;
    if status == "ok" {
        broadcast(&app);
    }
    Ok(GoogleActivation {
        status,
        info: AppInfo::from_config(&app.state::<AppState>().config_snapshot()),
    })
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

// ---------------------------------------------------------------- App Store purchase

/// What StoreKit said (storekit.rs): when the answer knows whether this Apple ID has the Kero Pro
/// subscription ("entitled", and "expires"), remember it and tell the windows. Answers without it (a cancelled purchase, a
/// failed request) change nothing.
#[cfg_attr(not(mobile), allow(dead_code))]
pub fn apple_apply(app: &AppHandle, v: &Value) {
    if !appstore_mode() || v["productId"].as_str() != Some(crate::storekit::product_id()) {
        return;
    }
    let Some(entitled) = v["entitled"].as_bool() else { return };
    let st = app.state::<AppState>();
    let before = status_of(&st.config_snapshot());
    let tx = v["transactionId"].as_str().unwrap_or("").to_string();
    let now = Utc::now().to_rfc3339();
    let _ = st.update_config(|c| {
        let l = &mut c.license;
        l.apple = entitled;
        l.apple_transaction = if entitled { tx.clone() } else { String::new() };
        l.apple_expires = if entitled { v["expires"].as_str().map(str::to_string) } else { None };
        l.apple_checked = Some(now.clone());
    });
    if status_of(&st.config_snapshot()) != before {
        broadcast(app);
    }
}

/// The random id sent with a purchase (StoreKit's appAccountToken), so the license server can
/// later match the transaction to the Google account it is linked with. Made once per install.
fn apple_account(app: &AppHandle) -> String {
    let st = app.state::<AppState>();
    let cur = st.config_snapshot().license.apple_account;
    if !cur.is_empty() {
        return cur;
    }
    let mut b: [u8; 16] = rand::random();
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    let h: String = b.iter().map(|x| format!("{x:02x}")).collect();
    let id = format!("{}-{}-{}-{}-{}", &h[0..8], &h[8..12], &h[12..16], &h[16..20], &h[20..32]);
    let _ = st.update_config(|c| c.license.apple_account = id.clone());
    id
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoreProduct {
    /// The App Store knows the product (false before it is set up in App Store Connect).
    pub available: bool,
    /// Price per period in the user's App Store currency, as Apple writes it ("US$3.99", "¥600").
    pub price: String,
    pub name: String,
    /// The subscription period: `period_value` × "day" | "week" | "month" | "year".
    pub period_value: u32,
    pub period_unit: String,
    /// A free trial this Apple ID can still have (0 = none).
    pub trial_value: u32,
    pub trial_unit: String,
}

/// Kero Pro's price, period and free trial in this App Store.
#[tauri::command]
pub async fn store_product() -> CmdResult<StoreProduct> {
    let v = crate::storekit::request("product", Value::Null).await.map_err(to_err)?;
    let num = |k: &str| v[k].as_u64().unwrap_or(0) as u32;
    let text = |k: &str| v[k].as_str().unwrap_or("").to_string();
    Ok(StoreProduct {
        available: v["found"].as_bool().unwrap_or(false),
        price: text("price"),
        name: text("name"),
        period_value: num("periodValue").max(1),
        period_unit: if text("periodUnit").is_empty() { "month".into() } else { text("periodUnit") },
        trial_value: num("trialValue"),
        trial_unit: text("trialUnit"),
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StorePurchase {
    /// "ok" | "cancelled" | "pending" (waits for approval, e.g. Ask to Buy) | "failed"
    pub status: String,
    /// Why it failed, in StoreKit's words.
    pub error: String,
    pub info: AppInfo,
}

/// Subscribe to Kero Pro with Apple's sheet. No sign-in needed first: this iPhone is unlocked
/// right away.
#[tauri::command]
pub async fn store_purchase(app: AppHandle) -> CmdResult<StorePurchase> {
    let token = apple_account(&app);
    let v = crate::storekit::request("purchase", serde_json::json!({ "accountToken": token }))
        .await
        .map_err(to_err)?;
    let status = if v["entitled"].as_bool() == Some(true) {
        "ok"
    } else {
        match v["error"].as_str().unwrap_or("") {
            "cancelled" => "cancelled",
            "pending" => "pending",
            _ => "failed",
        }
    };
    Ok(StorePurchase {
        status: status.into(),
        error: v["message"].as_str().unwrap_or("").to_string(),
        info: AppInfo::from_config(&app.state::<AppState>().config_snapshot()),
    })
}

/// "Restore Purchases": ask the App Store again for what this Apple ID has.
#[tauri::command]
pub async fn store_restore(app: AppHandle) -> CmdResult<AppInfo> {
    store_ask(app, "restore").await
}

/// "Manage Subscription": Apple's sheet to change or cancel it; then what this Apple ID has.
#[tauri::command]
pub async fn store_manage(app: AppHandle) -> CmdResult<AppInfo> {
    store_ask(app, "manage").await
}

async fn store_ask(app: AppHandle, op: &str) -> CmdResult<AppInfo> {
    let v = crate::storekit::request(op, Value::Null).await.map_err(to_err)?;
    if v["entitled"].as_bool().is_none() {
        let why = v["message"].as_str().unwrap_or("");
        return Err(to_err(anyhow!("App Store: {}", if why.is_empty() { "the purchases could not be checked" } else { why })));
    }
    Ok(AppInfo::from_config(&app.state::<AppState>().config_snapshot()))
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
        let st = compute(&lic, true, t("2026-10-02T12:00:00Z"));
        assert_eq!(st.state, "trial");
        assert_eq!(st.trial_days_left, 2);
        assert!(st.pro);
        let st = compute(&lic, true, t("2026-10-04T00:00:00Z"));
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
    fn beta_needs_a_key_and_locks_when_offline_too_long() {
        let st = compute_beta(&LicenseConfig::default(), t("2026-10-01T00:00:00Z"));
        assert_eq!(st.state, "beta");
        assert!(st.locked && !st.pro && st.beta);
        let lic = LicenseConfig {
            activated: true,
            last_validated: Some("2026-10-01T00:00:00Z".into()),
            ..Default::default()
        };
        let st = compute_beta(&lic, t("2026-10-03T00:00:00Z"));
        assert_eq!(st.state, "active");
        assert!(!st.locked && st.pro);
        let st = compute_beta(&lic, t("2026-10-05T00:00:00Z"));
        assert_eq!(st.state, "offline");
        assert!(st.locked);
    }

    #[test]
    fn app_store_build_is_free_without_lock_and_pro_with_the_purchase() {
        let now = t("2026-10-01T00:00:00Z");
        let st = compute_store(&LicenseConfig::default(), now);
        assert_eq!(st.state, "free");
        assert!(st.store && !st.pro && !st.locked && !st.apple);
        assert!(st.buy_url.is_empty());
        let bought = LicenseConfig { apple: true, ..Default::default() };
        let st = compute_store(&bought, now);
        assert_eq!(st.state, "active");
        assert!(st.pro && st.apple && !st.locked);
        // The subscription: on through the paid period and a short grace, then free until StoreKit
        // reports a renewal.
        let sub = |end: &str| LicenseConfig { apple: true, apple_expires: Some(end.into()), ..Default::default() };
        let st = compute_store(&sub("2026-10-20T00:00:00Z"), now);
        assert!(st.pro && st.apple && st.apple_expires.as_deref() == Some("2026-10-20T00:00:00Z"));
        assert!(compute_store(&sub("2026-09-29T00:00:00Z"), now).pro);
        let st = compute_store(&sub("2026-09-20T00:00:00Z"), now);
        assert!(!st.pro && !st.apple && st.state == "free");
        // A website license key works too, with the usual offline grace.
        let key = LicenseConfig {
            activated: true,
            last_validated: Some("2026-09-20T00:00:00Z".into()),
            ..Default::default()
        };
        let st = compute_store(&key, now);
        assert!(st.pro && !st.apple && st.state == "active");
    }

    #[test]
    fn device_id_is_stable() {
        assert_eq!(device_id(), device_id());
        assert_eq!(device_id().len(), 32);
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
