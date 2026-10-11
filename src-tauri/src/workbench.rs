//! Research workbench (v0.8): project notebooks, idea inbox, experiments,
//! paper tracking, citation graph, focus timer and research reviews.
//!
//! Most logic lives in the frontend; this module provides the few things
//! the web view can't do itself: writing images into the data folder,
//! scanning notes for links, small data / cache files, fetching from the
//! research APIs (no CORS there), notifications and the global shortcut.

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use anyhow::{bail, Context, Result};
use base64::Engine;
use serde::Serialize;
use std::collections::HashMap;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};

// ---------------------------------------------------------------- paths

/// Folders the UI may write assets into.
fn asset_dir(root: &Path, dir: &str) -> Result<PathBuf> {
    let parts: Vec<&str> = dir.split('/').collect();
    match parts.as_slice() {
        ["projects", pid, "assets"] if crate::vault::is_paper_id(pid) => Ok(root.join("projects").join(pid).join("assets")),
        ["ideas", "assets"] => Ok(root.join("ideas").join("assets")),
        _ => bail!("不允许的目录：{dir}"),
    }
}

/// Small data files the UI may read / write directly.
fn data_file(root: &Path, rel: &str) -> Result<PathBuf> {
    let ok_prefix = ["focus/", "feeds/"].iter().any(|p| rel.starts_with(p));
    let safe = rel
        .split('/')
        .all(|seg| !seg.is_empty() && seg != ".." && !seg.starts_with('.') && seg.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)));
    if !ok_prefix || !safe {
        bail!("不允许的文件：{rel}");
    }
    Ok(root.join(rel))
}

fn safe_name(name: &str) -> String {
    let stem: String = name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.' { c } else { '-' })
        .collect();
    let stem = stem.trim_matches(|c| c == '-' || c == '.').to_string();
    if stem.is_empty() {
        "image.png".into()
    } else {
        stem.chars().take(60).collect()
    }
}

/// Let the web view show files from this folder (images, music).
pub fn allow_folder(app: &AppHandle, dir: &Path) {
    if let Err(e) = app.asset_protocol_scope().allow_directory(dir, true) {
        crate::klog!("asset scope for {}: {e}", dir.display());
    }
}

// ---------------------------------------------------------------- assets

/// Save an image (base64) into an asset folder; returns "assets/<file>".
#[tauri::command(async)]
pub fn asset_write(state: State<'_, AppState>, dir: String, name: String, data: String) -> CmdResult<String> {
    (|| -> Result<String> {
        let root = state.require_root()?;
        let folder = asset_dir(&root, &dir)?;
        std::fs::create_dir_all(&folder)?;
        let bytes = base64::engine::general_purpose::STANDARD
            .decode(data.trim())
            .context("图片数据无效")?;
        if bytes.len() > 10 * 1024 * 1024 {
            bail!("图片太大（超过 10 MB）");
        }
        let base = safe_name(&name);
        let (stem, ext) = match base.rsplit_once('.') {
            Some((s, e)) => (s.to_string(), e.to_lowercase()),
            None => (base.clone(), "png".into()),
        };
        let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
        let mut file = folder.join(format!("{stamp}-{stem}.{ext}"));
        let mut n = 1;
        while file.exists() {
            file = folder.join(format!("{stamp}-{stem}-{n}.{ext}"));
            n += 1;
        }
        let mut f = std::fs::File::create(&file)?;
        f.write_all(&bytes)?;
        Ok(format!("assets/{}", file.file_name().unwrap().to_string_lossy()))
    })()
    .map_err(to_err)
}

/// Read an image the user picked (for compressing before it's saved).
#[tauri::command(async)]
pub fn file_read_base64(path: String) -> CmdResult<String> {
    (|| -> Result<String> {
        let p = PathBuf::from(&path);
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
        if !["png", "jpg", "jpeg", "gif", "webp", "bmp", "heic", "tif", "tiff"].contains(&ext.as_str()) {
            bail!("只支持图片文件");
        }
        let meta = std::fs::metadata(&p)?;
        if meta.len() > 40 * 1024 * 1024 {
            bail!("图片太大（超过 40 MB）");
        }
        Ok(base64::engine::general_purpose::STANDARD.encode(std::fs::read(&p)?))
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- backlinks

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Backlink {
    /// "page" | "idea"
    pub kind: String,
    /// "pid/pageId" for pages, the idea id for ideas
    pub key: String,
    pub title: String,
}

fn title_of(text: &str, fallback: &str) -> String {
    let (meta, _) = crate::records::parse(text);
    meta.get("title")
        .and_then(|v| v.as_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(fallback)
        .to_string()
}

/// Notebook pages and ideas that link to a paper.
#[tauri::command(async)]
pub fn paper_backlinks(state: State<'_, AppState>, id: String) -> CmdResult<Vec<Backlink>> {
    (|| -> Result<Vec<Backlink>> {
        let root = state.require_root()?;
        let needle = format!("kero://paper/{id}");
        let mut out = Vec::new();
        if let Ok(projects) = std::fs::read_dir(root.join("projects")) {
            for p in projects.flatten() {
                let pid = p.file_name().to_string_lossy().to_string();
                let Ok(pages) = std::fs::read_dir(p.path().join("pages")) else { continue };
                for f in pages.flatten() {
                    let name = f.file_name().to_string_lossy().to_string();
                    let Some(page) = name.strip_suffix(".md") else { continue };
                    if let Ok(text) = std::fs::read_to_string(f.path()) {
                        if text.contains(&needle) {
                            out.push(Backlink { kind: "page".into(), key: format!("{pid}/{page}"), title: title_of(&text, page) });
                        }
                    }
                }
            }
        }
        if let Ok(ideas) = std::fs::read_dir(root.join("ideas")) {
            for f in ideas.flatten() {
                let name = f.file_name().to_string_lossy().to_string();
                let Some(idea) = name.strip_suffix(".md") else { continue };
                if let Ok(text) = std::fs::read_to_string(f.path()) {
                    if text.contains(&needle) {
                        out.push(Backlink { kind: "idea".into(), key: idea.to_string(), title: title_of(&text, idea) });
                    }
                }
            }
        }
        Ok(out)
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- data files

#[tauri::command(async)]
pub fn data_read(state: State<'_, AppState>, rel: String) -> CmdResult<String> {
    (|| -> Result<String> {
        let p = data_file(&state.require_root()?, &rel)?;
        Ok(std::fs::read_to_string(p).unwrap_or_default())
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn data_write(state: State<'_, AppState>, rel: String, content: String) -> CmdResult<()> {
    (|| -> Result<()> {
        let p = data_file(&state.require_root()?, &rel)?;
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent)?;
        }
        crate::fsutil::write_atomic(&p, content.as_bytes())
    })()
    .map_err(to_err)
}

static APPEND: Mutex<()> = Mutex::new(());

#[tauri::command(async)]
pub fn data_append(state: State<'_, AppState>, rel: String, line: String) -> CmdResult<()> {
    (|| -> Result<()> {
        let p = data_file(&state.require_root()?, &rel)?;
        if let Some(parent) = p.parent() {
            std::fs::create_dir_all(parent)?;
        }
        let _g = APPEND.lock().unwrap_or_else(|e| e.into_inner());
        let mut f = std::fs::OpenOptions::new().create(true).append(true).open(&p)?;
        writeln!(f, "{}", line.replace('\n', " "))?;
        Ok(())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- local cache

fn cache_path(app: &AppHandle, name: &str) -> Result<PathBuf> {
    if !name.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_' || c == '.') || name.starts_with('.') {
        bail!("invalid cache name");
    }
    let dir = app.path().app_local_data_dir()?.join("cache");
    std::fs::create_dir_all(&dir)?;
    Ok(dir.join(name))
}

#[tauri::command(async)]
pub fn cache_read(app: AppHandle, name: String) -> CmdResult<String> {
    (|| -> Result<String> { Ok(std::fs::read_to_string(cache_path(&app, &name)?).unwrap_or_default()) })().map_err(to_err)
}

#[tauri::command(async)]
pub fn cache_write(app: AppHandle, name: String, content: String) -> CmdResult<()> {
    (|| -> Result<()> { crate::fsutil::write_atomic(&cache_path(&app, &name)?, content.as_bytes()) })().map_err(to_err)
}

// ---------------------------------------------------------------- research APIs

static LAST_CALL: Mutex<Option<HashMap<String, Instant>>> = Mutex::new(None);

fn spacing(host: &str) -> Duration {
    match host {
        // arXiv asks for at most one request every 3 seconds.
        "export.arxiv.org" => Duration::from_millis(3100),
        _ => Duration::from_millis(1100),
    }
}

/// GET from arXiv / Semantic Scholar (they don't allow browser CORS).
/// Requests to the same host are spaced out as the services ask.
#[tauri::command]
pub async fn research_fetch(url: String, api_key: Option<String>) -> CmdResult<String> {
    let run = async {
        let parsed = url::Url::parse(&url)?;
        let host = parsed.host_str().unwrap_or("").to_string();
        if parsed.scheme() != "https" || !["export.arxiv.org", "api.semanticscholar.org"].contains(&host.as_str()) {
            bail!("不支持的地址：{host}");
        }
        // Wait for this host's turn.
        let wait = {
            let mut g = LAST_CALL.lock().unwrap_or_else(|e| e.into_inner());
            let map = g.get_or_insert_with(HashMap::new);
            let now = Instant::now();
            let next = map.get(&host).map(|t| *t + spacing(&host)).unwrap_or(now);
            let start = next.max(now);
            map.insert(host.clone(), start);
            start.saturating_duration_since(now)
        };
        if !wait.is_zero() {
            tauri::async_runtime::spawn_blocking(move || std::thread::sleep(wait)).await.ok();
        }
        let mut req = reqwest::Client::builder()
            .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION"), " (research desktop app)"))
            .timeout(Duration::from_secs(30))
            .build()?
            .get(parsed);
        if let Some(k) = api_key.filter(|k| !k.trim().is_empty()) {
            if host == "api.semanticscholar.org" {
                req = req.header("x-api-key", k.trim());
            }
        }
        let resp = req.send().await.with_context(|| format!("无法连接 {host}"))?;
        let status = resp.status();
        let text = resp.text().await.unwrap_or_default();
        if status.as_u16() == 429 {
            bail!("rate_limited");
        }
        if status.as_u16() == 404 {
            bail!("not_found");
        }
        if !status.is_success() {
            bail!("{host} HTTP {status}");
        }
        Ok::<String, anyhow::Error>(text)
    };
    run.await.map_err(|e| format!("{e:#}"))
}

// ---------------------------------------------------------------- focus timer

#[tauri::command]
pub fn notify(app: AppHandle, title: String, body: String) {
    use tauri_plugin_notification::NotificationExt;
    let _ = app.notification().builder().title(title).body(body).show();
}

/// Countdown next to the tray / menu bar icon ("" clears it).
#[tauri::command]
pub fn tray_status(app: AppHandle, text: String) {
    if let Some(tray) = app.tray_by_id("kero") {
        // Show the icon while a focus session runs even if the overview is off.
        let overview = app.state::<AppState>().config_snapshot().widget.enabled;
        let _ = tray.set_visible(overview || !text.is_empty());
        #[cfg(target_os = "macos")]
        let _ = tray.set_title(if text.is_empty() { None } else { Some(text.clone()) });
        let tip = if text.is_empty() { "Kero".to_string() } else { format!("Kero · {text}") };
        let _ = tray.set_tooltip(Some(tip));
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AudioFile {
    pub name: String,
    pub path: String,
}

/// Music files in a folder (for focus sessions); also lets the web view play them.
#[tauri::command(async)]
pub fn audio_list(app: AppHandle, dir: String) -> CmdResult<Vec<AudioFile>> {
    (|| -> Result<Vec<AudioFile>> {
        let d = PathBuf::from(&dir);
        if !d.is_dir() {
            bail!("文件夹不存在");
        }
        allow_folder(&app, &d);
        let mut out: Vec<AudioFile> = walkdir::WalkDir::new(&d)
            .max_depth(3)
            .into_iter()
            .flatten()
            .filter(|e| e.file_type().is_file())
            .filter(|e| {
                let ext = e.path().extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
                ["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus"].contains(&ext.as_str())
            })
            .take(500)
            .map(|e| AudioFile {
                name: e.file_name().to_string_lossy().to_string(),
                path: e.path().display().to_string(),
            })
            .collect();
        out.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(out)
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- quick capture

/// Global shortcut (⌘⇧I / Ctrl+Shift+I): bring Kero up with the idea box.
pub fn init_shortcut(app: &AppHandle) {
    use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};
    #[cfg(target_os = "macos")]
    let mods = Modifiers::SUPER | Modifiers::SHIFT;
    #[cfg(not(target_os = "macos"))]
    let mods = Modifiers::CONTROL | Modifiers::SHIFT;
    let capture = Shortcut::new(Some(mods), Code::KeyI);
    let plugin = tauri_plugin_global_shortcut::Builder::new()
        .with_handler(move |app, shortcut, event| {
            if shortcut == &capture && event.state() == ShortcutState::Pressed {
                quick_capture(app);
            }
        })
        .build();
    if let Err(e) = app.plugin(plugin) {
        crate::klog!("global shortcut plugin: {e}");
        return;
    }
    if let Err(e) = app.global_shortcut().register(capture) {
        crate::klog!("could not register the idea shortcut (in use by another app?): {e}");
    }
}

pub fn quick_capture(app: &AppHandle) {
    crate::widget::show_main(app);
    let _ = app.emit_to("main", "quick-capture", ());
}
