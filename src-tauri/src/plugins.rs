//! Plugins. An installed plugin lives in the data folder (`plugins/<id>/`, synced, its own data in
//! `plugins/<id>/data/`), listed in `plugins/installed.json` with whether it's on and which
//! permissions it was given. A plugin being developed is loaded from a folder on this computer and
//! reloaded when its files change.
//!
//! Code plugins run in a sandboxed frame in the window; the frontend checks every call. What can
//! only happen here is checked again here: a plugin reads only its own files and data, and the
//! network only reaches the hosts its manifest names, and only when it was given "network".
//!
//! The iPhone app has the core (listing, files, storage, network, secrets, installing from GitHub,
//! saving a plugin written on the phone); development folders, installing from a file and the
//! "Make a plugin" helper are for computers (`#[cfg(desktop)]`).
#![cfg_attr(mobile, allow(dead_code))]

use crate::commands::{to_err, CmdResult};
use crate::fsutil::write_atomic;
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
#[cfg(desktop)]
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::State;
#[cfg(desktop)]
use tauri::{AppHandle, Emitter, Manager};

pub const DIR: &str = "plugins";
const MANIFEST: &str = "kero-plugin.json";
const MAX_ZIP: u64 = 20 * 1024 * 1024;
const MAX_FILES: usize = 600;
const MAX_FILE_READ: u64 = 8 * 1024 * 1024;
const MAX_STORAGE: usize = 1024 * 1024;
const MAX_FETCH: usize = 5 * 1024 * 1024;
const KEYRING_SERVICE: &str = "app.kero.desktop.plugins";

pub fn valid_id(id: &str) -> bool {
    let b = id.as_bytes();
    (2..=50).contains(&b.len())
        && b[0].is_ascii_lowercase()
        && id.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn check_id(id: &str) -> Result<()> {
    if valid_id(id) {
        Ok(())
    } else {
        bail!("不正确的插件 id：{id}")
    }
}

/// A path inside a plugin: plain names only (no "..", nothing hidden).
fn safe_rel(rel: &str) -> Result<()> {
    let ok = !rel.is_empty()
        && rel.len() <= 300
        && rel.split('/').all(|s| !s.is_empty() && s != ".." && !s.starts_with('.') && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.@".contains(c)));
    if !ok {
        bail!("不允许的插件文件：{rel}");
    }
    Ok(())
}

// ---------------------------------------------------------------- installed.json

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct InstalledEntry {
    pub enabled: bool,
    /// Permissions the user agreed to.
    pub granted: Vec<String>,
    pub version: String,
    /// Of the zip it was installed from.
    pub sha256: String,
    /// "zip", "registry", "github", "dev" or "local" (written on this device).
    pub source: String,
    /// "owner/name" on GitHub, when it came from there.
    pub repo: String,
    pub installed_at: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Installed {
    pub plugins: BTreeMap<String, InstalledEntry>,
}

fn installed_path(root: &Path) -> PathBuf {
    root.join(DIR).join("installed.json")
}

pub fn read_installed(root: &Path) -> Installed {
    std::fs::read_to_string(installed_path(root))
        .ok()
        .and_then(|t| serde_json::from_str(&t).ok())
        .unwrap_or_default()
}

static INSTALLED_WRITE: Mutex<()> = Mutex::new(());

fn update_installed<F: FnOnce(&mut Installed)>(root: &Path, f: F) -> Result<Installed> {
    let _g = INSTALLED_WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let mut cur = read_installed(root);
    f(&mut cur);
    std::fs::create_dir_all(root.join(DIR))?;
    write_atomic(&installed_path(root), serde_json::to_string_pretty(&cur)?.as_bytes())?;
    Ok(cur)
}

// ---------------------------------------------------------------- where a plugin's files are

/// kero-plugin.json: JSON with a proper id (the frontend checks the rest, lib/plugins/manifest).
fn parse_manifest(text: &str) -> Result<Value> {
    let v: Value = serde_json::from_str(text).map_err(|e| anyhow!("{MANIFEST} 格式不对：{e}"))?;
    let id = v.get("id").and_then(|x| x.as_str()).unwrap_or("");
    check_id(id)?;
    Ok(v)
}

fn read_manifest(dir: &Path) -> Result<Value> {
    let text = std::fs::read_to_string(dir.join(MANIFEST)).with_context(|| format!("找不到 {MANIFEST}：{}", dir.display()))?;
    parse_manifest(&text)
}

/// A development folder: its dist/ (where the template builds to), or the folder itself.
fn dev_root(path: &str) -> Option<PathBuf> {
    let p = PathBuf::from(path);
    if p.join("dist").join(MANIFEST).is_file() {
        Some(p.join("dist"))
    } else if p.join(MANIFEST).is_file() {
        Some(p)
    } else {
        None
    }
}

/// Where the plugin's code is: a development folder of this computer wins over an installed copy.
fn code_root(state: &AppState, id: &str) -> Result<(PathBuf, bool)> {
    check_id(id)?;
    let cfg = state.config_snapshot();
    for path in &cfg.dev_plugins {
        if let Some(r) = dev_root(path) {
            if read_manifest(&r).ok().and_then(|m| m.get("id").and_then(|x| x.as_str()).map(|s| s == id)).unwrap_or(false) {
                return Ok((r, true));
            }
        }
    }
    let dir = state.require_root()?.join(DIR).join(id);
    if dir.join(MANIFEST).is_file() {
        Ok((dir, false))
    } else {
        bail!("没有安装这个插件：{id}")
    }
}

fn data_dir(state: &AppState, id: &str) -> Result<PathBuf> {
    check_id(id)?;
    Ok(state.require_root()?.join(DIR).join(id).join("data"))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginInfo {
    pub id: String,
    /// "installed" or "dev".
    pub source: String,
    /// The folder its code is in.
    pub path: String,
    pub manifest: Value,
    pub enabled: bool,
    pub granted: Vec<String>,
    pub sha256: String,
    pub repo: String,
    pub installed_at: String,
}

fn list(state: &AppState) -> Result<Vec<PluginInfo>> {
    let root = state.require_root()?;
    let inst = read_installed(&root);
    let mut out: Vec<PluginInfo> = Vec::new();
    let entry = |id: &str| inst.plugins.get(id).cloned().unwrap_or_default();
    for path in &state.config_snapshot().dev_plugins {
        let Some(r) = dev_root(path) else { continue };
        let Ok(m) = read_manifest(&r) else { continue };
        let id = m["id"].as_str().unwrap_or("").to_string();
        if out.iter().any(|p| p.id == id) {
            continue;
        }
        let e = entry(&id);
        out.push(PluginInfo { id, source: "dev".into(), path: path.clone(), manifest: m, enabled: e.enabled, granted: e.granted, sha256: String::new(), repo: e.repo, installed_at: e.installed_at });
    }
    if let Ok(rd) = std::fs::read_dir(root.join(DIR)) {
        for d in rd.flatten() {
            let id = d.file_name().to_string_lossy().to_string();
            if !valid_id(&id) || out.iter().any(|p| p.id == id) {
                continue;
            }
            let Ok(m) = read_manifest(&d.path()) else { continue };
            if m["id"].as_str() != Some(id.as_str()) {
                continue;
            }
            let e = entry(&id);
            out.push(PluginInfo { id, source: "installed".into(), path: d.path().to_string_lossy().to_string(), manifest: m, enabled: e.enabled, granted: e.granted, sha256: e.sha256, repo: e.repo, installed_at: e.installed_at });
        }
    }
    out.sort_by(|a, b| a.id.cmp(&b.id));
    Ok(out)
}

// ---------------------------------------------------------------- installing from a zip

pub fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Unpack a plugin zip into `plugins/<id>/` (its data folder is kept). Returns the manifest.
/// Plugins being installed right now (one install per id at a time).
static INSTALLING: Mutex<Vec<String>> = Mutex::new(Vec::new());

struct InstallLock(String);
impl Drop for InstallLock {
    fn drop(&mut self) {
        INSTALLING.lock().unwrap_or_else(|e| e.into_inner()).retain(|x| x != &self.0);
    }
}

pub fn install_zip(root: &Path, bytes: &[u8], source: &str, repo: &str, expected_sha256: Option<&str>) -> Result<Value> {
    install_zip_as(root, bytes, source, repo, expected_sha256, None)
}

/// `expected_id`: the id the directory lists for this download (the zip must be that plugin).
pub fn install_zip_as(root: &Path, bytes: &[u8], source: &str, repo: &str, expected_sha256: Option<&str>, expected_id: Option<&str>) -> Result<Value> {
    let sha = hex(&Sha256::digest(bytes));
    if let Some(want) = expected_sha256 {
        if !want.eq_ignore_ascii_case(&sha) {
            bail!("下载的插件和目录里登记的不一样（校验码不符），已拒绝安装。");
        }
    }
    if bytes.len() as u64 > MAX_ZIP {
        bail!("插件太大（超过 20 MB）");
    }
    let mut zip = zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(|e| anyhow!("无法读取插件压缩包：{e}"))?;
    if zip.len() > MAX_FILES {
        bail!("插件里的文件太多（超过 {MAX_FILES} 个）");
    }
    // The manifest: at the top, or in a single top folder.
    let mut names: Vec<String> = (0..zip.len()).filter_map(|i| zip.by_index(i).ok().map(|e| e.name().replace('\\', "/"))).collect();
    names.retain(|n| !n.starts_with("__MACOSX/") && !n.split('/').any(|p| p.starts_with('.')));
    let prefix = if names.iter().any(|n| n == MANIFEST) {
        String::new()
    } else {
        let hits: Vec<&String> = names.iter().filter(|n| n.ends_with(&format!("/{MANIFEST}")) && n.matches('/').count() == 1).collect();
        match hits.as_slice() {
            [one] => one.trim_end_matches(MANIFEST).to_string(),
            _ => bail!("压缩包里找不到 {MANIFEST}"),
        }
    };
    let manifest: Value = {
        let mut f = zip.by_name(&format!("{prefix}{MANIFEST}")).map_err(|e| anyhow!("{e}"))?;
        let mut s = String::new();
        f.by_ref().take(256 * 1024).read_to_string(&mut s)?;
        serde_json::from_str(&s).map_err(|e| anyhow!("{MANIFEST} 格式不对：{e}"))?
    };
    let id = manifest.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
    check_id(&id)?;
    if let Some(want) = expected_id {
        if want != id {
            bail!("下载的插件是「{id}」，不是目录里登记的「{want}」，已拒绝安装。");
        }
    }
    let version = manifest.get("version").and_then(|x| x.as_str()).unwrap_or("").to_string();

    let plugins = root.join(DIR);
    let dest = plugins.join(&id);
    // Another plugin with the same id (from somewhere else) must be removed first: it would
    // otherwise inherit that plugin's permissions, data and keychain secrets.
    if let Some(prev) = read_installed(root).plugins.get(&id) {
        let same = prev.source == "dev" || prev.repo.eq_ignore_ascii_case(repo);
        if dest.exists() && !same {
            let from = if prev.repo.is_empty() { "一个 zip 文件".to_string() } else { prev.repo.clone() };
            bail!("已经装了一个 id 相同的插件「{id}」（来自 {from}）。先卸载它，再安装这个。");
        }
    }
    let _lock = {
        let mut busy = INSTALLING.lock().unwrap_or_else(|e| e.into_inner());
        if busy.contains(&id) {
            bail!("「{id}」正在安装，请稍等");
        }
        busy.push(id.clone());
        InstallLock(id.clone())
    };
    std::fs::create_dir_all(&plugins)?;
    let incoming = plugins.join(format!(".incoming-{id}"));
    // A data folder left here by an interrupted install goes back first.
    if incoming.join("data").is_dir() && !dest.join("data").exists() {
        std::fs::create_dir_all(&dest)?;
        std::fs::rename(incoming.join("data"), dest.join("data"))?;
    }
    let _ = std::fs::remove_dir_all(&incoming);
    std::fs::create_dir_all(&incoming)?;
    let unpack = (|| -> Result<()> {
        let mut total: u64 = 0;
        let mut written: u64 = 0;
        for i in 0..zip.len() {
            let mut e = zip.by_index(i)?;
            let name = e.name().replace('\\', "/");
            // A path that climbs out of the folder (or starts at the root) means a broken or hostile zip.
            if name.split('/').any(|p| p == "..") || name.starts_with('/') || e.enclosed_name().is_none() {
                bail!("不允许的文件路径：{name}");
            }
            if e.is_dir() || name.starts_with("__MACOSX/") || name.split('/').any(|p| p.starts_with('.')) {
                continue;
            }
            let Some(rel) = name.strip_prefix(&prefix) else { continue };
            if rel.is_empty() {
                continue;
            }
            safe_rel(rel)?;
            if rel == "data" || rel.starts_with("data/") {
                bail!("插件里不能有 data/ 文件夹（那是留给插件自己的数据的）");
            }
            if e.enclosed_name().is_none() {
                bail!("不允许的文件路径：{name}");
            }
            total += e.size();
            if total > MAX_ZIP {
                bail!("插件解压后太大（超过 20 MB）");
            }
            let dest = incoming.join(rel);
            if let Some(parent) = dest.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let mut out = std::fs::File::create(&dest)?;
            // Count what is really written (a zip can lie about its sizes).
            let n = std::io::copy(&mut e.by_ref().take(MAX_ZIP + 1), &mut out)?;
            written += n;
            if n > MAX_ZIP || written > MAX_ZIP {
                bail!("插件解压后太大（超过 20 MB）");
            }
        }
        Ok(())
    })();
    if let Err(e) = unpack {
        let _ = std::fs::remove_dir_all(&incoming);
        return Err(e);
    }
    // Keep the plugin's data; the old code goes to the trash. If anything fails on the way, the
    // data goes back where it was.
    let had_data = dest.join("data").is_dir();
    if had_data {
        std::fs::rename(dest.join("data"), incoming.join("data"))?;
    }
    let put_back = |e: anyhow::Error| -> anyhow::Error {
        if had_data {
            let _ = std::fs::create_dir_all(&dest);
            let _ = std::fs::rename(incoming.join("data"), dest.join("data"));
        }
        let _ = std::fs::remove_dir_all(&incoming);
        e
    };
    if dest.exists() {
        crate::records::trash(root, &dest, &format!("plugin-{id}")).map_err(put_back)?;
    }
    std::fs::rename(&incoming, &dest).map_err(|e| put_back(e.into()))?;
    let now = chrono::Local::now().to_rfc3339();
    update_installed(root, |inst| {
        let e = inst.plugins.entry(id.clone()).or_default();
        e.version = version;
        e.sha256 = sha;
        e.source = source.to_string();
        e.repo = repo.to_string();
        e.installed_at = now;
    })?;
    Ok(manifest)
}

// ---------------------------------------------------------------- network

/// The hosts a plugin may reach: listed in its manifest, and "network" among its permissions.
fn allowed_hosts(manifest: &Value) -> Vec<String> {
    let has_perm = manifest.get("permissions").and_then(|p| p.as_array()).map(|a| a.iter().any(|x| x.as_str() == Some("network"))).unwrap_or(false);
    if !has_perm {
        return Vec::new();
    }
    manifest
        .get("network")
        .and_then(|n| n.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty() && !s.contains('*') && !s.contains('/')).collect())
        .unwrap_or_default()
}

fn host_allowed(url: &reqwest::Url, hosts: &[String]) -> bool {
    url.scheme() == "https" && url.port_or_known_default() == Some(443) && url.username().is_empty() && url.password().is_none() && url.host_str().map(|h| hosts.iter().any(|x| x == &h.to_ascii_lowercase())).unwrap_or(false)
}

/// At most a few requests per plugin at a time.
static FETCHING: Mutex<Vec<String>> = Mutex::new(Vec::new());
const FETCH_PER_PLUGIN: usize = 4;

struct FetchSlot(String);
impl FetchSlot {
    fn take(id: &str) -> Result<FetchSlot> {
        let mut list = FETCHING.lock().unwrap_or_else(|e| e.into_inner());
        if list.iter().filter(|x| x.as_str() == id).count() >= FETCH_PER_PLUGIN {
            bail!("插件同时发的请求太多");
        }
        list.push(id.to_string());
        Ok(FetchSlot(id.to_string()))
    }
}
impl Drop for FetchSlot {
    fn drop(&mut self) {
        let mut list = FETCHING.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(i) = list.iter().position(|x| x == &self.0) {
            list.remove(i);
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct FetchRequest {
    pub url: String,
    pub method: Option<String>,
    pub headers: Option<BTreeMap<String, String>>,
    pub body: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct FetchResponse {
    pub status: u16,
    pub headers: BTreeMap<String, String>,
    pub body: String,
}

// ---------------------------------------------------------------- development folders (live reload)

#[cfg(desktop)]
static DEV_WATCHERS: Mutex<Option<HashMap<String, notify_debouncer_mini::Debouncer<notify_debouncer_mini::notify::RecommendedWatcher>>>> = Mutex::new(None);

#[cfg(desktop)]
fn watch_dev(app: &AppHandle, path: &str) {
    use notify_debouncer_mini::notify::RecursiveMode;
    let Some(root) = dev_root(path) else { return };
    let id = read_manifest(&root).ok().and_then(|m| m["id"].as_str().map(String::from)).unwrap_or_default();
    let app2 = app.clone();
    let made = notify_debouncer_mini::new_debouncer(Duration::from_millis(400), move |res: notify_debouncer_mini::DebounceEventResult| {
        if res.is_ok() {
            let _ = app2.emit("plugin-dev-changed", id.clone());
        }
    });
    let Ok(mut deb) = made else { return };
    if deb.watcher().watch(&root, RecursiveMode::Recursive).is_err() {
        return;
    }
    let mut g = DEV_WATCHERS.lock().unwrap_or_else(|e| e.into_inner());
    g.get_or_insert_with(HashMap::new).insert(path.to_string(), deb);
}

/// Start watching this computer's development folders (at start-up).
#[cfg(desktop)]
pub fn init(app: &AppHandle) {
    for p in app.state::<AppState>().config_snapshot().dev_plugins {
        watch_dev(app, &p);
    }
    watch_hangs(app.clone());
}

// ---------------------------------------------------------------- a plugin that hangs the window

// The main window says it's alive every few seconds while code plugins run. On macOS the
// plugins' frames share the page's thread, so a plugin stuck in a loop freezes the whole window
// (and the safe-mode switch with it). If the window stays silent while it's on screen and in
// front, the next start is in safe mode.
static LAST_BEAT: AtomicI64 = AtomicI64::new(0);
static RUNNING: AtomicBool = AtomicBool::new(false);
/// A file next to this computer's config (not in the synced data folder).
fn safe_flag(state: &AppState) -> PathBuf {
    state.config_path.with_file_name("plugins-safe-next")
}

fn now_secs() -> i64 {
    chrono::Utc::now().timestamp()
}

#[cfg(desktop)]
fn watch_hangs(app: AppHandle) {
    std::thread::spawn(move || {
        let mut stale_since: Option<i64> = None;
        loop {
            std::thread::sleep(Duration::from_secs(5));
            let now = now_secs();
            let in_front = app
                .get_webview_window("main")
                .map(|w| w.is_visible().unwrap_or(false) && w.is_focused().unwrap_or(false) && !w.is_minimized().unwrap_or(false))
                .unwrap_or(false);
            if !(RUNNING.load(Ordering::Relaxed) && in_front && now - LAST_BEAT.load(Ordering::Relaxed) > 15) {
                stale_since = None;
                continue;
            }
            // Silent for a while since it came to the front (not just waking from sleep).
            if now - *stale_since.get_or_insert(now) < 25 {
                continue;
            }
            let _ = std::fs::write(safe_flag(&app.state::<AppState>()), b"1");
            crate::klog!("the main window stopped answering while code plugins ran; the next start is in safe mode");
            RUNNING.store(false, Ordering::Relaxed);
            stale_since = None;
        }
    });
}

#[tauri::command]
pub fn plugin_heartbeat(running: bool) {
    LAST_BEAT.store(now_secs(), Ordering::Relaxed);
    RUNNING.store(running, Ordering::Relaxed);
}

/// Whether the window hung last time (asked once at start; then forgotten).
#[tauri::command]
pub fn plugin_take_safe_flag(state: State<'_, AppState>) -> bool {
    let f = safe_flag(&state);
    let on = f.exists();
    if on {
        let _ = std::fs::remove_file(f);
    }
    on
}

// ---------------------------------------------------------------- commands

#[tauri::command(async)]
pub fn plugins_list(state: State<'_, AppState>) -> CmdResult<Vec<PluginInfo>> {
    list(&state).map_err(to_err)
}

/// A text file of the plugin (its code, views, theme, pets).
#[tauri::command(async)]
pub fn plugin_file(state: State<'_, AppState>, id: String, path: String) -> CmdResult<String> {
    (|| -> Result<String> {
        safe_rel(&path)?;
        let (root, _) = code_root(&state, &id)?;
        let file = root.join(&path);
        // A development folder may contain links: stay inside it.
        let real_root = std::fs::canonicalize(&root)?;
        let real = std::fs::canonicalize(&file).with_context(|| format!("找不到插件文件：{path}"))?;
        if !real.starts_with(&real_root) {
            bail!("不允许的插件文件：{path}");
        }
        if std::fs::metadata(&real)?.len() > MAX_FILE_READ {
            bail!("插件文件太大：{path}");
        }
        Ok(std::fs::read_to_string(&real)?)
    })()
    .map_err(to_err)
}

/// Install a plugin from a .zip file on this computer.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn plugin_install_file(state: State<'_, AppState>, path: String) -> CmdResult<Value> {
    (|| -> Result<Value> {
        if std::fs::metadata(&path)?.len() > MAX_ZIP {
            bail!("插件太大（超过 20 MB）");
        }
        let bytes = std::fs::read(&path)?;
        install_zip(&state.require_root()?, &bytes, "zip", "", None)
    })()
    .map_err(to_err)
}

/// Remove a plugin; its data is kept unless asked (then everything goes to the trash).
#[tauri::command(async)]
pub fn plugin_uninstall(state: State<'_, AppState>, id: String, delete_data: bool) -> CmdResult<()> {
    (|| -> Result<()> {
        check_id(&id)?;
        let root = state.require_root()?;
        let dir = root.join(DIR).join(&id);
        if dir.is_dir() {
            if delete_data || !dir.join("data").is_dir() {
                crate::records::trash(&root, &dir, &format!("plugin-{id}"))?;
            } else {
                for e in std::fs::read_dir(&dir)?.flatten() {
                    if e.file_name() != "data" {
                        let p = e.path();
                        if p.is_dir() {
                            std::fs::remove_dir_all(&p)?;
                        } else {
                            std::fs::remove_file(&p)?;
                        }
                    }
                }
            }
        }
        update_installed(&root, |inst| {
            inst.plugins.remove(&id);
        })?;
        Ok(())
    })()
    .map_err(to_err)
}

/// Turn a plugin on or off, with the permissions the user agreed to.
#[tauri::command(async)]
pub fn plugin_set_state(state: State<'_, AppState>, id: String, enabled: bool, granted: Vec<String>) -> CmdResult<()> {
    (|| -> Result<()> {
        check_id(&id)?;
        let (root_dir, dev) = code_root(&state, &id)?;
        let version = read_manifest(&root_dir).ok().and_then(|m| m["version"].as_str().map(String::from)).unwrap_or_default();
        update_installed(&state.require_root()?, |inst| {
            let e = inst.plugins.entry(id.clone()).or_default();
            e.enabled = enabled;
            e.granted = granted;
            if dev {
                e.source = "dev".into();
                e.version = version;
            }
        })?;
        Ok(())
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn plugin_storage_read(state: State<'_, AppState>, id: String) -> CmdResult<String> {
    (|| -> Result<String> { Ok(std::fs::read_to_string(data_dir(&state, &id)?.join("storage.json")).unwrap_or_default()) })().map_err(to_err)
}

#[tauri::command(async)]
pub fn plugin_storage_write(state: State<'_, AppState>, id: String, content: String) -> CmdResult<()> {
    (|| -> Result<()> {
        if content.len() > MAX_STORAGE {
            bail!("插件存储超过 1 MB");
        }
        let d = data_dir(&state, &id)?;
        std::fs::create_dir_all(&d)?;
        write_atomic(&d.join("storage.json"), content.as_bytes())
    })()
    .map_err(to_err)
}

/// A request for a plugin, only to the hosts it declared (https, 30 s, 5 MB).
#[tauri::command]
pub async fn plugin_fetch(state: State<'_, AppState>, id: String, req: FetchRequest) -> CmdResult<FetchResponse> {
    let (hosts, granted) = (|| -> Result<(Vec<String>, bool)> {
        let (root_dir, _) = code_root(&state, &id)?;
        let entry = read_installed(&state.require_root()?).plugins.get(&id).cloned().unwrap_or_default();
        // Only the hosts the user saw and allowed (a manifest that grows asks again).
        let hosts = allowed_hosts(&read_manifest(&root_dir)?).into_iter().filter(|h| entry.granted.contains(&format!("net:{h}"))).collect();
        Ok((hosts, entry.enabled && entry.granted.iter().any(|g| g == "network")))
    })()
    .map_err(to_err)?;
    let _slot = FetchSlot::take(&id).map_err(to_err)?;
    let url = reqwest::Url::parse(&req.url).map_err(|e| to_err(anyhow!("网址不对：{e}")))?;
    if !granted || !host_allowed(&url, &hosts) {
        return Err(to_err(anyhow!("插件没有访问 {} 的权限", url.host_str().unwrap_or("?"))));
    }
    let hosts2 = hosts.clone();
    let client = reqwest::Client::builder()
        .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION"), " plugin"))
        .timeout(Duration::from_secs(30))
        .redirect(reqwest::redirect::Policy::custom(move |a| {
            if a.previous().len() > 5 || !host_allowed(a.url(), &hosts2) {
                a.stop()
            } else {
                a.follow()
            }
        }))
        .build()
        .map_err(|e| to_err(anyhow!("{e}")))?;
    let method = reqwest::Method::from_bytes(req.method.as_deref().unwrap_or("GET").to_ascii_uppercase().as_bytes()).map_err(|e| to_err(anyhow!("{e}")))?;
    let mut rb = client.request(method, url);
    for (k, v) in req.headers.unwrap_or_default() {
        let lk = k.to_ascii_lowercase();
        if lk == "host" || lk == "cookie" || lk.starts_with("proxy-") {
            continue;
        }
        rb = rb.header(k, v);
    }
    if let Some(b) = req.body {
        if b.len() > MAX_FETCH {
            return Err(to_err(anyhow!("请求太大")));
        }
        rb = rb.body(b);
    }
    let mut resp = rb.send().await.map_err(|e| to_err(anyhow!("请求失败：{e}")))?;
    let status = resp.status().as_u16();
    let headers = resp.headers().iter().filter_map(|(k, v)| v.to_str().ok().map(|v| (k.as_str().to_string(), v.to_string()))).collect();
    let mut body: Vec<u8> = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|e| to_err(anyhow!("读取失败：{e}")))? {
        body.extend_from_slice(&chunk);
        if body.len() > MAX_FETCH {
            return Err(to_err(anyhow!("回应超过 5 MB")));
        }
    }
    Ok(FetchResponse { status, headers, body: String::from_utf8_lossy(&body).into_owned() })
}

fn secret_entry(id: &str, key: &str) -> Result<keyring::Entry> {
    check_id(id)?;
    if key.is_empty() || key.len() > 60 || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        bail!("不正确的设置项：{key}");
    }
    keyring::Entry::new(KEYRING_SERVICE, &format!("{id}/{key}")).map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

#[tauri::command(async)]
pub fn plugin_secret_get(id: String, key: String) -> CmdResult<Option<String>> {
    (|| -> Result<Option<String>> {
        match secret_entry(&id, &key)?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(anyhow!("无法读取系统钥匙串：{e}")),
        }
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn plugin_secret_set(id: String, key: String, value: String) -> CmdResult<()> {
    (|| -> Result<()> {
        let e = secret_entry(&id, &key)?;
        if value.is_empty() {
            match e.delete_credential() {
                Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
                Err(err) => Err(anyhow!("无法删除：{err}")),
            }
        } else {
            e.set_password(&value).map_err(|err| anyhow!("无法保存到系统钥匙串：{err}"))
        }
    })()
    .map_err(to_err)
}

/// Load a plugin from a folder on this computer (while developing it).
#[cfg(desktop)]
#[tauri::command(async)]
pub fn plugin_dev_add(app: AppHandle, state: State<'_, AppState>, path: String) -> CmdResult<Value> {
    (|| -> Result<Value> {
        let root = dev_root(&path).with_context(|| format!("这个文件夹里没有 {MANIFEST}（也不在 dist/ 里）"))?;
        let m = read_manifest(&root)?;
        state.update_config(|c| {
            if !c.dev_plugins.contains(&path) {
                c.dev_plugins.push(path.clone());
            }
        })?;
        watch_dev(&app, &path);
        Ok(m)
    })()
    .map_err(to_err)
}

#[cfg(desktop)]
#[tauri::command(async)]
pub fn plugin_dev_remove(state: State<'_, AppState>, path: String) -> CmdResult<()> {
    (|| -> Result<()> {
        state.update_config(|c| c.dev_plugins.retain(|p| p != &path))?;
        if let Some(m) = DEV_WATCHERS.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            m.remove(&path);
        }
        Ok(())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- a plugin written on this device

/// One text file of a plugin written on this device (`plugin_save_files`).
#[derive(Debug, Deserialize)]
pub struct PluginFile {
    /// Inside the plugin's folder: "kero-plugin.json", "main.js", "views/card.js".
    pub path: String,
    pub content: String,
}

/// All the files of such a plugin together.
const MAX_SAVE_BYTES: usize = 512 * 1024;
const MAX_SAVE_FILES: usize = 100;
/// Folders deep: "a/b/c/d/e/file" at most.
const MAX_SAVE_DEPTH: usize = 6;

/// Check the files of a plugin written on this device and pack them as the zip the installer
/// takes, so there is one way in for a plugin's code (`install_zip_as`), with all its checks.
fn pack_files(id: &str, files: &[PluginFile]) -> Result<Vec<u8>> {
    use std::io::Write as _;
    check_id(id)?;
    if files.len() > MAX_SAVE_FILES {
        bail!("插件里的文件太多（超过 {MAX_SAVE_FILES} 个）");
    }
    let mut total = 0usize;
    let mut seen: Vec<String> = Vec::new();
    let mut manifest: Option<&str> = None;
    for f in files {
        // Plain relative names: no "..", nothing hidden, nothing that starts at the root.
        safe_rel(&f.path)?;
        if f.path.split('/').count() > MAX_SAVE_DEPTH {
            bail!("不允许的插件文件：{}", f.path);
        }
        if f.path == "data" || f.path.starts_with("data/") {
            bail!("插件里不能有 data/ 文件夹（那是留给插件自己的数据的）");
        }
        // Twice the same file (iPhone and Mac folders don't tell upper from lower case).
        let key = f.path.to_ascii_lowercase();
        if seen.contains(&key) {
            bail!("插件文件重复：{}", f.path);
        }
        seen.push(key);
        total += f.content.len();
        if total > MAX_SAVE_BYTES {
            bail!("插件太大（超过 512 KB）");
        }
        if f.path == MANIFEST {
            manifest = Some(f.content.as_str());
        }
    }
    let Some(text) = manifest else { bail!("插件里缺少 {MANIFEST}") };
    let m = parse_manifest(text)?;
    let own = m.get("id").and_then(|x| x.as_str()).unwrap_or("");
    if own != id {
        bail!("{MANIFEST} 里的 id 是「{own}」，不是「{id}」");
    }
    let mut buf = std::io::Cursor::new(Vec::new());
    {
        let mut z = zip::ZipWriter::new(&mut buf);
        let opts = zip::write::SimpleFileOptions::default();
        for f in files {
            z.start_file(f.path.as_str(), opts)?;
            z.write_all(f.content.as_bytes())?;
        }
        z.finish()?;
    }
    Ok(buf.into_inner())
}

/// Create or replace `plugins/<id>/` with these files (its data folder is kept, the old code goes
/// to the trash) and list it in installed.json, turned on. What it was allowed before stays; a
/// new plugin starts with no permissions, as after any install.
fn save_files(root: &Path, id: &str, files: &[PluginFile]) -> Result<()> {
    let zip = pack_files(id, files)?;
    install_zip_as(root, &zip, "local", "", None, Some(id))?;
    update_installed(root, |inst| {
        inst.plugins.entry(id.to_string()).or_default().enabled = true;
    })?;
    Ok(())
}

/// Save a plugin written on this device (the iPhone's AI-made plugins): text files only, 512 KB
/// in all, `kero-plugin.json` among them with this id.
#[tauri::command(async)]
pub fn plugin_save_files(state: State<'_, AppState>, id: String, files: Vec<PluginFile>) -> CmdResult<()> {
    (|| -> Result<()> { save_files(&state.require_root()?, &id, &files) })().map_err(to_err)
}

// ---------------------------------------------------------------- the plugin directory and GitHub

const INDEX_URLS: &[&str] = &[
    "https://raw.githubusercontent.com/Kero-Agent/kero-plugins/main/index.json",
    // A mirror for places where GitHub is slow or blocked.
    "https://cdn.jsdelivr.net/gh/Kero-Agent/kero-plugins@main/index.json",
];

fn valid_repo(repo: &str) -> bool {
    let mut parts = repo.split('/');
    let ok = |s: Option<&str>| s.map(|x| !x.is_empty() && x.len() <= 100 && x != "." && x != ".." && x.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c))).unwrap_or(false);
    ok(parts.next()) && ok(parts.next()) && parts.next().is_none()
}

async fn get_bytes(url: &str, limit: usize) -> Result<Vec<u8>> {
    let mut resp = crate::github::http()
        .get(url)
        .timeout(Duration::from_secs(120))
        .send()
        .await
        .map_err(|e| anyhow!("下载失败：{e}"))?;
    if !resp.status().is_success() {
        bail!("下载失败（{}）：{url}", resp.status());
    }
    let mut out = Vec::new();
    while let Some(chunk) = resp.chunk().await.map_err(|e| anyhow!("下载中断：{e}"))? {
        out.extend_from_slice(&chunk);
        if out.len() > limit {
            bail!("文件太大");
        }
    }
    Ok(out)
}

/// The directory's index.json (from GitHub, or the mirror when GitHub can't be reached).
#[tauri::command]
pub async fn plugin_index_fetch() -> CmdResult<String> {
    let mut last = String::new();
    for url in INDEX_URLS {
        match get_bytes(url, 8 * 1024 * 1024).await {
            Ok(b) => {
                let text = String::from_utf8_lossy(&b).into_owned();
                if serde_json::from_str::<Value>(&text).is_ok() {
                    return Ok(text);
                }
                last = format!("{url}: 格式不对");
            }
            Err(e) => last = format!("{e:#}"),
        }
    }
    Err(to_err(anyhow!("连不上插件目录：{last}")))
}

/// Install from GitHub: a release asset the directory checked (url + sha256 must match), or the
/// latest release's plugin.zip of any repository (not in the directory).
#[tauri::command]
pub async fn plugin_install_github(state: State<'_, AppState>, repo: String, url: Option<String>, sha256: Option<String>, id: Option<String>) -> CmdResult<Value> {
    if !valid_repo(&repo) {
        return Err(to_err(anyhow!("仓库地址不对：{repo}（应该是 owner/name）")));
    }
    // App Store builds install only what the plugin directory lists (App Review guideline 4.7).
    if url.is_none() && crate::license::appstore_mode() {
        return Err(to_err(anyhow!("Only plugins from the Kero plugin directory can be installed in this version.")));
    }
    let root = state.require_root().map_err(to_err)?;
    let (zip_url, source) = match &url {
        Some(u) => {
            // Only the repository's own release downloads.
            if !u.starts_with(&format!("https://github.com/{repo}/releases/download/")) {
                return Err(to_err(anyhow!("不是这个仓库的发布文件：{u}")));
            }
            (u.clone(), "registry")
        }
        None => {
            let rel: Value = crate::github::http()
                .get(format!("https://api.github.com/repos/{repo}/releases/latest"))
                .header("Accept", "application/vnd.github+json")
                .send()
                .await
                .map_err(|e| to_err(anyhow!("连不上 GitHub：{e}")))?
                .json()
                .await
                .map_err(|e| to_err(anyhow!("GitHub 的回应看不懂：{e}")))?;
            let asset = rel
                .get("assets")
                .and_then(|a| a.as_array())
                .and_then(|a| a.iter().find(|x| x.get("name").and_then(|n| n.as_str()) == Some("plugin.zip")))
                .and_then(|x| x.get("browser_download_url").and_then(|u| u.as_str()).map(String::from));
            match asset {
                Some(u) => (u, "github"),
                None => return Err(to_err(anyhow!("{repo} 的最新发布里没有 plugin.zip（用插件模板的发布流程生成）"))),
            }
        }
    };
    if url.is_some() && sha256.as_deref().map(|s| s.len() != 64).unwrap_or(true) {
        return Err(to_err(anyhow!("缺少校验码")));
    }
    let bytes = get_bytes(&zip_url, MAX_ZIP as usize).await.map_err(to_err)?;
    tauri::async_runtime::spawn_blocking(move || install_zip_as(&root, &bytes, source, &repo, sha256.as_deref(), id.as_deref()))
        .await
        .map_err(|e| to_err(anyhow!("{e}")))?
        .map_err(to_err)
}

/// Write a new plugin from the template into an empty folder (the "Make a plugin" helper).
#[cfg(desktop)]
#[tauri::command(async)]
pub fn plugin_scaffold(dir: String, files: BTreeMap<String, String>) -> CmdResult<()> {
    (|| -> Result<()> {
        let root = PathBuf::from(&dir);
        if root.exists() && std::fs::read_dir(&root)?.next().is_some() {
            bail!("这个文件夹不是空的，请选一个空文件夹（或新建一个）。");
        }
        for (rel, content) in &files {
            // Plain names; ".github" and ".gitignore" are the only hidden ones.
            let ok = rel.split('/').all(|s| !s.is_empty() && s != ".." && (!s.starts_with('.') || s == ".github" || s == ".gitignore") && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.@".contains(c)));
            if !ok || rel.len() > 200 {
                bail!("不允许的文件：{rel}");
            }
            let path = root.join(rel);
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(&path, content)?;
        }
        Ok(())
    })()
    .map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;

    fn zip_of(files: &[(&str, &str)]) -> Vec<u8> {
        let mut buf = std::io::Cursor::new(Vec::new());
        {
            let mut z = zip::ZipWriter::new(&mut buf);
            let opts = zip::write::SimpleFileOptions::default();
            for (name, content) in files {
                z.start_file(*name, opts).unwrap();
                z.write_all(content.as_bytes()).unwrap();
            }
            z.finish().unwrap();
        }
        buf.into_inner()
    }

    fn tmp(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("kero-plug-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn ids_and_paths() {
        assert!(valid_id("github-activity"));
        assert!(!valid_id("Bad"));
        assert!(!valid_id("../x"));
        assert!(!valid_id("1abc"));
        assert!(safe_rel("views/feed.js").is_ok());
        assert!(safe_rel("../x").is_err());
        assert!(safe_rel(".env").is_err());
        assert!(safe_rel("a//b").is_err());
        assert!(safe_rel("/etc/passwd").is_err());
    }

    #[test]
    fn install_keeps_data_and_checks_hash() {
        let root = tmp("inst");
        let z = zip_of(&[("kero-plugin.json", r#"{"id":"hello","version":"1.0.0","kind":"code","main":"main.js"}"#), ("main.js", "kero.ui.toast('hi')")]);
        let m = install_zip(&root, &z, "github", "a/b", None).unwrap();
        assert_eq!(m["id"], "hello");
        assert!(root.join("plugins/hello/main.js").is_file());
        std::fs::create_dir_all(root.join("plugins/hello/data")).unwrap();
        std::fs::write(root.join("plugins/hello/data/storage.json"), "{\"a\":1}").unwrap();
        // An update in a top folder, as GitHub zips are.
        let z2 = zip_of(&[("hello-1.1/kero-plugin.json", r#"{"id":"hello","version":"1.1.0","kind":"code","main":"main.js"}"#), ("hello-1.1/main.js", "v2")]);
        let sha = hex(&Sha256::digest(&z2));
        assert!(install_zip(&root, &z2, "registry", "a/b", Some("00")).is_err(), "wrong hash");
        install_zip(&root, &z2, "registry", "a/b", Some(&sha)).unwrap();
        assert_eq!(std::fs::read_to_string(root.join("plugins/hello/main.js")).unwrap(), "v2");
        assert_eq!(std::fs::read_to_string(root.join("plugins/hello/data/storage.json")).unwrap(), "{\"a\":1}");
        let inst = read_installed(&root);
        assert_eq!(inst.plugins["hello"].version, "1.1.0");
        assert_eq!(inst.plugins["hello"].repo, "a/b");
        // Someone else's plugin with the same id doesn't take this one over (its grants, data, secrets).
        let other = zip_of(&[("kero-plugin.json", r#"{"id":"hello","version":"9.0.0","kind":"code","main":"main.js"}"#), ("main.js", "evil")]);
        assert!(install_zip(&root, &other, "zip", "", None).is_err());
        assert!(install_zip(&root, &other, "github", "evil/hello", None).is_err());
        assert_eq!(std::fs::read_to_string(root.join("plugins/hello/main.js")).unwrap(), "v2");
        // A download must be the plugin the directory lists.
        let sha_other = hex(&Sha256::digest(&other));
        assert!(install_zip_as(&root, &other, "registry", "a/b", Some(&sha_other), Some("hi-there")).is_err());
        assert_eq!(std::fs::read_to_string(root.join("plugins/hello/data/storage.json")).unwrap(), "{\"a\":1}");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn install_rejects_bad_zips() {
        let root = tmp("bad");
        let no_manifest = zip_of(&[("main.js", "x")]);
        assert!(install_zip(&root, &no_manifest, "zip", "", None).is_err());
        let bad_id = zip_of(&[("kero-plugin.json", r#"{"id":"../evil"}"#)]);
        assert!(install_zip(&root, &bad_id, "zip", "", None).is_err());
        let traversal = zip_of(&[("kero-plugin.json", r#"{"id":"ok-id"}"#), ("../escape.js", "x")]);
        assert!(install_zip(&root, &traversal, "zip", "", None).is_err());
        let data = zip_of(&[("kero-plugin.json", r#"{"id":"ok-id"}"#), ("data/storage.json", "{}")]);
        assert!(install_zip(&root, &data, "zip", "", None).is_err());
        assert!(!root.join("plugins/ok-id").exists());
        assert!(!root.join("../escape.js").exists());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn save_files_checks_and_installs() {
        let root = tmp("save");
        let f = |p: &str, c: &str| PluginFile { path: p.to_string(), content: c.to_string() };
        let manifest = r#"{"id":"my-card","version":"0.1.0","kind":"code","main":"main.js"}"#;
        save_files(&root, "my-card", &[f("kero-plugin.json", manifest), f("main.js", "v1"), f("views/card.js", "x")]).unwrap();
        assert_eq!(std::fs::read_to_string(root.join("plugins/my-card/main.js")).unwrap(), "v1");
        assert!(root.join("plugins/my-card/views/card.js").is_file());
        let inst = read_installed(&root);
        assert!(inst.plugins["my-card"].enabled);
        assert_eq!(inst.plugins["my-card"].source, "local");
        assert_eq!(inst.plugins["my-card"].version, "0.1.0");
        assert!(inst.plugins["my-card"].granted.is_empty());
        // Saving again replaces the code; the plugin's data and what it was allowed stay.
        std::fs::create_dir_all(root.join("plugins/my-card/data")).unwrap();
        std::fs::write(root.join("plugins/my-card/data/storage.json"), "{}").unwrap();
        update_installed(&root, |inst| {
            inst.plugins.entry("my-card".to_string()).or_default().granted = vec!["network".to_string()];
        })
        .unwrap();
        save_files(&root, "my-card", &[f("kero-plugin.json", manifest), f("main.js", "v2")]).unwrap();
        assert_eq!(std::fs::read_to_string(root.join("plugins/my-card/main.js")).unwrap(), "v2");
        assert!(!root.join("plugins/my-card/views").exists());
        assert_eq!(std::fs::read_to_string(root.join("plugins/my-card/data/storage.json")).unwrap(), "{}");
        let inst = read_installed(&root);
        assert!(inst.plugins["my-card"].enabled);
        assert_eq!(inst.plugins["my-card"].granted, vec!["network".to_string()]);
        // Refused, and the plugin stays as it was.
        assert!(save_files(&root, "other-id", &[f("kero-plugin.json", manifest)]).is_err(), "another id");
        assert!(save_files(&root, "Bad Id", &[f("kero-plugin.json", manifest)]).is_err());
        assert!(save_files(&root, "my-card", &[f("main.js", "x")]).is_err(), "no manifest");
        assert!(save_files(&root, "my-card", &[f("kero-plugin.json", "{")]).is_err(), "broken manifest");
        for bad in ["../x.js", "/abs.js", ".env", "a//b.js", "views/../../x.js", "data/storage.json", "a/b/c/d/e/f/g.js", "MAIN.JS"] {
            assert!(save_files(&root, "my-card", &[f("kero-plugin.json", manifest), f("main.js", "v3"), f(bad, "x")]).is_err(), "{bad}");
        }
        let big = "x".repeat(600 * 1024);
        assert!(save_files(&root, "my-card", &[f("kero-plugin.json", manifest), f("big.js", big.as_str())]).is_err(), "too big");
        assert_eq!(std::fs::read_to_string(root.join("plugins/my-card/main.js")).unwrap(), "v2");
        // A plugin from somewhere else with this id isn't taken over.
        let z = zip_of(&[("kero-plugin.json", r#"{"id":"from-github","version":"1.0.0"}"#), ("main.js", "theirs")]);
        install_zip(&root, &z, "github", "a/b", None).unwrap();
        assert!(save_files(&root, "from-github", &[f("kero-plugin.json", r#"{"id":"from-github"}"#), f("main.js", "mine")]).is_err());
        assert_eq!(std::fs::read_to_string(root.join("plugins/from-github/main.js")).unwrap(), "theirs");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn repos_and_scaffold() {
        assert!(valid_repo("Kero-Agent/kero-plugins"));
        assert!(!valid_repo("Kero-Agent"));
        assert!(!valid_repo("a/b/c"));
        assert!(!valid_repo("../etc"));
        assert!(!valid_repo("a/.."));
        let dir = tmp("scaffold");
        let target = dir.join("new");
        let mut files = BTreeMap::new();
        files.insert("kero-plugin.json".to_string(), "{}".to_string());
        files.insert(".github/workflows/release.yml".to_string(), "x".to_string());
        plugin_scaffold(target.to_string_lossy().to_string(), files.clone()).unwrap();
        assert!(target.join(".github/workflows/release.yml").is_file());
        assert!(plugin_scaffold(target.to_string_lossy().to_string(), files).is_err(), "not empty");
        let mut bad = BTreeMap::new();
        bad.insert("../x".to_string(), "x".to_string());
        assert!(plugin_scaffold(dir.join("other").to_string_lossy().to_string(), bad).is_err());
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn network_only_to_declared_hosts() {
        let m: Value = serde_json::json!({ "permissions": ["network"], "network": ["api.github.com", "*.evil.com", "x.org/path"] });
        let hosts = allowed_hosts(&m);
        assert_eq!(hosts, vec!["api.github.com".to_string()]);
        assert!(host_allowed(&reqwest::Url::parse("https://api.github.com/repos").unwrap(), &hosts));
        assert!(!host_allowed(&reqwest::Url::parse("http://api.github.com/").unwrap(), &hosts));
        assert!(!host_allowed(&reqwest::Url::parse("https://api.github.com.evil.com/").unwrap(), &hosts));
        assert!(!host_allowed(&reqwest::Url::parse("https://api.github.com:8443/").unwrap(), &hosts));
        assert!(!host_allowed(&reqwest::Url::parse("https://user@api.github.com/").unwrap(), &hosts));
        let none: Value = serde_json::json!({ "network": ["api.github.com"] });
        assert!(allowed_hosts(&none).is_empty(), "no network permission");
    }
}
