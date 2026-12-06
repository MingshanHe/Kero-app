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
pub(crate) fn asset_dir(root: &Path, dir: &str) -> Result<PathBuf> {
    let digits = |s: &str, n: usize| s.len() == n && s.chars().all(|c| c.is_ascii_digit());
    let parts: Vec<&str> = dir.split('/').collect();
    match parts.as_slice() {
        ["projects", pid, "assets"] if crate::vault::is_paper_id(pid) => Ok(root.join("projects").join(pid).join("assets")),
        ["library", id, "assets"] if crate::vault::is_paper_id(id) => Ok(root.join("library").join(id).join("assets")),
        ["ideas", "assets"] => Ok(root.join("ideas").join("assets")),
        ["reviews", "assets"] => Ok(root.join("reviews").join("assets")),
        // Next to the Markdown file: journal/2026/10/2026-10-13.md → journal/2026/10/assets/
        ["journal", y, m, "assets"] if digits(y, 4) && digits(m, 2) => Ok(root.join("journal").join(y).join(m).join("assets")),
        ["weekly", y, "assets"] if digits(y, 4) => Ok(root.join("weekly").join(y).join("assets")),
        // A reimbursement's receipts and invoices (trashed together with the record).
        ["expenses", id, "assets"] if crate::vault::is_paper_id(id) => Ok(root.join("expenses").join(id).join("assets")),
        // A course's note images and its textbooks / slides.
        ["courses", id, "assets"] if crate::vault::is_paper_id(id) => Ok(root.join("courses").join(id).join("assets")),
        ["courses", id, "files"] if crate::vault::is_paper_id(id) => Ok(root.join("courses").join(id).join("files")),
        // A version of one of the project's own papers (its PDF, sources and supplements).
        ["projects", pid, "manuscripts", mid, v] if crate::vault::is_paper_id(pid) && crate::vault::is_paper_id(mid) && crate::manuscripts::is_version_dir(v) => {
            Ok(root.join("projects").join(pid).join("manuscripts").join(mid).join(v))
        }
        _ => bail!("不允许的目录：{dir}"),
    }
}

/// Largest file that can be inserted into a note (GitHub sync skips > 95 MB).
pub(crate) const MAX_ATTACHMENT: u64 = 50 * 1024 * 1024;

/// A new, unused file name in an asset folder: "<stamp>-<ascii stem>.<ext>".
/// Non-ASCII names become "file" (the original name is kept in the link text),
/// so links never need URL-encoding.
pub(crate) fn new_asset_path(folder: &Path, name: &str, default_ext: &str) -> PathBuf {
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !e.is_empty() && e.len() <= 8 && e.chars().all(|c| c.is_ascii_alphanumeric()) => (s, e.to_lowercase()),
        _ => (name, default_ext.to_string()),
    };
    let stem: String = stem
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '-' || c == '_' { c } else { '-' })
        .collect();
    let stem = stem.trim_matches('-');
    let stem: String = if stem.chars().filter(|c| c.is_ascii_alphanumeric()).count() < 2 {
        "file".into()
    } else {
        stem.chars().take(48).collect()
    };
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let mut file = folder.join(format!("{stamp}-{stem}.{ext}"));
    let mut n = 1;
    while file.exists() {
        file = folder.join(format!("{stamp}-{stem}-{n}.{ext}"));
        n += 1;
    }
    file
}

/// Small data files the UI may read / write directly.
fn data_file(root: &Path, rel: &str) -> Result<PathBuf> {
    let parts: Vec<&str> = rel.split('/').collect();
    // Highlights of a course textbook: courses/<id>/files/<file>.ann.json
    let course_ann = matches!(parts.as_slice(), ["courses", id, "files", f] if crate::vault::is_paper_id(id) && f.ends_with(".ann.json"));
    // Highlights and questions on a version of one of the project's papers.
    let manuscript_review = matches!(parts.as_slice(), ["projects", pid, "manuscripts", mid, v, "review.json"]
        if crate::vault::is_paper_id(pid) && crate::vault::is_paper_id(mid) && crate::manuscripts::is_version_dir(v));
    // pet/: the desktop pet (profile, state, memory, chat, diary, designs); scholar/: the academic homepage;
    // ui/: the sidebar layout and other settings shared by all your computers; social/: pet friends
    // (but not the message key, which only the Rust side reads).
    let ok_prefix = (["focus/", "feeds/", "mail/", "calendar/", "pet/", "scholar/", "ui/", "social/"].iter().any(|p| rel.starts_with(p))
        && !rel.to_ascii_lowercase().starts_with("social/identity"))
        || rel == "journal/marks.json"
        || rel == "expenses/settings.json"
        || rel == "templates/meetings.json"
        || rel == "submissions/leaderboards.json"
        || rel == "submissions/watch.json"
        || rel == "library/venues.json"
        || course_ann
        || manuscript_review;
    let safe = rel
        .split('/')
        .all(|seg| !seg.is_empty() && seg != ".." && !seg.starts_with('.') && !seg.ends_with('.') && seg.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)));
    if !ok_prefix || !safe {
        bail!("不允许的文件：{rel}");
    }
    Ok(root.join(rel))
}

/// Let the web view show files from this folder (images, music).
pub fn allow_folder(app: &AppHandle, dir: &Path) {
    let scope = app.asset_protocol_scope();
    if let Err(e) = scope.allow_directory(dir, true) {
        crate::klog!("asset scope for {}: {e}", dir.display());
    }
    // Nothing of pet friends (the message key lives there; the app reads social/ through data_read).
    let _ = scope.forbid_directory(dir.join("social"), true);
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
            .context("文件数据无效")?;
        if bytes.len() as u64 > MAX_ATTACHMENT {
            bail!("文件太大（超过 50 MB）");
        }
        let file = new_asset_path(&folder, &name, "png");
        let mut f = std::fs::File::create(&file)?;
        f.write_all(&bytes)?;
        Ok(format!("assets/{}", file.file_name().unwrap().to_string_lossy()))
    })()
    .map_err(to_err)
}

/// Copy a file from disk (dragged in or picked) into an asset folder;
/// returns "assets/<file>".
#[tauri::command(async)]
pub fn asset_import(state: State<'_, AppState>, dir: String, path: String) -> CmdResult<String> {
    (|| -> Result<String> {
        let root = state.require_root()?;
        let folder = asset_dir(&root, &dir)?;
        let src = PathBuf::from(&path);
        let name = src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
        let meta = std::fs::metadata(&src).with_context(|| format!("找不到文件：{name}"))?;
        if !meta.is_file() {
            bail!("只能插入文件，不能插入文件夹：{name}");
        }
        if meta.len() > MAX_ATTACHMENT {
            bail!("「{name}」太大（超过 50 MB）。大文件会让同步变慢，建议放在别处并插入链接。");
        }
        std::fs::create_dir_all(&folder)?;
        let file = new_asset_path(&folder, &name, "bin");
        std::fs::copy(&src, &file).with_context(|| format!("无法复制「{name}」"))?;
        Ok(format!("assets/{}", file.file_name().unwrap().to_string_lossy()))
    })()
    .map_err(to_err)
}

/// Write image bytes into an asset folder, shrunk when big (see imgproc).
fn store_image(root: &Path, dir: &str, name: &str, bytes: &[u8]) -> Result<String> {
    let folder = asset_dir(root, dir)?;
    std::fs::create_dir_all(&folder)?;
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_string()).unwrap_or_default();
    let (data, file) = match crate::imgproc::shrink(bytes, &ext, crate::imgproc::MAX_SIDE) {
        Some(s) => {
            let file = new_asset_path(&folder, &format!("{}.{}", crate::imgproc::stem(name), s.ext), s.ext);
            (std::borrow::Cow::Owned(s.bytes), file)
        }
        None => {
            if bytes.len() as u64 > MAX_ATTACHMENT {
                bail!("「{name}」太大（超过 50 MB）");
            }
            (std::borrow::Cow::Borrowed(bytes), new_asset_path(&folder, name, "png"))
        }
    };
    let mut f = std::fs::File::create(&file)?;
    f.write_all(&data)?;
    Ok(format!("assets/{}", file.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default()))
}

/// Copy an image from disk (dragged in or picked) into an asset folder, shrunk when big;
/// returns "assets/<file>". Runs off the main thread and the async workers.
#[tauri::command]
pub async fn asset_import_image(app: AppHandle, dir: String, path: String) -> CmdResult<String> {
    tauri::async_runtime::spawn_blocking(move || -> Result<String> {
        let state = app.state::<AppState>();
        let root = state.require_root()?;
        let src = PathBuf::from(&path);
        let name = src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "image.png".into());
        let meta = std::fs::metadata(&src).with_context(|| format!("找不到文件：{name}"))?;
        if !meta.is_file() {
            bail!("只能插入文件，不能插入文件夹：{name}");
        }
        if meta.len() > 300 * 1024 * 1024 {
            bail!("「{name}」太大（超过 300 MB）");
        }
        let bytes = std::fs::read(&src).with_context(|| format!("无法读取「{name}」"))?;
        store_image(&root, &dir, &name, &bytes)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

/// Save a pasted image: the bytes come as the raw request body (no base64), the folder and
/// file name in the "x-dir" / "x-name" headers (URI-encoded). Shrunk when big.
#[tauri::command]
pub async fn asset_write_image(app: AppHandle, request: tauri::ipc::Request<'_>) -> CmdResult<String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("图片数据无效".into());
    };
    let header = |k: &str| -> String {
        let v = request.headers().get(k).and_then(|v| v.to_str().ok()).unwrap_or("");
        urlencoding::decode(v).map(|s| s.into_owned()).unwrap_or_default()
    };
    let dir = header("x-dir");
    let name = {
        let n = header("x-name");
        if n.trim().is_empty() { "image.png".to_string() } else { n }
    };
    let bytes = bytes.clone();
    tauri::async_runtime::spawn_blocking(move || -> Result<String> {
        if bytes.len() > 300 * 1024 * 1024 {
            bail!("图片太大（超过 300 MB）");
        }
        let state = app.state::<AppState>();
        let root = state.require_root()?;
        store_image(&root, &dir, &name, &bytes)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

/// Largest textbook / slides file a course can hold (sync skips files over 95 MB).
const MAX_COURSE_FILE: u64 = 400 * 1024 * 1024;

pub(crate) fn plain_name(name: &str) -> Result<()> {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.starts_with('.') {
        bail!("无效的文件名：{name}");
    }
    Ok(())
}

/// Copy a textbook / slides file into a course ("courses/<id>/files"); returns
/// (stored file name, size in bytes).
#[tauri::command(async)]
pub fn file_import(state: State<'_, AppState>, dir: String, path: String) -> CmdResult<(String, u64)> {
    (|| -> Result<(String, u64)> {
        if !dir.ends_with("/files") {
            bail!("不允许的目录：{dir}");
        }
        let root = state.require_root()?;
        let folder = asset_dir(&root, &dir)?;
        let src = PathBuf::from(&path);
        let name = src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
        let meta = std::fs::metadata(&src).with_context(|| format!("找不到文件：{name}"))?;
        if !meta.is_file() {
            bail!("只能导入文件：{name}");
        }
        if meta.len() > MAX_COURSE_FILE {
            bail!("「{name}」太大（超过 400 MB）");
        }
        std::fs::create_dir_all(&folder)?;
        let file = new_asset_path(&folder, &name, "pdf");
        std::fs::copy(&src, &file).with_context(|| format!("无法复制「{name}」"))?;
        Ok((file.file_name().unwrap().to_string_lossy().to_string(), meta.len()))
    })()
    .map_err(to_err)
}

/// The bytes of a file in an asset folder (course textbooks for the PDF viewer).
#[tauri::command(async)]
pub async fn asset_bytes(app: AppHandle, dir: String, name: String) -> CmdResult<tauri::ipc::Response> {
    tauri::async_runtime::spawn_blocking(move || -> Result<tauri::ipc::Response> {
        plain_name(&name)?;
        let state = app.state::<AppState>();
        let root = state.require_root()?;
        let file = asset_dir(&root, &dir)?.join(&name);
        let bytes = std::fs::read(&file).with_context(|| "文件不存在（可能还没有同步到这台电脑）".to_string())?;
        Ok(tauri::ipc::Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

/// Move a file of an asset folder to `.kero/trash/`.
#[tauri::command(async)]
pub fn asset_trash(state: State<'_, AppState>, dir: String, name: String) -> CmdResult<()> {
    (|| -> Result<()> {
        plain_name(&name)?;
        let root = state.require_root()?;
        let file = asset_dir(&root, &dir)?.join(&name);
        if file.exists() {
            let t = root.join(".kero").join("trash");
            std::fs::create_dir_all(&t)?;
            std::fs::rename(&file, t.join(format!("{}-{name}", chrono::Local::now().format("%Y%m%d%H%M%S"))))?;
        }
        let ann = file.with_file_name(format!("{name}.ann.json"));
        if ann.exists() {
            let _ = std::fs::remove_file(ann);
        }
        Ok(())
    })()
    .map_err(to_err)
}

/// Open a file inside the data folder with its default app (attachments in
/// notes), or show it in Finder / Explorer.
#[cfg(desktop)]
#[tauri::command(async)]
pub fn open_data_file(app: AppHandle, state: State<'_, AppState>, path: String, reveal: bool) -> CmdResult<()> {
    use tauri_plugin_opener::OpenerExt;
    (|| -> Result<()> {
        let root = std::fs::canonicalize(state.require_root()?)?;
        let p = std::fs::canonicalize(&path).with_context(|| "找不到这个附件（可能还没有同步到这台电脑）".to_string())?;
        if !p.starts_with(&root) {
            bail!("只能打开数据文件夹里的文件");
        }
        // Windows: canonicalize() gives "\\?\C:\…", which some apps can't open.
        let p = match p.to_string_lossy().strip_prefix(r"\\?\") {
            Some(rest) if rest.chars().nth(1) == Some(':') => PathBuf::from(rest),
            _ => p.clone(),
        };
        if reveal {
            app.opener().reveal_item_in_dir(&p)?;
        } else {
            app.opener().open_path(p.to_string_lossy().to_string(), None::<&str>)?;
        }
        Ok(())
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
        "export.arxiv.org" | "rss.arxiv.org" => Duration::from_millis(3100),
        // OpenAlex allows 10 requests a second.
        "api.openalex.org" => Duration::from_millis(150),
        _ => Duration::from_millis(1100),
    }
}

/// Hosts `research_fetch` talks to (their open APIs; none allows browser CORS).
const RESEARCH_HOSTS: &[&str] = &["export.arxiv.org", "rss.arxiv.org", "api.semanticscholar.org", "api.openalex.org", "api.crossref.org"];
/// Largest answer read (a big arXiv listing is about 2 MB).
const RESEARCH_MAX: usize = 8 << 20;

/// Wait for this host's turn.
pub(crate) async fn wait_turn(host: &str) {
    let wait = {
        let mut g = LAST_CALL.lock().unwrap_or_else(|e| e.into_inner());
        let map = g.get_or_insert_with(HashMap::new);
        let now = Instant::now();
        let next = map.get(host).map(|t| *t + spacing(host)).unwrap_or(now);
        let start = next.max(now);
        map.insert(host.to_string(), start);
        start.saturating_duration_since(now)
    };
    if !wait.is_zero() {
        tauri::async_runtime::spawn_blocking(move || std::thread::sleep(wait)).await.ok();
    }
}

fn research_client() -> Result<reqwest::Client> {
    Ok(reqwest::Client::builder()
        .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION"), " (research desktop app)"))
        .timeout(Duration::from_secs(40))
        .build()?)
}

/// Send, then read the answer (bounded); 429 → "rate_limited", 404 → "not_found".
async fn research_send(host: &str, req: reqwest::RequestBuilder, max: usize) -> Result<String> {
    let mut resp = req.send().await.with_context(|| format!("无法连接 {host}"))?;
    let status = resp.status();
    if status.as_u16() == 429 {
        bail!("rate_limited");
    }
    if status.as_u16() == 404 {
        bail!("not_found");
    }
    if !status.is_success() {
        bail!("{host} HTTP {status}");
    }
    if resp.content_length().is_some_and(|n| n as usize > max) {
        bail!("too_large");
    }
    let mut body = Vec::new();
    while let Some(chunk) = resp.chunk().await.with_context(|| format!("{host} 中途断开"))? {
        body.extend_from_slice(&chunk);
        if body.len() > max {
            bail!("too_large");
        }
    }
    Ok(String::from_utf8_lossy(&body).into_owned())
}

/// GET from arXiv / Semantic Scholar / OpenAlex / Crossref — they don't allow browser CORS.
/// Nothing personal is sent: no e-mail address, no account. The optional keys (OpenAlex,
/// Semantic Scholar) come from the keychain (Settings → Paper radar).
/// Requests to the same host are spaced out as the services ask.
#[tauri::command]
pub async fn research_fetch(url: String, api_key: Option<String>) -> CmdResult<String> {
    let run = async {
        let mut parsed = url::Url::parse(&url)?;
        let host = parsed.host_str().unwrap_or("").to_string();
        if parsed.scheme() != "https" || !RESEARCH_HOSTS.contains(&host.as_str()) || parsed.port().is_some() {
            bail!("不支持的地址：{host}");
        }
        if host == "api.openalex.org" {
            if let Some(k) = crate::radar::service_key("openalex") {
                parsed.query_pairs_mut().append_pair("api_key", &k);
            }
        }
        wait_turn(&host).await;
        let mut req = research_client()?.get(parsed);
        if host == "api.semanticscholar.org" {
            if let Some(k) = api_key.filter(|k| !k.trim().is_empty()).map(|k| k.trim().to_string()).or_else(|| crate::radar::service_key("s2")) {
                req = req.header("x-api-key", k);
            }
        }
        research_send(&host, req, RESEARCH_MAX).await
    };
    run.await.map_err(|e| format!("{e:#}"))
}

/// Whether a feed address may be fetched: https on the normal port, a name (not an IP address),
/// and not this computer or the local network.
fn feed_url_ok(u: &url::Url) -> bool {
    if u.scheme() != "https" || u.port().is_some() || !u.username().is_empty() || u.password().is_some() {
        return false;
    }
    match u.host() {
        Some(url::Host::Domain(d)) => {
            let d = d.to_ascii_lowercase();
            d.contains('.') && !d.ends_with(".local") && !d.ends_with(".localhost") && !d.ends_with(".internal") && !d.ends_with(".lan") && d != "localhost"
        }
        _ => false,
    }
}

/// A journal's table-of-contents feed (RSS / Atom) the user added in the paper radar: GET only,
/// nothing sent but the address, at most 5 MB.
#[tauri::command]
pub async fn research_feed(url: String) -> CmdResult<String> {
    let run = async {
        let parsed = url::Url::parse(url.trim())?;
        if !feed_url_ok(&parsed) {
            bail!("不支持的地址：{}", parsed.host_str().unwrap_or(""));
        }
        let host = parsed.host_str().unwrap_or("").to_ascii_lowercase();
        wait_turn(&host).await;
        let client = reqwest::Client::builder()
            .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION"), " (research desktop app; feed reader)"))
            .timeout(Duration::from_secs(40))
            // Redirects only to other https addresses that pass the same check.
            .redirect(reqwest::redirect::Policy::custom(|a| {
                if a.previous().len() > 5 || !feed_url_ok(a.url()) {
                    a.stop()
                } else {
                    a.follow()
                }
            }))
            .build()?;
        research_send(&host, client.get(parsed), 5 << 20).await
    };
    run.await.map_err(|e| format!("{e:#}"))
}

/// POST to Semantic Scholar's recommendations ("papers like these, not like those"): the only
/// research call that needs a body. The body is paper ids only.
#[tauri::command]
pub async fn research_post(url: String, body: serde_json::Value) -> CmdResult<String> {
    let run = async {
        let parsed = url::Url::parse(&url)?;
        let host = parsed.host_str().unwrap_or("").to_string();
        if parsed.scheme() != "https" || host != "api.semanticscholar.org" || !parsed.path().starts_with("/recommendations/v1/papers") || parsed.port().is_some() {
            bail!("不支持的地址：{host}");
        }
        wait_turn(&host).await;
        let mut req = research_client()?.post(parsed).json(&body);
        if let Some(k) = crate::radar::service_key("s2") {
            req = req.header("x-api-key", k);
        }
        research_send(&host, req, RESEARCH_MAX).await
    };
    run.await.map_err(|e| format!("{e:#}"))
}

#[cfg(test)]
mod research_tests {
    use super::feed_url_ok;

    #[test]
    fn feed_addresses() {
        let ok = |s: &str| feed_url_ok(&url::Url::parse(s).unwrap());
        assert!(ok("https://ieeexplore.ieee.org/rss/TOC7083369.XML"));
        assert!(ok("https://rss.sciencedirect.com/publication/science/09218890"));
        assert!(!ok("http://ieeexplore.ieee.org/rss/x.xml"));
        assert!(!ok("https://127.0.0.1/feed"));
        assert!(!ok("https://[::1]/feed"));
        assert!(!ok("https://localhost/feed"));
        assert!(!ok("https://printer.local/feed"));
        assert!(!ok("https://intranet/feed"));
        assert!(!ok("https://example.com:8443/feed"));
        assert!(!ok("https://user:pw@example.com/feed"));
    }
}

/// Conference deadlines from ccf-deadlines (MIT licence, community maintained: submission /
/// abstract deadlines with their time zones, conference dates and places), as JSON.
#[tauri::command]
pub async fn conf_deadlines_fetch() -> CmdResult<String> {
    let run = async {
        let text = reqwest::Client::builder()
            .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION"), " (research desktop app)"))
            .timeout(Duration::from_secs(60))
            .build()?
            .get("https://ccfddl.github.io/conference/allconf.yml")
            .send()
            .await
            .context("无法连接 ccf-deadlines")?
            .error_for_status()?
            .text()
            .await?;
        let v: serde_json::Value = serde_yaml::from_str(&text).context("ccf-deadlines 的数据格式无法识别")?;
        Ok::<String, anyhow::Error>(serde_json::to_string(&v)?)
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
#[cfg(desktop)]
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

/// The folder of your own focus sounds (focus/sounds/ in the data folder, synced), playable by the
/// web view; "" when no data folder is set.
#[tauri::command(async)]
pub fn focus_sounds_dir(app: AppHandle, state: State<'_, AppState>) -> CmdResult<String> {
    (|| -> Result<String> {
        let Ok(root) = state.require_root() else { return Ok(String::new()) };
        let d = root.join("focus").join("sounds");
        std::fs::create_dir_all(&d)?;
        allow_folder(&app, &d);
        Ok(d.display().to_string())
    })()
    .map_err(to_err)
}

const BUILTIN_SOUNDS: [&str; 10] = ["rain", "storm", "waves", "stream", "fire", "wind", "night", "brown", "pink", "white"];

/// A built-in focus sound, downloaded from Kero's website the first time and kept in the app's
/// cache (they aren't in the installer, which has to stay small); returns the local path.
#[tauri::command]
pub async fn focus_sound_cached(app: AppHandle, name: String) -> CmdResult<String> {
    let run = async {
        if !BUILTIN_SOUNDS.contains(&name.as_str()) {
            bail!("unknown sound {name}");
        }
        let dir = app.path().app_local_data_dir()?.join("cache").join("sounds");
        std::fs::create_dir_all(&dir)?;
        allow_folder(&app, &dir);
        let file = dir.join(format!("{name}.m4a"));
        if std::fs::metadata(&file).map(|m| m.len() > 10_000).unwrap_or(false) {
            return Ok(file.display().to_string());
        }
        let bytes = reqwest::Client::builder()
            .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
            .timeout(Duration::from_secs(90))
            .build()?
            .get(format!("https://mingshanhe.github.io/Kero-app/sounds/{name}.m4a"))
            .send()
            .await
            .context("无法下载声音（需要联网一次）")?
            .error_for_status()?
            .bytes()
            .await?;
        if bytes.len() < 10_000 {
            bail!("声音文件不完整");
        }
        crate::fsutil::write_atomic(&file, &bytes)?;
        Ok::<String, anyhow::Error>(file.display().to_string())
    };
    run.await.map_err(|e| format!("{e:#}"))
}

/// Copy a sound file into focus/sounds/; returns its new file name.
#[tauri::command(async)]
pub fn focus_sound_import(app: AppHandle, state: State<'_, AppState>, path: String) -> CmdResult<String> {
    (|| -> Result<String> {
        let root = state.require_root()?;
        let src = PathBuf::from(&path);
        let name = src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "sound".into());
        let ext = src.extension().and_then(|x| x.to_str()).unwrap_or("").to_lowercase();
        if !["mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "webm"].contains(&ext.as_str()) {
            bail!("只支持音频文件（mp3、m4a、wav、ogg、flac…）：{name}");
        }
        let meta = std::fs::metadata(&src).with_context(|| format!("找不到文件：{name}"))?;
        if meta.len() > MAX_ATTACHMENT {
            bail!("「{name}」太大（超过 50 MB）");
        }
        let d = root.join("focus").join("sounds");
        std::fs::create_dir_all(&d)?;
        allow_folder(&app, &d);
        let file = new_asset_path(&d, &name, "mp3");
        std::fs::copy(&src, &file).with_context(|| format!("无法复制「{name}」"))?;
        Ok(file.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- quick capture

/// Global shortcut (⌘⇧I / Ctrl+Shift+I): bring Kero up with the idea box.
#[cfg(desktop)]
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

#[cfg(desktop)]
pub fn quick_capture(app: &AppHandle) {
    crate::widget::show_main(app);
    let _ = app.emit_to("main", "quick-capture", ());
}

// ---------------------------------------------------------------- shared by the desktop overview and the iPhone app

#[tauri::command(async)]
pub fn journal_append(state: State<'_, AppState>, date: String, text: String) -> CmdResult<()> {
    let root = state.require_root().map_err(to_err)?;
    let lang = state.config_snapshot().lang();
    crate::tools::append_journal(&root, &lang, Some(&date), &text).map_err(to_err)?;
    Ok(())
}

#[tauri::command(async)]
pub fn task_set_done(state: State<'_, AppState>, project_id: String, card_id: String, done: bool) -> CmdResult<()> {
    let root = state.require_root().map_err(to_err)?;
    crate::tools::set_task_done(&root, &project_id, &card_id, done).map_err(to_err)
}

#[cfg(test)]
mod tests {
    #[test]
    fn pet_and_scholar_files_allowed() {
        let root = std::path::Path::new("/data");
        for ok in ["pet/profile.json", "pet/state.json", "pet/memory.json", "pet/chat.json", "pet/avatars/m1a2b3.pixel", "pet/diary/2026-11.md", "scholar/links.json", "scholar/cache.json", "scholar/news.json"] {
            assert!(super::data_file(root, ok).is_ok(), "{ok}");
        }
        for bad in ["pet/../config.json", "pet/.hidden", "scholarx/a.json", "petx/a.json"] {
            assert!(super::data_file(root, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn ui_files_allowed() {
        let root = std::path::Path::new("/data");
        assert!(super::data_file(root, "ui/sidebar.json").is_ok());
        for bad in ["ui/../journal/x.md", "ui/.x", "uix/sidebar.json", "ui"] {
            assert!(super::data_file(root, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn social_files_allowed_but_not_the_key() {
        let root = std::path::Path::new("/data");
        assert!(super::data_file(root, "social/friends.json").is_ok());
        assert!(super::data_file(root, "social/identity.json").is_err());
        // Windows and macOS don't care about case; Windows drops a trailing dot.
        assert!(super::data_file(root, "social/IDENTITY.json").is_err());
        assert!(super::data_file(root, "social/identity.json.").is_err());
        assert!(super::data_file(root, "social/Identity.JSON").is_err());
    }

    use super::*;

    #[test]
    fn asset_dirs_are_restricted() {
        let root = Path::new("/data");
        assert!(asset_dir(root, "expenses/e-abc123/assets").is_ok());
        assert!(asset_dir(root, "expenses/../assets").is_err());
        assert!(asset_dir(root, "expenses/e-1").is_err());
        assert!(asset_dir(root, "journal/2026/10/assets").is_ok());
        assert!(data_file(root, "expenses/settings.json").is_ok());
        assert!(data_file(root, "expenses/e-1.md").is_err());
        assert!(asset_dir(root, "projects/pr-1/manuscripts/ms-1/v3").is_ok());
        assert!(asset_dir(root, "projects/pr-1/manuscripts/ms-1/v0").is_err());
        assert!(asset_dir(root, "projects/pr-1/manuscripts/../v1").is_err());
        assert!(data_file(root, "projects/pr-1/manuscripts/ms-1/v3/review.json").is_ok());
        assert!(data_file(root, "projects/pr-1/manuscripts/ms-1/v3/paper.pdf").is_err());
    }
}
