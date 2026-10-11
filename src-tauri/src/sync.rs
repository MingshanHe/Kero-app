//! Two-way sync of the data folder with a GitHub repository, done through
//! the Git Data API (no git binary, no `.git` folder in the data folder).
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
        if size > MAX_FILE {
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

/// Move a file into `.kero/trash/sync-<time>/` instead of deleting it.
fn trash(root: &Path, rel: &str, stamp: &str) -> Result<()> {
    let src = root.join(rel);
    let dst = root.join(".kero").join("trash").join(format!("sync-{stamp}")).join(rel);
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
    let gh = cfg.github.clone();
    let root = st.require_root()?;
    if !gh.connected || gh.repo.is_empty() {
        bail!("尚未设置 GitHub 仓库");
    }
    let token = github::token()?;
    let repo = gh.repo.clone();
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
        tauri::async_runtime::spawn_blocking(move || scan_local(&root, &base, pdfs))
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
}

struct Runtime {
    app: OnceLock<AppHandle>,
    status: Mutex<SyncStatus>,
    running: AtomicBool,
    dirty: AtomicBool,
    last_change: Mutex<Option<Instant>>,
    next_due: Mutex<Option<Instant>>,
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
    })
}

fn configured(cfg: &Config) -> bool {
    cfg.github.connected && !cfg.github.repo.is_empty() && cfg.data_dir.is_some()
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

async fn run_guarded(app: &AppHandle) -> Result<SyncReport> {
    let r = rt();
    if r.running.swap(true, Ordering::SeqCst) {
        bail!("正在同步中");
    }
    r.dirty.store(false, Ordering::SeqCst);
    update(|s| {
        s.state = "syncing".into();
        s.phase = Some("checking".into());
    });
    let mut res = run_once(app).await;
    if matches!(&res, Err(e) if e.downcast_ref::<RefMoved>().is_some()) {
        res = run_once(app).await;
    }
    let cfg = app.state::<AppState>().config_snapshot();
    let interval = Duration::from_secs(u64::from(cfg.github.interval_min.max(1)) * 60);
    let next = match &res {
        Ok(rep) if rep.pending > 0 => interval.min(Duration::from_secs(600)),
        Ok(_) => interval,
        Err(e) => {
            let wait = e
                .downcast_ref::<ApiError>()
                .and_then(|a| a.retry_after)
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
        }),
        Err(e) => {
            let msg = format!("{e:#}");
            eprintln!("[kero] sync failed: {msg}");
            update(|s| {
                s.state = "error".into();
                s.phase = None;
                s.error = Some(msg);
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
                    let _ = tauri::async_runtime::block_on(run_guarded(&app));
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
                let _ = tauri::async_runtime::block_on(run_guarded(&app));
            }
        }
    });
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub async fn sync_now(app: AppHandle) -> Result<SyncStatus, String> {
    run_guarded(&app).await.map_err(|e| format!("{e:#}"))?;
    Ok(rt().status.lock().unwrap().clone())
}

#[tauri::command]
pub fn sync_status() -> SyncStatus {
    rt().status.lock().unwrap().clone()
}

// ---------------------------------------------------------------- AGENTS.md

const AGENTS_MD: &str = r#"# Kero data folder

This repository is the data folder of **Kero**, a desktop app for managing research work. Everything is plain files, kept in sync by the Kero app on the owner's computers; Kero re-indexes changes automatically. Agents (ChatGPT / dots, Codex, …) may read these files. When editing, follow the conventions below so Kero can still read them.

## Layout

| Path | Content |
|---|---|
| `journal/YYYY/MM/YYYY-MM-DD.md` | Daily reports (Markdown). Sections follow `templates/daily.md`. |
| `weekly/YYYY/YYYY-Www.md` | Weekly reports, ISO week (e.g. `weekly/2026/2026-W41.md`). |
| `templates/daily.md`, `templates/weekly.md` | Templates with `{{date}}`, `{{weekday}}`, `{{week}}`, `{{start}}`, `{{end}}` placeholders. |
| `library/<id>/meta.json` | Paper metadata: `title`, `authors`, `year`, `venue`, `doi`, `arxiv`, `abstract`, `tags`, `collections`, `status` (`unread` / `reading` / `read`), `favorite`, `pdf`. |
| `library/<id>/notes.md` | Reading notes for the paper. |
| `library/<id>/annotations.json` | PDF highlights and comments. |
| `library/collections.json` | Paper collections. |
| `projects/<pid>/project.json` | A task board: `name`, `columns` (`id`, `name`). |
| `projects/<pid>/cards/<cid>.md` | A task card. |
| `submissions/<id>.md` | A paper submission (status, venue, deadline, reviews…); files in `submissions/<id>/files/`. |
| `.kero/briefs/YYYY-MM-DD.md` | Daily AI briefings. |

## Record files (task cards, submissions)

A front-matter block between `---` lines with one `key: <JSON value>` per line, then a Markdown body:

```
---
title: "Write the related-work section"
column: "todo"
order: 3000
due: "2026-10-20"
labels: []
papers: []
createdAt: "2026-10-11T09:00:00.000Z"
updatedAt: "2026-10-11T09:00:00.000Z"
---

Notes in Markdown.
```

- Every value must be valid JSON (strings in double quotes).
- `column` is one of the column ids in the board's `project.json`.
- IDs (`<id>`, `<pid>`, `<cid>`) use lowercase letters, digits and dashes. Don't rename existing files.
- Submission `status`: `drafting`, `submitted`, `under_review`, `major_revision`, `minor_revision`, `accepted`, `rejected`, `withdrawn`.

## Etiquette

- Prefer adding to a daily report over rewriting it; never delete the owner's text.
- Dates are `YYYY-MM-DD` in the owner's local time.
- Files named `… (conflict <device> <time>).md` are copies Kero kept when two computers changed the same file.
"#;

/// Write AGENTS.md at the root of the data folder if it is missing.
pub fn ensure_agents_md(root: &Path) -> Result<()> {
    let p = root.join("AGENTS.md");
    if !p.exists() {
        write_atomic(&p, AGENTS_MD.as_bytes())?;
    }
    Ok(())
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
    fn local_scan_hashes_and_skips() {
        let root = std::env::temp_dir().join(format!("kero-sync-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("journal/2026/10")).unwrap();
        std::fs::create_dir_all(root.join(".kero/trash/old")).unwrap();
        std::fs::write(root.join("journal/2026/10/2026-10-11.md"), "hello\n").unwrap();
        std::fs::write(root.join(".kero/trash/old/x.md"), "gone").unwrap();
        std::fs::write(root.join(".DS_Store"), "junk").unwrap();
        let (files, skipped) = scan_local(&root, &BTreeMap::new(), true);
        assert!(skipped.is_empty());
        assert_eq!(files.len(), 1);
        assert_eq!(
            files["journal/2026/10/2026-10-11.md"].sha,
            "ce013625030ba8dba906f756967f9e9ca394464a"
        );
        let _ = std::fs::remove_dir_all(&root);
    }
}
