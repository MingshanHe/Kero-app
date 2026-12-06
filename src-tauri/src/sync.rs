//! Two-way sync of the data folder with a GitHub repository, done through
//! the Git Data API (no git binary, no `.git` folder in the data folder),
//! or with a folder in OneDrive / Dropbox (`run_cloud`, see cloud.rs).
//!
//! Every run compares three versions of each file — local, remote and the
//! version both sides had after the last sync ("base", stored per machine
//! outside the data folder) — downloads what changed remotely, uploads what
//! changed locally as one commit, and keeps both copies when both changed.

use crate::config::Config;
use crate::fsutil::{rel_string, write_atomic};
use crate::github::{self, ApiError};
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use base64::Engine;
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha1::{Digest, Sha1};
use std::collections::{BTreeMap, BTreeSet, HashSet};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};
use tauri::{AppHandle, Emitter, Manager};

/// GitHub rejects files over 100 MB.
const MAX_FILE: u64 = 95 * 1024 * 1024;
/// Binary blobs created per run, to stay under GitHub's limits on
/// content-creating requests (80/min, 500/h). The rest follows next run.
const MAX_BLOBS_PER_RUN: usize = 80;
/// Text files up to this size are sent inline in the tree request.
const INLINE_MAX: u64 = 512 * 1024;
const TREE_CHUNK_ENTRIES: usize = 400;
const TREE_CHUNK_BYTES: usize = 4 * 1024 * 1024;

const B64: base64::engine::GeneralPurpose = base64::engine::general_purpose::STANDARD;

// ---------------------------------------------------------------- rules

/// Files that never take part in sync.
pub fn ignored(rel: &str, sync_pdfs: bool) -> bool {
    let parts: Vec<&str> = rel.split('/').collect();
    let n = parts.len();
    for (i, p) in parts.iter().enumerate() {
        if p.starts_with('.') {
            let allowed = (i == 0 && *p == ".kero" && n > 1) || (n == 1 && *p == ".gitattributes");
            if !allowed {
                return true;
            }
        }
        if *p == "node_modules" {
            return true;
        }
    }
    if parts.first() == Some(&".kero") && parts.get(1) == Some(&"trash") {
        return true;
    }
    let file = parts.last().copied().unwrap_or("");
    let lower = file.to_lowercase();
    if lower.ends_with(".kero-tmp")
        || lower.ends_with(".tmp")
        || lower.ends_with(".crdownload")
        || lower.ends_with(".partial")
        || file.starts_with("~$")
        || file.starts_with("Icon\r")
        || lower == "thumbs.db"
        || lower == "desktop.ini"
    {
        return true;
    }
    if !sync_pdfs {
        match parts.as_slice() {
            ["library", _, f] if f.to_lowercase().ends_with(".pdf") => return true,
            ["submissions", _, "files", ..] => return true,
            // Course textbooks / slides (their highlights still sync).
            ["courses", _, "files", f] if !f.ends_with(".ann.json") => return true,
            _ => {}
        }
    }
    false
}

fn ignored_dir(rel: &str) -> bool {
    ignored(&format!("{rel}/x.md"), true)
}

/// On the very first sync of a path, files Kero creates by itself on a new
/// computer (templates, metadata) simply take the version from GitHub.
fn prefer_remote_initially(rel: &str) -> bool {
    rel.starts_with("templates/") || rel.starts_with(".kero/") || rel == "AGENTS.md" || rel == ".gitattributes"
}

/// Git's object id for a file's content.
pub fn blob_sha(bytes: &[u8]) -> String {
    let mut h = Sha1::new();
    h.update(format!("blob {}\0", bytes.len()).as_bytes());
    h.update(bytes);
    h.finalize().iter().map(|b| format!("{b:02x}")).collect()
}

fn is_text(bytes: &[u8]) -> bool {
    !bytes.contains(&0) && std::str::from_utf8(bytes).is_ok()
}

/// "journal/2026/10/2026-10-11.md" -> "journal/2026/10/2026-10-11 (conflict MacBook 2026-10-11 1530).md"
/// (journal copies keep the date prefix so Kero's merge view picks them up).
fn conflict_name(root: &Path, rel: &str, device: &str) -> String {
    let (dir, file) = match rel.rsplit_once('/') {
        Some((d, f)) => (format!("{d}/"), f),
        None => (String::new(), rel),
    };
    let (stem, ext) = match file.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s, format!(".{e}")),
        _ => (file, String::new()),
    };
    let dev: String = device
        .chars()
        .filter(|c| c.is_alphanumeric() || *c == '-' || *c == '_' || *c == ' ')
        .take(40)
        .collect();
    let stamp = chrono::Local::now().format("%Y-%m-%d %H%M");
    for n in 0..1000 {
        let suffix = if n == 0 { String::new() } else { format!(" {n}") };
        let cand = format!("{dir}{stem} (conflict {} {stamp}{suffix}){ext}", dev.trim());
        if !root.join(&cand).exists() {
            return cand;
        }
    }
    format!("{dir}{stem} (conflict {}){ext}", rand::random::<u32>())
}

// ---------------------------------------------------------------- state

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
struct FileState {
    sha: String,
    size: u64,
    /// Local modification time (ms) when this version was synced.
    mtime: i64,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct SyncState {
    commit: String,
    tree: String,
    /// sync_pdfs setting the state was built with.
    pdfs: bool,
    last_sync: Option<String>,
    files: BTreeMap<String, FileState>,
}

fn state_file(st: &AppState, root: &Path, repo: &str, branch: &str) -> PathBuf {
    use sha2::Digest as _;
    let key = format!("{}\n{repo}\n{branch}", root.display());
    let hash: String = sha2::Sha256::digest(key.as_bytes())
        .iter()
        .take(10)
        .map(|b| format!("{b:02x}"))
        .collect();
    let dir = st.index_path.parent().map(Path::to_path_buf).unwrap_or_default();
    dir.join("sync").join(format!("{hash}.json"))
}

fn load_state(path: &Path) -> SyncState {
    std::fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_state(path: &Path, s: &SyncState) -> Result<()> {
    write_atomic(path, &serde_json::to_vec(s)?)
}

fn mtime_ms(md: &std::fs::Metadata) -> i64 {
    md.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

fn stat(path: &Path) -> Option<(u64, i64)> {
    let md = std::fs::metadata(path).ok()?;
    md.is_file().then(|| (md.len(), mtime_ms(&md)))
}

// ---------------------------------------------------------------- local side

#[derive(Clone)]
struct LocalFile {
    sha: String,
    size: u64,
    mtime: i64,
}

fn scan_local(
    root: &Path,
    base: &BTreeMap<String, FileState>,
    sync_pdfs: bool,
    max_file: u64,
) -> (BTreeMap<String, LocalFile>, Vec<String>) {
    let mut out = BTreeMap::new();
    let mut skipped = Vec::new();
    let walker = walkdir::WalkDir::new(root)
        .follow_links(false)
        .into_iter()
        .filter_entry(|e| {
            if e.depth() == 0 || !e.file_type().is_dir() {
                return true;
            }
            rel_string(root, e.path()).map(|r| !ignored_dir(&r)).unwrap_or(true)
        });
    for e in walker.filter_map(|e| e.ok()) {
        if !e.file_type().is_file() {
            continue;
        }
        let Some(rel) = rel_string(root, e.path()) else { continue };
        if ignored(&rel, sync_pdfs) {
            continue;
        }
        let Ok(md) = e.metadata() else { continue };
        let (size, mtime) = (md.len(), mtime_ms(&md));
        if size > max_file {
            skipped.push(rel);
            continue;
        }
        let sha = match base.get(&rel) {
            Some(b) if b.size == size && b.mtime == mtime => b.sha.clone(),
            _ => match std::fs::read(e.path()) {
                Ok(bytes) => blob_sha(&bytes),
                Err(_) => continue,
            },
        };
        out.insert(rel, LocalFile { sha, size, mtime });
    }
    (out, skipped)
}

/// Where a file goes instead of being deleted or overwritten: `.kero/trash/sync-<time>/<path>`.
fn trash_path(root: &Path, rel: &str, stamp: &str) -> PathBuf {
    root.join(".kero").join("trash").join(format!("sync-{stamp}")).join(rel)
}

/// Move a file into `.kero/trash/sync-<time>/` instead of deleting it.
fn trash(root: &Path, rel: &str, stamp: &str) -> Result<()> {
    let src = root.join(rel);
    let dst = trash_path(root, rel, stamp);
    if let Some(p) = dst.parent() {
        std::fs::create_dir_all(p)?;
    }
    std::fs::rename(&src, &dst).or_else(|_| {
        std::fs::copy(&src, &dst)?;
        std::fs::remove_file(&src)
    })?;
    Ok(())
}

// ---------------------------------------------------------------- remote side

#[derive(Clone)]
struct RemoteFile {
    sha: String,
    size: u64,
}

async fn remote_head(repo: &str, branch: &str, token: &str) -> Result<Option<String>> {
    match github::get_json(&format!("/repos/{repo}/git/ref/heads/{branch}"), token).await {
        Ok(v) => Ok(v["object"]["sha"].as_str().map(String::from)),
        Err(e) if matches!(github::status_of(&e), Some(404) | Some(409)) => Ok(None),
        Err(e) => Err(e),
    }
}

/// An empty repository has no commits, and the Git Data API refuses to work
/// on it, so the first commit goes through the contents API.
async fn init_repo(repo: &str, branch: &str, token: &str) -> Result<String> {
    let body = json!({
        "message": "Initialize Kero data repository",
        "content": B64.encode("* -text\n"),
        "branch": branch,
    });
    let path = format!("/repos/{repo}/contents/.gitattributes");
    let v = match github::send_json(reqwest::Method::PUT, &path, token, &body).await {
        Ok(v) => v,
        Err(e) if matches!(github::status_of(&e), Some(404) | Some(422)) => {
            let mut b = body.clone();
            b.as_object_mut().unwrap().remove("branch");
            github::send_json(reqwest::Method::PUT, &path, token, &b).await?
        }
        Err(e) => return Err(e),
    };
    v["commit"]["sha"]
        .as_str()
        .map(String::from)
        .ok_or_else(|| anyhow!("无法初始化 GitHub 仓库"))
}

async fn remote_tree(repo: &str, token: &str, commit: &str) -> Result<(String, BTreeMap<String, RemoteFile>)> {
    let c = github::get_json(&format!("/repos/{repo}/git/commits/{commit}"), token).await?;
    let tree = c["tree"]["sha"]
        .as_str()
        .ok_or_else(|| anyhow!("GitHub 返回的提交缺少目录信息"))?
        .to_string();
    let t = github::get_json(&format!("/repos/{repo}/git/trees/{tree}?recursive=1"), token).await?;
    if t["truncated"].as_bool() == Some(true) {
        bail!("仓库中的文件太多，GitHub 无法一次列出");
    }
    let mut out = BTreeMap::new();
    for e in t["tree"].as_array().into_iter().flatten() {
        if e["type"].as_str() != Some("blob") || e["mode"].as_str() == Some("120000") {
            continue;
        }
        let (Some(path), Some(sha)) = (e["path"].as_str(), e["sha"].as_str()) else { continue };
        out.insert(
            path.to_string(),
            RemoteFile {
                sha: sha.to_string(),
                size: e["size"].as_u64().unwrap_or(0),
            },
        );
    }
    Ok((tree, out))
}

/// The branch moved while we were committing; run again.
#[derive(Debug)]
struct RefMoved;
impl std::fmt::Display for RefMoved {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "GitHub 上的分支在同步过程中被更新了")
    }
}
impl std::error::Error for RefMoved {}

// ---------------------------------------------------------------- one run

#[derive(Serialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SyncReport {
    pub downloaded: usize,
    pub uploaded: usize,
    pub deleted_local: usize,
    pub deleted_remote: usize,
    /// Conflict copies created (relative paths).
    pub conflicts: Vec<String>,
    /// Files too large for GitHub.
    pub skipped: Vec<String>,
    /// Local changes left for the next run (rate limits).
    pub pending: usize,
    pub commit: String,
    /// A non-fatal problem (e.g. rate limit hit half-way).
    pub warning: Option<String>,
    /// Deletions the run left alone (reaches the UI as `SyncStatus::waiting`).
    #[serde(skip)]
    pub waiting: Option<SyncWaiting>,
}

/// A run that stopped short of deleting files and waits for the user's answer (`sync_resolve`).
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncWaiting {
    /// "deletions": more files to delete than a run deletes by itself; nothing was deleted,
    /// the rest was synced. "empty": the cloud folder has none of the files synced before;
    /// nothing at all was touched.
    pub reason: String,
    /// Files that would be deleted on this device / in the cloud.
    pub delete_local: usize,
    pub delete_remote: usize,
}

/// The user's answer to a waiting run.
#[derive(Clone, Copy, Debug, PartialEq)]
enum Decision {
    /// Make the deletions that were shown: at most this many here and in the cloud.
    Delete { local: usize, remote: usize },
    /// Delete nothing anywhere: forget what was synced and compare both sides afresh.
    Keep,
}

#[derive(Default)]
struct Plan {
    downloads: Vec<String>,
    uploads: Vec<String>,
    del_local: Vec<String>,
    del_remote: Vec<String>,
    conflicts: Vec<String>,
    adopt: Vec<String>,
}

fn plan(
    local: &BTreeMap<String, LocalFile>,
    remote: &BTreeMap<String, RemoteFile>,
    base: &BTreeMap<String, FileState>,
    exclude: &HashSet<String>,
    sync_pdfs: bool,
    new_base: &mut BTreeMap<String, FileState>,
) -> Plan {
    let mut p = Plan::default();
    let mut paths: BTreeSet<&String> = BTreeSet::new();
    paths.extend(local.keys());
    paths.extend(remote.keys());
    paths.extend(base.keys());
    for path in paths {
        if ignored(path, sync_pdfs) || exclude.contains(path) {
            continue;
        }
        let l = local.get(path).map(|f| f.sha.as_str());
        let r = remote.get(path).map(|f| f.sha.as_str());
        let b = base.get(path).map(|f| f.sha.as_str());
        if l == r {
            match local.get(path) {
                Some(lf) => {
                    new_base.insert(
                        path.clone(),
                        FileState {
                            sha: lf.sha.clone(),
                            size: lf.size,
                            mtime: lf.mtime,
                        },
                    );
                }
                None => {
                    new_base.remove(path);
                }
            }
            continue;
        }
        if l == b {
            if r.is_some() {
                p.downloads.push(path.clone());
            } else {
                p.del_local.push(path.clone());
            }
        } else if r == b {
            if l.is_some() {
                p.uploads.push(path.clone());
            } else {
                p.del_remote.push(path.clone());
            }
        } else {
            match (l, r) {
                (Some(_), Some(_)) => {
                    if b.is_none() && prefer_remote_initially(path) {
                        p.adopt.push(path.clone());
                    } else {
                        p.conflicts.push(path.clone());
                    }
                }
                (None, Some(_)) => p.downloads.push(path.clone()),
                (Some(_), None) => p.uploads.push(path.clone()),
                (None, None) => {
                    new_base.remove(path);
                }
            }
        }
    }
    p
}

async fn run_once(app: &AppHandle) -> Result<SyncReport> {
    let st = app.state::<AppState>();
    crate::license::require_pro(&st)?;
    let cfg = st.config_snapshot();
    if let Some(p) = cfg.cloud.cloud_provider().and_then(crate::cloud::Provider::parse) {
        return run_cloud(app, p).await;
    }
    let gh = cfg.github.clone();
    let root = st.require_root()?;
    if !gh.connected || gh.repo.is_empty() {
        bail!("尚未设置 GitHub 仓库");
    }
    let token = github::token()?;
    let repo = gh.repo.clone();
    // Never sync private notes into a public or code repository (checked every run:
    // a repository can be made public later).
    let info = github::get_json(&format!("/repos/{repo}"), &token).await?;
    github::check_repo_safety(&info, &github::root_names(&repo, &token).await?)?;
    let branch = if gh.branch.is_empty() { "main".to_string() } else { gh.branch.clone() };
    let device = if gh.device_name.trim().is_empty() {
        github::default_device_name()
    } else {
        gh.device_name.clone()
    };
    let state_path = state_file(&st, &root, &repo, &branch);
    let mut state = load_state(&state_path);
    let mut report = SyncReport::default();

    phase(app, "checking");
    let head = match remote_head(&repo, &branch, &token).await? {
        Some(h) => h,
        None => init_repo(&repo, &branch, &token).await?,
    };
    let (tree_sha, mut remote) = if head == state.commit && !state.tree.is_empty() && state.pdfs == gh.sync_pdfs {
        let files = state
            .files
            .iter()
            .map(|(p, f)| {
                (
                    p.clone(),
                    RemoteFile {
                        sha: f.sha.clone(),
                        size: f.size,
                    },
                )
            })
            .collect();
        (state.tree.clone(), files)
    } else {
        remote_tree(&repo, &token, &head).await?
    };
    remote.retain(|p, f| !ignored(p, gh.sync_pdfs) && f.size <= MAX_FILE);

    let (local, skipped) = {
        let root = root.clone();
        let base = state.files.clone();
        let pdfs = gh.sync_pdfs;
        tauri::async_runtime::spawn_blocking(move || scan_local(&root, &base, pdfs, MAX_FILE))
            .await
            .map_err(|e| anyhow!("扫描数据文件夹失败：{e}"))?
    };
    report.skipped = skipped.clone();
    let exclude: HashSet<String> = skipped.into_iter().collect();

    let mut new_base = state.files.clone();
    let mut p = plan(&local, &remote, &state.files, &exclude, gh.sync_pdfs, &mut new_base);
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    // Set when a remote change could not be applied this time; the next run
    // then re-reads the remote tree instead of trusting the saved state.
    let mut incomplete = false;

    // ---- local side: conflicts and adopted files move out of the way first
    // Expected local state of each path right before we overwrite it.
    let mut expect: BTreeMap<String, Option<(u64, i64)>> = BTreeMap::new();
    for path in &p.downloads {
        expect.insert(path.clone(), local.get(path).map(|f| (f.size, f.mtime)));
    }
    for path in std::mem::take(&mut p.conflicts) {
        let lf = &local[&path];
        if stat(&root.join(&path)) != Some((lf.size, lf.mtime)) {
            incomplete = true; // edited during the run; next run will see it
            continue;
        }
        let copy = conflict_name(&root, &path, &device);
        std::fs::rename(root.join(&path), root.join(&copy)).with_context(|| format!("无法保存冲突副本：{copy}"))?;
        report.conflicts.push(copy.clone());
        p.uploads.push(copy);
        p.downloads.push(path.clone());
        expect.insert(path, None);
    }
    for path in std::mem::take(&mut p.adopt) {
        let lf = &local[&path];
        if stat(&root.join(&path)) != Some((lf.size, lf.mtime)) {
            incomplete = true;
            continue;
        }
        trash(&root, &path, &stamp)?;
        p.downloads.push(path.clone());
        expect.insert(path, None);
    }

    // ---- downloads
    if !p.downloads.is_empty() {
        phase(app, "downloading");
    }
    let fetched: Vec<(String, Result<Vec<u8>>)> = futures::stream::iter(p.downloads.iter().cloned())
        .map(|path| {
            let sha = remote[&path].sha.clone();
            let url = format!("/repos/{repo}/git/blobs/{sha}");
            let token = token.clone();
            async move { (path, github::get_raw(&url, &token).await) }
        })
        .buffer_unordered(6)
        .collect()
        .await;
    for (path, bytes) in fetched {
        let bytes = match bytes {
            Ok(b) => b,
            Err(e) => {
                report.warning = Some(format!("{path}: {e:#}"));
                incomplete = true;
                continue;
            }
        };
        let rf = &remote[&path];
        if blob_sha(&bytes) != rf.sha {
            report.warning = Some(format!("{path}: 下载内容校验失败"));
            incomplete = true;
            continue;
        }
        let full = root.join(&path);
        if stat(&full) != expect.get(&path).cloned().flatten() {
            incomplete = true; // changed locally meanwhile
            continue;
        }
        write_atomic(&full, &bytes)?;
        if let Some((size, mtime)) = stat(&full) {
            new_base.insert(
                path.clone(),
                FileState {
                    sha: rf.sha.clone(),
                    size,
                    mtime,
                },
            );
            report.downloaded += 1;
        }
    }
    for path in &p.del_local {
        let lf = local.get(path);
        if stat(&root.join(path)) != lf.map(|f| (f.size, f.mtime)) {
            incomplete = true;
            continue;
        }
        if lf.is_some() {
            trash(&root, path, &stamp)?;
        }
        new_base.remove(path);
        report.deleted_local += 1;
    }

    state.commit = if incomplete { String::new() } else { head.clone() };
    state.tree = tree_sha.clone();
    state.pdfs = gh.sync_pdfs;
    state.files = new_base;
    if p.uploads.is_empty() && p.del_remote.is_empty() {
        state.last_sync = Some(chrono::Local::now().to_rfc3339());
        save_state(&state_path, &state)?;
        report.commit = head;
        return Ok(report);
    }
    save_state(&state_path, &state)?;

    // ---- uploads
    phase(app, "uploading");
    let mut entries: Vec<Value> = Vec::new();
    let mut uploaded: Vec<(String, FileState)> = Vec::new();
    let mut blobs = 0usize;
    let (mut added, mut modified) = (0usize, 0usize);
    let mut rate_limited = false;
    for path in &p.uploads {
        let full = root.join(path);
        let Ok(bytes) = std::fs::read(&full) else { continue };
        let Some((size, mtime)) = stat(&full) else { continue };
        if size > MAX_FILE {
            report.skipped.push(path.clone());
            continue;
        }
        let sha = blob_sha(&bytes);
        if size <= INLINE_MAX && is_text(&bytes) {
            let text = String::from_utf8(bytes).unwrap_or_default();
            entries.push(json!({ "path": path, "mode": "100644", "type": "blob", "content": text }));
        } else {
            if rate_limited || blobs >= MAX_BLOBS_PER_RUN {
                report.pending += 1;
                continue;
            }
            let body = json!({ "content": B64.encode(&bytes), "encoding": "base64" });
            match github::send_json(reqwest::Method::POST, &format!("/repos/{repo}/git/blobs"), &token, &body).await {
                Ok(v) => {
                    blobs += 1;
                    let got = v["sha"].as_str().unwrap_or_default().to_string();
                    entries.push(json!({ "path": path, "mode": "100644", "type": "blob", "sha": got }));
                }
                Err(e) => {
                    if e.downcast_ref::<ApiError>().map(|a| a.is_rate_limit()).unwrap_or(false) {
                        rate_limited = true;
                        report.pending += 1;
                        report.warning = Some(format!("{e:#}"));
                        continue;
                    }
                    return Err(e.context(format!("上传失败：{path}")));
                }
            }
        }
        if remote.contains_key(path) {
            modified += 1;
        } else {
            added += 1;
        }
        uploaded.push((path.clone(), FileState { sha, size, mtime }));
    }
    for path in &p.del_remote {
        entries.push(json!({ "path": path, "mode": "100644", "type": "blob", "sha": Value::Null }));
    }
    if entries.is_empty() {
        state.last_sync = Some(chrono::Local::now().to_rfc3339());
        save_state(&state_path, &state)?;
        report.commit = head;
        return Ok(report);
    }

    // Build the new tree in chunks on top of the remote tree.
    let mut tree = tree_sha.clone();
    let mut chunk: Vec<Value> = Vec::new();
    let mut chunk_bytes = 0usize;
    let total = entries.len();
    for (i, e) in entries.into_iter().enumerate() {
        chunk_bytes += e.get("content").and_then(|c| c.as_str()).map(|c| c.len()).unwrap_or(0) + 200;
        chunk.push(e);
        if chunk.len() >= TREE_CHUNK_ENTRIES || chunk_bytes >= TREE_CHUNK_BYTES || i + 1 == total {
            let v = github::send_json(
                reqwest::Method::POST,
                &format!("/repos/{repo}/git/trees"),
                &token,
                &json!({ "base_tree": tree, "tree": std::mem::take(&mut chunk) }),
            )
            .await
            .context("创建 GitHub 目录树失败")?;
            tree = v["sha"].as_str().unwrap_or_default().to_string();
            chunk_bytes = 0;
        }
    }
    let deleted = p.del_remote.len();
    let message = format!("Kero sync · {device}: +{added} ~{modified} -{deleted}");
    let commit = github::send_json(
        reqwest::Method::POST,
        &format!("/repos/{repo}/git/commits"),
        &token,
        &json!({ "message": message, "tree": tree, "parents": [head] }),
    )
    .await
    .context("创建提交失败")?;
    let new_commit = commit["sha"].as_str().unwrap_or_default().to_string();
    if let Err(e) = github::send_json(
        reqwest::Method::PATCH,
        &format!("/repos/{repo}/git/refs/heads/{branch}"),
        &token,
        &json!({ "sha": new_commit, "force": false }),
    )
    .await
    {
        if github::status_of(&e) == Some(422) {
            return Err(RefMoved.into());
        }
        return Err(e);
    }

    report.uploaded = uploaded.len();
    report.deleted_remote = deleted;
    for (path, fs) in uploaded {
        state.files.insert(path, fs);
    }
    for path in &p.del_remote {
        state.files.remove(path);
    }
    state.commit = if incomplete { String::new() } else { new_commit.clone() };
    state.tree = tree;
    state.last_sync = Some(chrono::Local::now().to_rfc3339());
    save_state(&state_path, &state)?;
    report.commit = new_commit;
    Ok(report)
}

// ---------------------------------------------------------------- OneDrive / Dropbox

/// What both sides had after the last sync, per file (cloud services).
#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
struct CloudFileState {
    /// Local content (git blob id, as for GitHub).
    sha: String,
    size: u64,
    mtime: i64,
    /// Remote content version (Dropbox rev / OneDrive cTag) …
    rev: String,
    /// … and the version to check against when writing (Dropbox rev / OneDrive eTag).
    etag: String,
}

#[derive(Serialize, Deserialize, Default)]
#[serde(default)]
struct CloudState {
    pdfs: bool,
    last_sync: Option<String>,
    files: BTreeMap<String, CloudFileState>,
}

fn cloud_state_file(st: &AppState, root: &Path, provider: &str, folder: &str) -> PathBuf {
    state_file(st, root, &format!("{provider}:{folder}"), "")
}

fn load_cloud_state(path: &Path) -> CloudState {
    std::fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok())
        .unwrap_or_default()
}

fn save_cloud_state(path: &Path, s: &CloudState) -> Result<()> {
    write_atomic(path, &serde_json::to_vec(s)?)
}

// Safeguards of cloud sync. They sit in the engine, not in a service's code, so every
// service (and any added later) gets them.

/// From this many synced files on, a listing that has none of them is not believed.
const EMPTY_LISTING_GUARD: usize = 5;

/// The cloud folder shows not one of the files this device synced before. Following that
/// would move every local file to the trash. A folder that was deleted, emptied or replaced
/// in the cloud looks exactly like this (OneDrive and Dropbox answer "no such folder" with
/// an empty list), and so would a listing that went wrong.
fn lost_everything<T>(base: &BTreeMap<String, CloudFileState>, remote: &BTreeMap<String, T>) -> bool {
    base.len() >= EMPTY_LISTING_GUARD && !base.keys().any(|k| remote.contains_key(k))
}

/// The cloud folder has none of the files synced before; the run stopped before touching anything.
#[derive(Debug)]
struct RemoteEmpty {
    service: &'static str,
    folder: String,
    /// Files on this device that following the listing would delete.
    files: usize,
}

impl std::fmt::Display for RemoteEmpty {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(
            f,
            "{} 上的「{}」里找不到以前同步过的任何文件（文件夹可能被删除、清空或换掉了）。为了安全，这次同步没有改动任何文件。",
            self.service, self.folder
        )
    }
}

impl std::error::Error for RemoteEmpty {}

/// Deletions a run makes on one side without asking: up to 20, or a tenth of what is synced.
fn deletion_cap(synced: usize) -> usize {
    (synced / 10).max(20)
}

/// Deleting this many files here (`local`) or in the cloud (`remote`) needs a yes first.
fn too_many_deletions(local: usize, remote: usize, synced: usize) -> bool {
    local.max(remote) > deletion_cap(synced)
}

/// The user's answer for this run, if it is of the wanted kind (taken, so it counts once).
fn take_decision(keep: bool) -> Option<Decision> {
    let mut d = rt().decision.lock().unwrap();
    let current = *d;
    match current {
        Some(Decision::Keep) if keep => d.take(),
        Some(Decision::Delete { .. }) if !keep => d.take(),
        _ => None,
    }
}

#[derive(Default, Debug, PartialEq)]
struct CloudPlan {
    downloads: Vec<String>,
    uploads: Vec<String>,
    del_local: Vec<String>,
    del_remote: Vec<String>,
    conflicts: Vec<String>,
    /// On both sides but never synced: compare contents first.
    check: Vec<String>,
}

/// Three-way decision per file: local content vs. the last synced content, remote
/// version vs. the last synced version.
fn plan_cloud(
    local: &BTreeMap<String, LocalFile>,
    remote: &BTreeMap<String, crate::cloud::RemoteEntry>,
    base: &BTreeMap<String, CloudFileState>,
    exclude: &HashSet<String>,
    sync_pdfs: bool,
    new_base: &mut BTreeMap<String, CloudFileState>,
) -> CloudPlan {
    let mut p = CloudPlan::default();
    let mut paths: BTreeSet<&String> = BTreeSet::new();
    paths.extend(local.keys());
    paths.extend(remote.keys());
    paths.extend(base.keys());
    for path in paths {
        if ignored(path, sync_pdfs) || exclude.contains(path) {
            continue;
        }
        match (local.get(path), remote.get(path), base.get(path)) {
            (None, None, _) => {
                new_base.remove(path);
            }
            (Some(_), None, None) => p.uploads.push(path.clone()),
            (None, Some(_), None) => p.downloads.push(path.clone()),
            (Some(_), Some(_), None) => p.check.push(path.clone()),
            (Some(l), None, Some(b)) => {
                // Deleted remotely: follow, unless it was edited here since.
                if l.sha == b.sha {
                    p.del_local.push(path.clone());
                } else {
                    p.uploads.push(path.clone());
                }
            }
            (None, Some(r), Some(b)) => {
                // Deleted here: follow, unless it was changed remotely since.
                if r.rev == b.rev {
                    p.del_remote.push(path.clone());
                } else {
                    p.downloads.push(path.clone());
                }
            }
            (Some(l), Some(r), Some(b)) => match (l.sha != b.sha, r.rev != b.rev) {
                (false, false) => {
                    new_base.insert(
                        path.clone(),
                        CloudFileState { sha: l.sha.clone(), size: l.size, mtime: l.mtime, rev: r.rev.clone(), etag: r.etag.clone() },
                    );
                }
                (true, false) => p.uploads.push(path.clone()),
                (false, true) => p.downloads.push(path.clone()),
                (true, true) => p.conflicts.push(path.clone()),
            },
        }
    }
    p
}

async fn run_cloud(app: &AppHandle, provider: crate::cloud::Provider) -> Result<SyncReport> {
    use crate::cloud::{self, Expect};
    let st = app.state::<AppState>();
    let cfg = st.config_snapshot();
    if !cfg.cloud.ready() {
        bail!("尚未连接 {}", provider.name());
    }
    let root = st.require_root()?;
    let folder = cloud::clean_folder(&cfg.cloud.folder);
    let pdfs = cfg.github.sync_pdfs;
    let device = if cfg.github.device_name.trim().is_empty() {
        github::default_device_name()
    } else {
        cfg.github.device_name.clone()
    };
    let client = cloud::client_id(&cfg.cloud, provider)?;
    let token = cloud::access_token(provider, &client).await?;
    let state_path = cloud_state_file(&st, &root, provider.id(), &folder);
    let mut state = load_cloud_state(&state_path);
    if take_decision(true).is_some() {
        // "Keep everything": with nothing remembered as synced, nothing can count as deleted.
        // Files on one side only are copied to the other, same files are matched by content.
        state.files.clear();
        save_cloud_state(&state_path, &state)?;
    }
    if state.pdfs != pdfs {
        // The set of synced files changed: re-learn which ones match.
        state.files.retain(|p, _| !ignored(p, pdfs));
    }
    let mut report = SyncReport::default();
    let max = provider.max_file();

    phase(app, "checking");
    // The folder is made on a first sync only. Once files were synced it exists; if it is
    // gone, a new empty one must not be put in its place (see `lost_everything`).
    if state.files.len() < EMPTY_LISTING_GUARD {
        cloud::ensure_folder(provider, &token, &folder).await?;
    }
    let listed = cloud::list(provider, &token, &folder).await?;
    // Match the remote names to local ones that differ only in case (the services ignore case).
    let local_names: std::collections::HashMap<String, String> = state.files.keys().map(|k| (k.to_lowercase(), k.clone())).collect();
    let mut remote: BTreeMap<String, cloud::RemoteEntry> = BTreeMap::new();
    for (rel, e) in listed {
        let key = local_names.get(&rel.to_lowercase()).cloned().unwrap_or(rel);
        if !ignored(&key, pdfs) && e.size <= max {
            remote.insert(key, e);
        }
    }
    if lost_everything(&state.files, &remote) {
        return Err(RemoteEmpty { service: provider.name(), folder, files: state.files.len() }.into());
    }

    let (local, skipped) = {
        let root = root.clone();
        let base: BTreeMap<String, FileState> = state
            .files
            .iter()
            .map(|(p, f)| (p.clone(), FileState { sha: f.sha.clone(), size: f.size, mtime: f.mtime }))
            .collect();
        tauri::async_runtime::spawn_blocking(move || scan_local(&root, &base, pdfs, max))
            .await
            .map_err(|e| anyhow!("扫描数据文件夹失败：{e}"))?
    };
    // Files too big for the service go into the report instead.
    let exclude: HashSet<String> = skipped.iter().cloned().collect();
    report.skipped = skipped;

    let mut new_base = state.files.clone();
    let mut plan = plan_cloud(&local, &remote, &state.files, &exclude, pdfs, &mut new_base);
    let stamp = chrono::Local::now().format("%Y%m%d-%H%M%S").to_string();
    let mut incomplete = false;
    let mut fetched_early: BTreeMap<String, Vec<u8>> = BTreeMap::new();

    // ---- many deletions at once: ask first
    // Nothing is deleted on either side until the user said yes to the numbers shown (the
    // yes counts for one run, and only if the run finds no more than was shown). New and
    // changed files sync as usual meanwhile: every file is decided by itself, and the files
    // left alone stay in the base, so the next run finds the same deletions again.
    let (del_local, del_remote) = (plan.del_local.len(), plan.del_remote.len());
    let confirmed = take_decision(false);
    if too_many_deletions(del_local, del_remote, state.files.len()) {
        let yes = matches!(confirmed, Some(Decision::Delete { local, remote }) if del_local <= local && del_remote <= remote);
        if !yes {
            plan.del_local.clear();
            plan.del_remote.clear();
            report.waiting = Some(SyncWaiting { reason: "deletions".into(), delete_local: del_local, delete_remote: del_remote });
        }
    }

    // ---- files on both sides that were never synced: same content?
    for path in std::mem::take(&mut plan.check) {
        let r = &remote[&path];
        let lf = &local[&path];
        let Ok(bytes) = std::fs::read(root.join(&path)) else { continue };
        let same = if !r.hash.is_empty() && cloud::content_hash(provider, &bytes) == r.hash {
            true
        } else {
            // No hash (or a different one): compare the actual bytes.
            match cloud::download(provider, &token, &folder, &path).await {
                Ok(theirs) => {
                    let same = theirs == bytes;
                    if !same {
                        fetched_early.insert(path.clone(), theirs);
                    }
                    same
                }
                Err(e) => {
                    report.warning = Some(format!("{path}: {e:#}"));
                    incomplete = true;
                    continue;
                }
            }
        };
        if same {
            new_base.insert(path.clone(), CloudFileState { sha: lf.sha.clone(), size: lf.size, mtime: lf.mtime, rev: r.rev.clone(), etag: r.etag.clone() });
        } else if prefer_remote_initially(&path) {
            trash(&root, &path, &stamp)?;
            plan.downloads.push(path);
        } else {
            plan.conflicts.push(path);
        }
    }

    // ---- conflicts: keep our version as a copy, take theirs
    let mut expect: BTreeMap<String, Option<(u64, i64)>> = BTreeMap::new();
    for path in &plan.downloads {
        expect.insert(path.clone(), local.get(path).map(|f| (f.size, f.mtime)));
    }
    for path in std::mem::take(&mut plan.conflicts) {
        let lf = &local[&path];
        if stat(&root.join(&path)) != Some((lf.size, lf.mtime)) {
            incomplete = true;
            continue;
        }
        let copy = conflict_name(&root, &path, &device);
        std::fs::rename(root.join(&path), root.join(&copy)).with_context(|| format!("无法保存冲突副本：{copy}"))?;
        report.conflicts.push(copy.clone());
        plan.uploads.push(copy);
        plan.downloads.push(path.clone());
        expect.insert(path, None);
    }
    // Trashed for prefer_remote_initially: the path is gone locally now.
    for path in &plan.downloads {
        if !root.join(path).exists() {
            expect.insert(path.clone(), None);
        }
    }

    // ---- downloads
    if !plan.downloads.is_empty() {
        phase(app, "downloading");
    }
    let to_fetch: Vec<String> = plan.downloads.iter().filter(|p| !fetched_early.contains_key(*p)).cloned().collect();
    let mut fetched: Vec<(String, Result<Vec<u8>>)> = futures::stream::iter(to_fetch)
        .map(|path| {
            let token = token.clone();
            let folder = folder.clone();
            async move {
                let r = cloud::download(provider, &token, &folder, &path).await;
                (path, r)
            }
        })
        .buffer_unordered(4)
        .collect()
        .await;
    fetched.extend(fetched_early.into_iter().filter(|(p, _)| plan.downloads.contains(p)).map(|(p, b)| (p, Ok(b))));
    for (path, bytes) in fetched {
        let bytes = match bytes {
            Ok(b) => b,
            Err(e) => {
                report.warning = Some(format!("{path}: {e:#}"));
                incomplete = true;
                continue;
            }
        };
        let r = &remote[&path];
        if provider == cloud::Provider::Dropbox && !r.hash.is_empty() && cloud::dropbox_hash(&bytes) != r.hash {
            report.warning = Some(format!("{path}: 下载内容校验失败"));
            incomplete = true;
            continue;
        }
        let full = root.join(&path);
        if stat(&full) != expect.get(&path).cloned().flatten() {
            incomplete = true; // changed locally meanwhile
            continue;
        }
        if let Some(parent) = full.parent() {
            std::fs::create_dir_all(parent)?;
        }
        // The version that is about to be replaced is kept where deleted files go. A file
        // that cannot be put aside is not overwritten.
        let replaced = full.is_file();
        if replaced {
            if let Err(e) = trash(&root, &path, &stamp) {
                report.warning = Some(format!("{path}: 无法备份旧版本，这次没有覆盖它（{e:#}）"));
                incomplete = true;
                continue;
            }
        }
        if let Err(e) = write_atomic(&full, &bytes) {
            if replaced {
                let _ = std::fs::rename(trash_path(&root, &path, &stamp), &full);
            }
            return Err(e);
        }
        if let Some((size, mtime)) = stat(&full) {
            new_base.insert(path.clone(), CloudFileState { sha: blob_sha(&bytes), size, mtime, rev: r.rev.clone(), etag: r.etag.clone() });
            report.downloaded += 1;
        }
    }
    for path in &plan.del_local {
        let lf = local.get(path);
        if stat(&root.join(path)) != lf.map(|f| (f.size, f.mtime)) {
            incomplete = true;
            continue;
        }
        if lf.is_some() {
            trash(&root, path, &stamp)?;
        }
        new_base.remove(path);
        report.deleted_local += 1;
    }
    state.files = new_base.clone();
    state.pdfs = pdfs;
    save_cloud_state(&state_path, &state)?;

    // ---- uploads and remote deletions
    if !plan.uploads.is_empty() || !plan.del_remote.is_empty() {
        phase(app, "uploading");
    }
    let mut stopped: Option<String> = None;
    for path in &plan.uploads {
        if stopped.is_some() {
            report.pending += 1;
            continue;
        }
        let full = root.join(path);
        let Ok(bytes) = std::fs::read(&full) else { continue };
        let Some((size, mtime)) = stat(&full) else { continue };
        let sha = blob_sha(&bytes);
        // Overwrite only the version we saw; a new file must not exist yet.
        let how = match remote.get(path) {
            Some(r) => Expect::Version(r.etag.clone()),
            None => Expect::New,
        };
        match cloud::upload(provider, &token, &folder, path, bytes, how).await {
            Ok(e) => {
                new_base.insert(path.clone(), CloudFileState { sha, size, mtime, rev: e.rev, etag: e.etag });
                report.uploaded += 1;
            }
            Err(e) if cloud::is_conflict(&e) => {
                // Changed on another computer just now; the next run sorts it out.
                incomplete = true;
            }
            Err(e) if e.downcast_ref::<cloud::CloudError>().map(|c| c.is_rate_limit()).unwrap_or(false) => {
                report.pending += 1;
                report.warning = Some(format!("{e:#}"));
                stopped = Some(path.clone());
            }
            Err(e) => {
                state.files = new_base;
                save_cloud_state(&state_path, &state)?;
                return Err(e.context(format!("上传失败：{path}")));
            }
        }
    }
    for path in &plan.del_remote {
        if stopped.is_some() {
            report.pending += 1;
            continue;
        }
        let etag = remote.get(path).map(|r| r.etag.clone()).unwrap_or_default();
        match cloud::delete(provider, &token, &folder, path, &etag).await {
            Ok(()) => {
                new_base.remove(path);
                report.deleted_remote += 1;
            }
            Err(e) if cloud::is_conflict(&e) => incomplete = true,
            Err(e) => {
                state.files = new_base;
                save_cloud_state(&state_path, &state)?;
                return Err(e.context(format!("删除网盘上的文件失败：{path}")));
            }
        }
    }
    if incomplete && report.warning.is_none() {
        report.warning = Some("有文件在同步过程中被改动，下次同步时会继续。".into());
    }
    state.files = new_base;
    state.last_sync = Some(chrono::Local::now().to_rfc3339());
    save_cloud_state(&state_path, &state)?;
    report.commit = provider.id().to_string();
    Ok(report)
}

// ---------------------------------------------------------------- runtime

#[derive(Serialize, Clone, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    /// "off" | "idle" | "syncing" | "error"
    pub state: String,
    /// "checking" | "downloading" | "uploading" while syncing.
    pub phase: Option<String>,
    pub last_sync: Option<String>,
    pub report: Option<SyncReport>,
    pub error: Option<String>,
    /// The last run left deletions for the user to decide (cloud sync).
    pub waiting: Option<SyncWaiting>,
}

struct Runtime {
    app: OnceLock<AppHandle>,
    status: Mutex<SyncStatus>,
    running: AtomicBool,
    dirty: AtomicBool,
    last_change: Mutex<Option<Instant>>,
    next_due: Mutex<Option<Instant>>,
    /// The user's answer to a waiting run, for the run that is going on.
    decision: Mutex<Option<Decision>>,
}

fn rt() -> &'static Runtime {
    static RT: OnceLock<Runtime> = OnceLock::new();
    RT.get_or_init(|| Runtime {
        app: OnceLock::new(),
        status: Mutex::new(SyncStatus {
            state: "off".into(),
            ..Default::default()
        }),
        running: AtomicBool::new(false),
        dirty: AtomicBool::new(false),
        last_change: Mutex::new(None),
        next_due: Mutex::new(None),
        decision: Mutex::new(None),
    })
}

fn configured(cfg: &Config) -> bool {
    if cfg.data_dir.is_none() {
        return false;
    }
    if cfg.cloud.cloud_provider().is_some() {
        return cfg.cloud.ready();
    }
    cfg.github.connected && !cfg.github.repo.is_empty()
}

fn emit() {
    if let Some(app) = rt().app.get() {
        let s = rt().status.lock().unwrap().clone();
        let _ = app.emit("sync-status", s);
    }
}

fn update(f: impl FnOnce(&mut SyncStatus)) {
    f(&mut rt().status.lock().unwrap());
    emit();
}

fn phase(_app: &AppHandle, name: &str) {
    update(|s| s.phase = Some(name.to_string()));
}

fn last_sync_from_disk(st: &AppState, cfg: &Config) -> Option<String> {
    let root = PathBuf::from(cfg.data_dir.as_ref()?);
    if let Some(p) = cfg.cloud.cloud_provider() {
        return load_cloud_state(&cloud_state_file(st, &root, p, &cfg.cloud.folder)).last_sync;
    }
    let branch = if cfg.github.branch.is_empty() { "main" } else { &cfg.github.branch };
    load_state(&state_file(st, &root, &cfg.github.repo, branch)).last_sync
}

/// Re-derive the idle/off state after settings change.
pub fn refresh_status(cfg: &Config) {
    let on = configured(cfg);
    let last = rt()
        .app
        .get()
        .and_then(|app| on.then(|| last_sync_from_disk(&app.state::<AppState>(), cfg)).flatten());
    update(|s| {
        if !on {
            *s = SyncStatus {
                state: "off".into(),
                ..Default::default()
            };
        } else if s.state == "off" || s.state == "error" {
            s.state = "idle".into();
            s.error = None;
            s.report = None;
            s.waiting = None;
            s.last_sync = last;
        }
    });
}

/// Called by the file watcher for every change in the data folder.
pub fn mark_dirty() {
    rt().dirty.store(true, Ordering::SeqCst);
    *rt().last_change.lock().unwrap() = Some(Instant::now());
}

/// Ask the background loop to sync within a few seconds.
pub fn request_soon(_app: &AppHandle) {
    *rt().next_due.lock().unwrap() = Some(Instant::now());
}

/// One run at a time. `decision` is the user's answer to a waiting run, if this run was
/// started by it (`sync_resolve`); it counts for this run only.
async fn run_guarded(app: &AppHandle, decision: Option<Decision>) -> Result<SyncReport> {
    let r = rt();
    if r.running.swap(true, Ordering::SeqCst) {
        bail!("正在同步中");
    }
    *r.decision.lock().unwrap() = decision;
    r.dirty.store(false, Ordering::SeqCst);
    update(|s| {
        s.state = "syncing".into();
        s.phase = Some("checking".into());
    });
    let mut res = run_once(app).await;
    if matches!(&res, Err(e) if e.downcast_ref::<RefMoved>().is_some()) {
        res = run_once(app).await;
    }
    *r.decision.lock().unwrap() = None;
    let cfg = app.state::<AppState>().config_snapshot();
    let interval = Duration::from_secs(u64::from(cfg.github.interval_min.max(1)) * 60);
    let next = match &res {
        Ok(rep) if rep.pending > 0 => interval.min(Duration::from_secs(600)),
        Ok(_) => interval,
        Err(e) => {
            let wait = e
                .downcast_ref::<ApiError>()
                .and_then(|a| a.retry_after)
                .or_else(|| e.downcast_ref::<crate::cloud::CloudError>().and_then(|c| c.retry_after))
                .map(|s| Duration::from_secs(s.max(60)))
                .unwrap_or(Duration::from_secs(300));
            wait.min(interval.max(Duration::from_secs(300)))
        }
    };
    *r.next_due.lock().unwrap() = Some(Instant::now() + next);
    match &res {
        Ok(rep) => update(|s| {
            s.state = "idle".into();
            s.phase = None;
            s.error = None;
            s.last_sync = Some(chrono::Local::now().to_rfc3339());
            s.report = Some(rep.clone());
            s.waiting = rep.waiting.clone();
        }),
        Err(e) => {
            let msg = format!("{e:#}");
            crate::klog!("sync failed: {msg}");
            let waiting = e
                .downcast_ref::<RemoteEmpty>()
                .map(|r| SyncWaiting { reason: "empty".into(), delete_local: r.files, delete_remote: 0 });
            update(|s| {
                s.state = "error".into();
                s.phase = None;
                s.error = Some(msg);
                s.waiting = waiting;
            });
        }
    }
    r.running.store(false, Ordering::SeqCst);
    res
}

/// Start the background loop (called once at app start).
pub fn start(app: AppHandle) {
    let _ = rt().app.set(app.clone());
    refresh_status(&app.state::<AppState>().config_snapshot());
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(4));
        let auto = app.state::<AppState>().config_snapshot().github.auto_sync;
        if auto {
            *rt().next_due.lock().unwrap() = Some(Instant::now());
        }
        loop {
            std::thread::sleep(Duration::from_secs(5));
            let cfg = app.state::<AppState>().config_snapshot();
            if !configured(&cfg) || rt().running.load(Ordering::SeqCst) {
                continue;
            }
            let now = Instant::now();
            let due = rt().next_due.lock().unwrap().map(|d| now >= d).unwrap_or(false);
            if !cfg.github.auto_sync {
                // Only explicit requests (e.g. right after choosing a repo).
                if due {
                    *rt().next_due.lock().unwrap() = None;
                    let _ = tauri::async_runtime::block_on(run_guarded(&app, None));
                    *rt().next_due.lock().unwrap() = None;
                }
                continue;
            }
            let quiet = rt()
                .last_change
                .lock()
                .unwrap()
                .map(|t| now.duration_since(t) >= Duration::from_secs(30))
                .unwrap_or(false);
            let in_error = rt().status.lock().unwrap().state == "error";
            let dirty_due = rt().dirty.load(Ordering::SeqCst) && quiet && !in_error;
            if due || dirty_due {
                let _ = tauri::async_runtime::block_on(run_guarded(&app, None));
            }
        }
    });
}

// ---------------------------------------------------------------- one file on request

/// One file of the data folder straight from the sync remote, for the files this device leaves
/// out of sync (the iPhone skips PDFs): `None` when sync isn't set up or the remote doesn't have
/// the file. Nothing is recorded in the sync state, and nothing needs to be: a path that is left
/// out stays left out whether or not the file is here (never uploaded, never deleted), and a path
/// that does sync is found to be the same on both sides at the next run.
pub async fn fetch_remote_file(app: &AppHandle, rel: &str) -> Result<Option<Vec<u8>>> {
    let st = app.state::<AppState>();
    let cfg = st.config_snapshot();
    if !configured(&cfg) {
        return Ok(None);
    }
    crate::license::require_pro(&st)?;
    if let Some(p) = cfg.cloud.cloud_provider().and_then(crate::cloud::Provider::parse) {
        let folder = crate::cloud::clean_folder(&cfg.cloud.folder);
        let client = crate::cloud::client_id(&cfg.cloud, p)?;
        let token = crate::cloud::access_token(p, &client).await?;
        return match crate::cloud::download(p, &token, &folder, rel).await {
            Ok(bytes) => Ok(Some(bytes)),
            Err(e) if crate::cloud::is_not_found(&e) => Ok(None),
            Err(e) => Err(e),
        };
    }
    let repo = cfg.github.repo.clone();
    let branch = if cfg.github.branch.is_empty() { "main".to_string() } else { cfg.github.branch.clone() };
    let token = github::token()?;
    let Some((dir, name)) = rel.rsplit_once('/') else { return Ok(None) };
    // The folder's listing gives the file's blob id; the blob then comes the way sync downloads
    // it (the contents API itself only carries files up to 1 MB).
    let dir: String = dir.split('/').map(|s| urlencoding::encode(s).into_owned()).collect::<Vec<_>>().join("/");
    let listing = match github::get_json(&format!("/repos/{repo}/contents/{dir}?ref={}", urlencoding::encode(&branch)), &token).await {
        Ok(v) => v,
        // No such folder in the repository.
        Err(e) if github::status_of(&e) == Some(404) => return Ok(None),
        Err(e) => return Err(e),
    };
    let mut found: Option<(String, u64)> = None;
    for e in listing.as_array().into_iter().flatten() {
        if e["type"].as_str() == Some("file") && e["name"].as_str() == Some(name) {
            if let Some(sha) = e["sha"].as_str() {
                found = Some((sha.to_string(), e["size"].as_u64().unwrap_or(0)));
            }
            break;
        }
    }
    let Some((sha, size)) = found else { return Ok(None) };
    if size > MAX_FILE {
        bail!("{rel}: 文件太大（超过 95 MB），无法从 GitHub 下载");
    }
    let bytes = github::get_raw(&format!("/repos/{repo}/git/blobs/{sha}"), &token).await?;
    if blob_sha(&bytes) != sha {
        bail!("{rel}: 下载内容校验失败");
    }
    Ok(Some(bytes))
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub async fn sync_now(app: AppHandle) -> Result<SyncStatus, String> {
    run_guarded(&app, None).await.map_err(|e| format!("{e:#}"))?;
    Ok(rt().status.lock().unwrap().clone())
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ResolveInput {
    /// "delete" or "keep".
    pub choice: String,
    /// The numbers the user saw (`SyncWaiting`); "delete" is a yes to these and no more.
    pub delete_local: usize,
    pub delete_remote: usize,
}

/// The user's answer to a waiting run (`SyncStatus::waiting`), followed by a run at once:
/// "delete" makes the deletions that were shown; "keep" deletes nothing anywhere — what was
/// synced is forgotten, both sides are compared afresh and each gets the files it lacks.
#[tauri::command]
pub async fn sync_resolve(app: AppHandle, input: ResolveInput) -> Result<SyncStatus, String> {
    let decision = match input.choice.as_str() {
        "delete" => Decision::Delete { local: input.delete_local, remote: input.delete_remote },
        "keep" => Decision::Keep,
        other => return Err(format!("未知的选择：{other}")),
    };
    run_guarded(&app, Some(decision)).await.map_err(|e| format!("{e:#}"))?;
    Ok(rt().status.lock().unwrap().clone())
}

#[tauri::command]
pub fn sync_status() -> SyncStatus {
    rt().status.lock().unwrap().clone()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_blob_sha_matches_git() {
        // `printf 'hello\n' | git hash-object --stdin`
        assert_eq!(blob_sha(b"hello\n"), "ce013625030ba8dba906f756967f9e9ca394464a");
        assert_eq!(blob_sha(b""), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
    }

    #[test]
    fn ignore_rules() {
        assert!(!ignored("journal/2026/10/2026-10-11.md", true));
        assert!(!ignored(".kero/briefs/2026-10-11.md", true));
        assert!(!ignored(".gitattributes", true));
        assert!(!ignored("AGENTS.md", true));
        assert!(ignored(".kero/trash/x/notes.md", true));
        assert!(ignored(".DS_Store", true));
        assert!(ignored("journal/.DS_Store", true));
        assert!(ignored(".git/config", true));
        assert!(ignored("journal/2026/10/.2026-10-11.md.kero-tmp", true));
        assert!(ignored("library/~$draft.docx", true));
        assert!(!ignored("library/p-1/paper.pdf", true));
        assert!(ignored("library/p-1/paper.pdf", false));
        assert!(ignored("submissions/s-1/files/v1.pdf", false));
        assert!(!ignored("submissions/s-1.md", false));
        assert!(ignored_dir(".kero/trash"));
        assert!(!ignored_dir(".kero"));
        assert!(!ignored_dir(".kero/briefs"));
        assert!(ignored_dir(".git"));
    }

    #[test]
    fn conflict_copy_keeps_journal_date() {
        let root = std::env::temp_dir();
        let c = conflict_name(&root, "journal/2026/10/2026-10-11.md", "Ming's MacBook");
        assert!(c.starts_with("journal/2026/10/2026-10-11 (conflict Mings MacBook "));
        assert!(c.ends_with(").md"));
        assert!(matches!(
            crate::vault::classify(&c),
            Some(crate::vault::DocKind::JournalConflict(_))
        ));
        let n = conflict_name(&root, "README", "pc");
        assert!(n.starts_with("README (conflict pc "));
    }

    fn lf(sha: &str) -> LocalFile {
        LocalFile {
            sha: sha.into(),
            size: 1,
            mtime: 1,
        }
    }
    fn rf(sha: &str) -> RemoteFile {
        RemoteFile { sha: sha.into(), size: 1 }
    }
    fn bf(sha: &str) -> FileState {
        FileState {
            sha: sha.into(),
            size: 1,
            mtime: 1,
        }
    }

    #[test]
    fn three_way_plan() {
        let mut local = BTreeMap::new();
        let mut remote = BTreeMap::new();
        let mut base = BTreeMap::new();
        // unchanged
        local.insert("a.md".to_string(), lf("1"));
        remote.insert("a.md".to_string(), rf("1"));
        base.insert("a.md".to_string(), bf("1"));
        // remote edit
        local.insert("b.md".to_string(), lf("1"));
        remote.insert("b.md".to_string(), rf("2"));
        base.insert("b.md".to_string(), bf("1"));
        // local edit
        local.insert("c.md".to_string(), lf("2"));
        remote.insert("c.md".to_string(), rf("1"));
        base.insert("c.md".to_string(), bf("1"));
        // both edited
        local.insert("d.md".to_string(), lf("2"));
        remote.insert("d.md".to_string(), rf("3"));
        base.insert("d.md".to_string(), bf("1"));
        // deleted remotely
        local.insert("e.md".to_string(), lf("1"));
        base.insert("e.md".to_string(), bf("1"));
        // deleted locally
        remote.insert("f.md".to_string(), rf("1"));
        base.insert("f.md".to_string(), bf("1"));
        // new on both sides with different content, first sync
        local.insert("templates/daily.md".to_string(), lf("x"));
        remote.insert("templates/daily.md".to_string(), rf("y"));
        // new local / new remote
        local.insert("g.md".to_string(), lf("9"));
        remote.insert("h.md".to_string(), rf("8"));
        // ignored
        local.insert("library/p/paper.pdf".to_string(), lf("p"));
        base.insert("library/p/paper.pdf".to_string(), bf("p"));

        let mut nb = base.clone();
        let p = plan(&local, &remote, &base, &HashSet::new(), false, &mut nb);
        assert_eq!(p.downloads, vec!["b.md", "h.md"]);
        assert_eq!(p.uploads, vec!["c.md", "g.md"]);
        assert_eq!(p.conflicts, vec!["d.md"]);
        assert_eq!(p.del_local, vec!["e.md"]);
        assert_eq!(p.del_remote, vec!["f.md"]);
        assert_eq!(p.adopt, vec!["templates/daily.md"]);
        assert!(nb.contains_key("a.md"));
        // Not synced while PDFs are off: never deleted remotely.
        assert!(!p.del_remote.contains(&"library/p/paper.pdf".to_string()));
    }

    #[test]
    fn cloud_three_way_plan() {
        use crate::cloud::RemoteEntry;
        let l = |sha: &str| LocalFile { sha: sha.into(), size: 1, mtime: 1 };
        let r = |rev: &str| RemoteEntry { rev: rev.into(), etag: rev.into(), size: 1, hash: String::new() };
        let b = |sha: &str, rev: &str| CloudFileState { sha: sha.into(), size: 1, mtime: 1, rev: rev.into(), etag: rev.into() };
        let (mut local, mut remote, mut base) = (BTreeMap::new(), BTreeMap::new(), BTreeMap::new());
        let k = |s: &str| s.to_string();
        // unchanged · edited here · edited there · edited on both sides
        for (name, ls, rr) in [("a.md", "1", "r1"), ("b.md", "2", "r1"), ("c.md", "1", "r2"), ("d.md", "2", "r2")] {
            local.insert(k(name), l(ls));
            remote.insert(k(name), r(rr));
            base.insert(k(name), b("1", "r1"));
        }
        // deleted there (unchanged here) · deleted here (unchanged there)
        local.insert(k("e.md"), l("1"));
        base.insert(k("e.md"), b("1", "r1"));
        remote.insert(k("f.md"), r("r1"));
        base.insert(k("f.md"), b("1", "r1"));
        // new here · new there · new on both sides
        local.insert(k("g.md"), l("1"));
        remote.insert(k("h.md"), r("r1"));
        local.insert(k("i.md"), l("1"));
        remote.insert(k("i.md"), r("r1"));
        let mut nb = base.clone();
        let p = plan_cloud(&local, &remote, &base, &HashSet::new(), true, &mut nb);
        assert_eq!(p.uploads, vec!["b.md", "g.md"]);
        assert_eq!(p.downloads, vec!["c.md", "h.md"]);
        assert_eq!(p.conflicts, vec!["d.md"]);
        assert_eq!(p.del_local, vec!["e.md"]);
        assert_eq!(p.del_remote, vec!["f.md"]);
        assert_eq!(p.check, vec!["i.md"]);
    }

    #[test]
    fn an_empty_listing_is_not_believed() {
        let b = || CloudFileState { sha: "1".into(), size: 1, mtime: 1, rev: "r".into(), etag: "e".into() };
        let base: BTreeMap<String, CloudFileState> = (0..6).map(|i| (format!("f{i}.md"), b())).collect();
        let mut remote: BTreeMap<String, u8> = BTreeMap::new();
        assert!(lost_everything(&base, &remote));
        // Other files only: still nothing of what was synced.
        remote.insert("new.md".into(), 0);
        assert!(lost_everything(&base, &remote));
        // One known file is enough: deletions on the other side are followed (up to the cap).
        remote.insert("f3.md".into(), 0);
        assert!(!lost_everything(&base, &remote));
        // A first sync, or next to nothing synced yet: nothing to protect.
        let few: BTreeMap<String, CloudFileState> = base.into_iter().take(4).collect();
        assert!(!lost_everything(&few, &BTreeMap::<String, u8>::new()));
        assert!(!lost_everything(&BTreeMap::new(), &BTreeMap::<String, u8>::new()));
    }

    #[test]
    fn many_deletions_need_a_yes() {
        assert_eq!(deletion_cap(0), 20);
        assert_eq!(deletion_cap(150), 20);
        assert_eq!(deletion_cap(3000), 300);
        assert!(!too_many_deletions(20, 0, 50));
        assert!(too_many_deletions(21, 0, 50));
        assert!(too_many_deletions(0, 21, 50));
        // Each side is counted by itself.
        assert!(!too_many_deletions(20, 20, 50));
        assert!(!too_many_deletions(300, 0, 3000));
        assert!(too_many_deletions(301, 2, 3000));
    }

    #[test]
    fn a_plan_with_many_deletions_is_counted() {
        use crate::cloud::RemoteEntry;
        let k = |i: usize| format!("notes/n{i:03}.md");
        let mut local = BTreeMap::new();
        let mut remote = BTreeMap::new();
        let mut base = BTreeMap::new();
        for i in 0..60 {
            base.insert(k(i), CloudFileState { sha: "1".into(), size: 1, mtime: 1, rev: "r1".into(), etag: "r1".into() });
            // 0..25 are gone in the cloud, 25..30 are gone here, the rest is on both sides.
            if i >= 25 {
                remote.insert(k(i), RemoteEntry { rev: "r1".into(), etag: "r1".into(), size: 1, hash: String::new() });
            }
            if !(25..30).contains(&i) {
                local.insert(k(i), LocalFile { sha: "1".into(), size: 1, mtime: 1 });
            }
        }
        let mut nb = base.clone();
        let p = plan_cloud(&local, &remote, &base, &HashSet::new(), true, &mut nb);
        assert_eq!((p.del_local.len(), p.del_remote.len()), (25, 5));
        assert!(too_many_deletions(p.del_local.len(), p.del_remote.len(), base.len()));
        assert!(!lost_everything(&base, &remote));
        // Left alone, the files stay in the base: the next run finds the same deletions.
        assert_eq!(nb.len(), 60);
    }

    #[test]
    fn replaced_files_go_to_the_trash_folder() {
        let root = std::env::temp_dir().join(format!("kero-sync-backup-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("journal")).unwrap();
        std::fs::write(root.join("journal/a.md"), "old").unwrap();
        trash(&root, "journal/a.md", "20261206-101500").unwrap();
        let kept = trash_path(&root, "journal/a.md", "20261206-101500");
        assert!(kept.ends_with(".kero/trash/sync-20261206-101500/journal/a.md"));
        assert_eq!(std::fs::read_to_string(&kept).unwrap(), "old");
        assert!(!root.join("journal/a.md").exists());
        // The trash folder itself never syncs.
        assert!(ignored(".kero/trash/sync-20261206-101500/journal/a.md", true));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn local_scan_hashes_and_skips() {
        let root = std::env::temp_dir().join(format!("kero-sync-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("journal/2026/10")).unwrap();
        std::fs::create_dir_all(root.join(".kero/trash/old")).unwrap();
        std::fs::write(root.join("journal/2026/10/2026-10-11.md"), "hello\n").unwrap();
        std::fs::write(root.join(".kero/trash/old/x.md"), "gone").unwrap();
        std::fs::write(root.join(".DS_Store"), "junk").unwrap();
        let (files, skipped) = scan_local(&root, &BTreeMap::new(), true, MAX_FILE);
        assert!(skipped.is_empty());
        assert_eq!(files.len(), 1);
        assert_eq!(
            files["journal/2026/10/2026-10-11.md"].sha,
            "ce013625030ba8dba906f756967f9e9ca394464a"
        );
        let _ = std::fs::remove_dir_all(&root);
    }
}
