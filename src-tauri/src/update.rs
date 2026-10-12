//! Free updates: Kero checks the website's `downloads/latest.json` (written
//! by the Pages deploy from the latest GitHub release), notifies the user,
//! and can download and install the new version in one click.
//!
//! - macOS: the .dmg is mounted and Kero.app is replaced in place, then Kero
//!   restarts. Files downloaded by the app itself carry no quarantine flag,
//!   so no Gatekeeper prompt appears.
//! - Windows: the setup .exe is started and Kero quits so it can upgrade.

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager, State};

const DEFAULT_FEED: &str = "https://mingshanhe.github.io/Kero-app/downloads/latest.json";
const CHECK_EVERY: Duration = Duration::from_secs(6 * 3600);

fn feed_url() -> &'static str {
    option_env!("KERO_UPDATE_URL")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(DEFAULT_FEED)
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Asset {
    pub url: String,
    pub sha256: String,
    pub size: u64,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default)]
pub struct Latest {
    pub version: String,
    pub date: String,
    /// Release notes in Markdown.
    pub notes: String,
    pub mac: Asset,
    pub windows: Asset,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct UpdateStatus {
    pub current: String,
    pub available: bool,
    pub latest: Option<Latest>,
    pub checked_at: Option<String>,
    pub error: Option<String>,
    /// Version the user chose to skip.
    pub skipped: bool,
}

static STATUS: Mutex<Option<UpdateStatus>> = Mutex::new(None);
static NOTIFIED: Mutex<String> = Mutex::new(String::new());
static INSTALLING: AtomicBool = AtomicBool::new(false);

/// The version this build reports: the release tag when CI set one
/// (e.g. "0.7.0-beta.2"), otherwise the crate version.
pub fn current_version() -> &'static str {
    option_env!("KERO_BUILD_VERSION")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(env!("CARGO_PKG_VERSION"))
}

/// Semver-style comparison: "0.10.2" > "0.9.9", "0.7.0" > "0.7.0-beta.3",
/// "0.7.0-beta.10" > "0.7.0-beta.9".
pub fn is_newer(candidate: &str, current: &str) -> bool {
    use std::cmp::Ordering;
    fn split(v: &str) -> (Vec<u64>, Option<String>) {
        let v = v.trim().trim_start_matches('v');
        let v = v.split('+').next().unwrap_or("");
        let (core, pre) = match v.split_once('-') {
            Some((c, p)) => (c, Some(p.to_string())),
            None => (v, None),
        };
        (core.split('.').map(|p| p.parse::<u64>().unwrap_or(0)).collect(), pre)
    }
    fn cmp_pre(a: &str, b: &str) -> Ordering {
        let (pa, pb): (Vec<&str>, Vec<&str>) = (a.split('.').collect(), b.split('.').collect());
        for i in 0..pa.len().max(pb.len()) {
            let o = match (pa.get(i), pb.get(i)) {
                (Some(x), Some(y)) => match (x.parse::<u64>(), y.parse::<u64>()) {
                    (Ok(m), Ok(n)) => m.cmp(&n),
                    (Ok(_), Err(_)) => Ordering::Less,
                    (Err(_), Ok(_)) => Ordering::Greater,
                    _ => x.cmp(y),
                },
                (Some(_), None) => Ordering::Greater,
                (None, Some(_)) => Ordering::Less,
                (None, None) => Ordering::Equal,
            };
            if o != Ordering::Equal {
                return o;
            }
        }
        Ordering::Equal
    }
    let ((a, pa), (b, pb)) = (split(candidate), split(current));
    for i in 0..a.len().max(b.len()) {
        let (x, y) = (a.get(i).copied().unwrap_or(0), b.get(i).copied().unwrap_or(0));
        if x != y {
            return x > y;
        }
    }
    match (pa, pb) {
        (None, None) => false,
        (None, Some(_)) => true,
        (Some(_), None) => false,
        (Some(x), Some(y)) => cmp_pre(&x, &y) == Ordering::Greater,
    }
}

fn http() -> reqwest::Client {
    reqwest::Client::builder()
        .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
        .connect_timeout(Duration::from_secs(15))
        .build()
        .expect("http client")
}

fn platform_asset(l: &Latest) -> Option<&Asset> {
    let a = if cfg!(target_os = "macos") {
        &l.mac
    } else if cfg!(target_os = "windows") {
        &l.windows
    } else {
        return None;
    };
    (!a.url.is_empty()).then_some(a)
}

fn absolute(url: &str) -> String {
    if url.starts_with("http://") || url.starts_with("https://") {
        url.to_string()
    } else {
        let base = feed_url();
        let dir = &base[..base.rfind('/').map(|i| i + 1).unwrap_or(base.len())];
        format!("{dir}{}", url.trim_start_matches("./"))
    }
}

async fn fetch_latest() -> Result<Latest> {
    let url = format!("{}?t={}", feed_url(), chrono::Utc::now().timestamp());
    let resp = http()
        .get(url)
        .timeout(Duration::from_secs(20))
        .send()
        .await
        .context("无法连接更新服务器")?;
    if !resp.status().is_success() {
        bail!("更新服务器返回 HTTP {}", resp.status());
    }
    let v: Value = resp.json().await.context("更新信息格式错误")?;
    let latest: Latest = serde_json::from_value(v)?;
    if latest.version.is_empty() {
        bail!("更新信息缺少版本号");
    }
    Ok(latest)
}

fn notify(app: &AppHandle, latest: &Latest) {
    let lang = app.state::<AppState>().config_snapshot().lang();
    let (title, body) = match lang.as_str() {
        "en" => (format!("Kero {} is available", latest.version), "Open Kero to see what's new and update for free.".to_string()),
        "ja" => (format!("Kero {} が利用できます", latest.version), "Kero を開いて更新内容を確認し、無料でアップデートできます。".to_string()),
        _ => (format!("Kero {} 已发布", latest.version), "打开 Kero 查看更新内容，免费一键更新。".to_string()),
    };
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
}

pub async fn check(app: &AppHandle, user_initiated: bool) -> UpdateStatus {
    let current = current_version().to_string();
    let cfg = app.state::<AppState>().config_snapshot();
    let mut st = UpdateStatus {
        current: current.clone(),
        checked_at: Some(chrono::Local::now().to_rfc3339()),
        ..Default::default()
    };
    match fetch_latest().await {
        Ok(latest) => {
            st.available = is_newer(&latest.version, &current) && platform_asset(&latest).is_some();
            st.skipped = st.available && cfg.update.skip_version == latest.version && !user_initiated;
            if st.available && !st.skipped {
                let mut n = NOTIFIED.lock().unwrap();
                if *n != latest.version {
                    *n = latest.version.clone();
                    drop(n);
                    notify(app, &latest);
                }
                let _ = app.emit("update-available", &latest);
            }
            st.latest = Some(latest);
        }
        Err(e) => st.error = Some(format!("{e:#}")),
    }
    *STATUS.lock().unwrap() = Some(st.clone());
    st
}

/// Background checks: shortly after start-up, then every few hours.
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(25));
        loop {
            if app.state::<AppState>().config_snapshot().update.auto_check {
                let _ = tauri::async_runtime::block_on(check(&app, false));
            }
            std::thread::sleep(CHECK_EVERY);
        }
    });
}

// ---------------------------------------------------------------- install

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    downloaded: u64,
    total: u64,
    phase: &'static str,
}

async fn download(app: &AppHandle, asset: &Asset, dest: &Path) -> Result<()> {
    // Beta builds download from the license server (which wants the key);
    // try its other addresses when one can't be reached.
    let auth = crate::license::beta_download_auth();
    // Signed in with an account instead of a key: the session is the pass.
    let bearer = if auth.is_none() { crate::account::session_token() } else { None };
    let mut resp = None;
    let mut last_err = anyhow::anyhow!("下载更新失败");
    for url in crate::license::beta_url_candidates(&absolute(&asset.url)) {
        let mut req = http().get(&url);
        if let Some((key, device)) = &auth {
            req = req.header("X-Kero-Key", key.as_str()).header("X-Kero-Device", device.as_str());
        } else if let Some(token) = &bearer {
            req = req.bearer_auth(token);
        }
        match req.send().await {
            Ok(r) if r.status().is_success() => {
                resp = Some(r);
                break;
            }
            Ok(r) => last_err = anyhow::anyhow!("下载更新失败（HTTP {}）", r.status()),
            Err(e) => last_err = anyhow::Error::new(e).context("下载更新失败"),
        }
    }
    let Some(resp) = resp else { return Err(last_err) };
    let total = resp.content_length().unwrap_or(asset.size);
    let mut file = std::fs::File::create(dest)?;
    let mut hasher = Sha256::new();
    let mut got = 0u64;
    let mut last = std::time::Instant::now();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.context("下载中断")?;
        file.write_all(&chunk)?;
        hasher.update(&chunk);
        got += chunk.len() as u64;
        if last.elapsed() > Duration::from_millis(200) {
            last = std::time::Instant::now();
            let _ = app.emit("update-progress", Progress { downloaded: got, total, phase: "download" });
        }
    }
    file.flush()?;
    let digest: String = hasher.finalize().iter().map(|b| format!("{b:02x}")).collect();
    if !asset.sha256.is_empty() && !digest.eq_ignore_ascii_case(&asset.sha256) {
        let _ = std::fs::remove_file(dest);
        bail!("安装包校验失败，已取消更新");
    }
    let _ = app.emit("update-progress", Progress { downloaded: got, total, phase: "install" });
    Ok(())
}

#[cfg(target_os = "macos")]
fn install_mac(app: &AppHandle, dmg: &Path) -> Result<()> {
    use std::process::Command;
    let exe = std::env::current_exe()?;
    let bundle = exe
        .ancestors()
        .find(|p| p.extension().map(|e| e == "app").unwrap_or(false))
        .map(Path::to_path_buf)
        .ok_or_else(|| anyhow!("找不到 Kero.app 的位置"))?;
    let mnt = std::env::temp_dir().join(format!("kero-update-{}", std::process::id()));
    std::fs::create_dir_all(&mnt)?;
    let ok = Command::new("hdiutil")
        .args(["attach", "-nobrowse", "-noautoopen", "-quiet", "-mountpoint"])
        .arg(&mnt)
        .arg(dmg)
        .status()?
        .success();
    if !ok {
        bail!("无法打开安装包");
    }
    let result = (|| -> Result<()> {
        let src = std::fs::read_dir(&mnt)?
            .flatten()
            .map(|e| e.path())
            .find(|p| p.extension().map(|e| e == "app").unwrap_or(false))
            .ok_or_else(|| anyhow!("安装包里没有找到 Kero.app"))?;
        let parent = bundle.parent().ok_or_else(|| anyhow!("路径错误"))?;
        let staged = parent.join(".Kero-update.app");
        let _ = std::fs::remove_dir_all(&staged);
        if !Command::new("ditto").arg(&src).arg(&staged).status()?.success() {
            bail!("没有写入 {} 的权限", parent.display());
        }
        let old = std::env::temp_dir().join(format!("Kero-old-{}.app", chrono::Utc::now().timestamp()));
        if std::fs::rename(&bundle, &old).is_err() {
            std::fs::remove_dir_all(&bundle).context("无法替换旧版本")?;
        }
        std::fs::rename(&staged, &bundle).context("无法放入新版本")?;
        Ok(())
    })();
    let _ = Command::new("hdiutil").args(["detach", "-quiet"]).arg(&mnt).status();
    result?;
    // Relaunch the new version once this process has exited.
    let _ = Command::new("sh")
        .arg("-c")
        .arg(format!("sleep 1; open \"{}\"", bundle.display()))
        .spawn();
    app.exit(0);
    Ok(())
}

#[cfg(target_os = "windows")]
fn install_windows(app: &AppHandle, setup: &Path) -> Result<()> {
    std::process::Command::new(setup).spawn().context("无法启动安装程序")?;
    app.exit(0);
    Ok(())
}

#[allow(unreachable_code, unused_variables)]
async fn install(app: &AppHandle) -> Result<()> {
    let latest = match STATUS.lock().unwrap().as_ref().and_then(|s| s.latest.clone()) {
        Some(l) => l,
        None => bail!("请先检查更新"),
    };
    if !is_newer(&latest.version, current_version()) {
        bail!("已经是最新版本");
    }
    let asset = platform_asset(&latest).cloned().ok_or_else(|| anyhow!("这个系统暂不支持自动更新"))?;
    let dir: PathBuf = app.path().app_cache_dir()?.join("updates");
    std::fs::create_dir_all(&dir)?;
    let name = if cfg!(target_os = "macos") {
        format!("Kero-{}.dmg", latest.version)
    } else {
        format!("Kero-{}-setup.exe", latest.version)
    };
    let dest = dir.join(name);
    download(app, &asset, &dest).await?;
    #[cfg(target_os = "macos")]
    {
        if let Err(e) = install_mac(app, &dest) {
            // Fall back to the normal drag-to-Applications install.
            let _ = std::process::Command::new("open").arg(&dest).spawn();
            bail!("自动替换失败（{e:#}）。已打开安装包，请把 Kero 拖到「应用程序」文件夹。");
        }
    }
    #[cfg(target_os = "windows")]
    install_windows(app, &dest)?;
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let _ = dest;
        bail!("这个系统暂不支持自动更新");
    }
    Ok(())
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub async fn update_check(app: AppHandle) -> UpdateStatus {
    check(&app, true).await
}

#[tauri::command]
pub fn update_status() -> UpdateStatus {
    STATUS.lock().unwrap().clone().unwrap_or(UpdateStatus {
        current: current_version().to_string(),
        ..Default::default()
    })
}

#[tauri::command]
pub async fn update_install(app: AppHandle) -> CmdResult<()> {
    if INSTALLING.swap(true, Ordering::SeqCst) {
        return Err("正在更新中".into());
    }
    let r = install(&app).await.map_err(to_err);
    INSTALLING.store(false, Ordering::SeqCst);
    r
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdatePrefs {
    pub auto_check: bool,
    pub skip_version: Option<String>,
}

#[tauri::command(async)]
pub fn update_prefs(state: State<'_, AppState>, input: UpdatePrefs) -> CmdResult<AppInfo> {
    let cfg = state
        .update_config(|c| {
            c.update.auto_check = input.auto_check;
            if let Some(v) = &input.skip_version {
                c.update.skip_version = v.clone();
            }
        })
        .map_err(to_err)?;
    Ok(AppInfo::from_config(&cfg))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_compare() {
        assert!(is_newer("0.8.0", "0.7.0"));
        assert!(is_newer("v0.10.0", "0.9.9"));
        assert!(is_newer("1.0", "0.99.99"));
        assert!(!is_newer("0.7.0", "0.7.0"));
        assert!(!is_newer("0.7.0-beta", "0.7.0"));
        assert!(!is_newer("0.6.9", "0.7.0"));
        assert!(is_newer("0.7.0", "0.7.0-beta.3"));
        assert!(is_newer("0.7.0-beta.10", "0.7.0-beta.9"));
        assert!(is_newer("0.7.1-beta.1", "0.7.0"));
        assert!(!is_newer("0.7.0-beta.1", "0.7.0-beta.1"));
    }

    #[test]
    fn feed_parses() {
        let v = serde_json::json!({
            "version": "0.8.0", "date": "2026-10-20", "notes": "- New",
            "mac": {"url": "Kero-mac-universal.dmg", "sha256": "ab", "size": 10},
            "windows": {"url": "https://example.com/k.exe", "sha256": "cd", "size": 20}
        });
        let l: Latest = serde_json::from_value(v).unwrap();
        assert_eq!(l.version, "0.8.0");
        assert!(absolute(&l.mac.url).ends_with("/downloads/Kero-mac-universal.dmg"));
        assert_eq!(absolute(&l.windows.url), "https://example.com/k.exe");
    }
}
