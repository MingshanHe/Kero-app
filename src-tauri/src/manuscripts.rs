//! "My papers" (v0.17): a project's own manuscripts and their versions.
//!
//! ```text
//! projects/<pid>/manuscripts/<mid>.md               info and the version list (a record, see records.rs)
//! projects/<pid>/manuscripts/<mid>/v<N>/…           the version's files: PDF, sources (zip / .docx), supplements
//! projects/<pid>/manuscripts/<mid>/v<N>/review.json highlights and questions on that version (data_file)
//! ```
//!
//! Everything here is synced like the rest of the data folder. Files are copied in through a
//! temporary name (ignored by sync and the watcher) and renamed when complete, so a half-copied
//! PDF never reaches another computer. A LaTeX folder is stored as a zip snapshot without the
//! build artifacts (.aux, .log, .synctex.gz…).

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use crate::vault::is_paper_id;
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::io::{BufReader, BufWriter, Read, Write};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;
use tauri::{AppHandle, Manager};

/// Largest single file a version takes (GitHub sync skips files over 95 MB; the UI warns about those).
const MAX_FILE: u64 = 500 * 1024 * 1024;
/// A source folder snapshot: at most this many files / bytes before compression.
const MAX_SNAPSHOT_FILES: usize = 20_000;
const MAX_SNAPSHOT_BYTES: u64 = 800 * 1024 * 1024;
/// Files read out of a zip for the viewer.
const MAX_ENTRY: u64 = 60 * 1024 * 1024;
/// Source text handed to the comparison (all .tex / .bib files together).
const MAX_TEXTS: usize = 16 * 1024 * 1024;

/// "v1" … "v999" (the folder of version N).
pub fn is_version_dir(s: &str) -> bool {
    let Some(n) = s.strip_prefix('v') else { return false };
    !n.is_empty() && n.len() <= 3 && !n.starts_with('0') && n.chars().all(|c| c.is_ascii_digit())
}

fn manuscript_dir(root: &Path, pid: &str, mid: &str) -> Result<PathBuf> {
    if !is_paper_id(pid) || !is_paper_id(mid) {
        bail!("无效的论文：{pid}/{mid}");
    }
    Ok(root.join("projects").join(pid).join("manuscripts").join(mid))
}

fn version_dir(root: &Path, pid: &str, mid: &str, version: u32) -> Result<PathBuf> {
    if version == 0 || version > 999 {
        bail!("无效的版本号：{version}");
    }
    Ok(manuscript_dir(root, pid, mid)?.join(format!("v{version}")))
}

fn plain_name(name: &str) -> Result<()> {
    if name.is_empty() || name.contains('/') || name.contains('\\') || name.starts_with('.') || name.contains("..") {
        bail!("无效的文件名：{name}");
    }
    Ok(())
}

fn mtime_ms(meta: &std::fs::Metadata) -> i64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

// ---------------------------------------------------------------- names and filters

/// A file name that works on Windows, macOS and in the sync: no reserved characters, no
/// trailing dots / spaces, no device names, at most ~100 characters (the extension is kept).
pub fn safe_file_name(name: &str) -> String {
    let cleaned: String = name
        .chars()
        .map(|c| if c.is_control() || "<>:\"/\\|?*".contains(c) { '_' } else { c })
        .collect();
    let cleaned = cleaned.trim().trim_end_matches(['.', ' ']).trim_start_matches('.').to_string();
    let (stem, ext) = match cleaned.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() && !e.is_empty() && e.len() <= 12 => (s.to_string(), format!(".{e}")),
        _ => (cleaned.clone(), String::new()),
    };
    let mut stem: String = stem.chars().take(96).collect();
    let device = stem.split('.').next().unwrap_or("").to_ascii_uppercase();
    let reserved = ["CON", "PRN", "AUX", "NUL"].contains(&device.as_str())
        || ((device.starts_with("COM") || device.starts_with("LPT")) && device.len() == 4 && device.as_bytes()[3].is_ascii_digit());
    if reserved {
        stem = format!("_{stem}");
    }
    if stem.trim().is_empty() {
        stem = "file".into();
    }
    format!("{stem}{ext}")
}

/// A name not used yet in `dir`: "paper.pdf", "paper (2).pdf", … (compared without case, as on
/// Windows and macOS).
fn unique_name(dir: &Path, name: &str, taken: &[String]) -> String {
    let (stem, ext) = match name.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() => (s.to_string(), format!(".{e}")),
        _ => (name.to_string(), String::new()),
    };
    let used = |n: &str| dir.join(n).exists() || taken.iter().any(|t| t.eq_ignore_ascii_case(n));
    let mut candidate = name.to_string();
    let mut i = 2;
    while used(&candidate) {
        candidate = format!("{stem} ({i}){ext}");
        i += 1;
    }
    candidate
}

/// LaTeX / editor by-products left out of a source snapshot.
const BUILD_SUFFIXES: &[&str] = &[
    ".aux", ".log", ".out", ".toc", ".lof", ".lot", ".loa", ".blg", ".fls", ".fdb_latexmk", ".synctex", ".synctex.gz",
    ".synctex(busy)", ".synctex.gz(busy)", ".nav", ".snm", ".vrb", ".xdv", ".dvi", ".bcf", ".run.xml", ".idx", ".ilg",
    ".ind", ".glo", ".gls", ".glg", ".ist", ".acn", ".acr", ".alg", ".thm", ".spl", ".auxlock", ".figlist", ".makefile",
    ".pyg", ".kero-tmp", ".tmp", ".bak", ".swp", ".ds_store",
];

fn is_build_file(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.starts_with('.')
        || lower.starts_with("~$")
        || lower == "thumbs.db"
        || lower == "desktop.ini"
        || BUILD_SUFFIXES.iter().any(|s| lower.ends_with(s))
}

fn skip_dir(name: &str) -> bool {
    let lower = name.to_lowercase();
    lower.starts_with('.') || lower == "node_modules" || lower == "__macosx" || lower.starts_with("_minted") || lower == "svg-inkscape"
}

/// The files of a source folder that go into a snapshot (relative path with "/", absolute path).
fn snapshot_files(dir: &Path, leave_out: &[PathBuf]) -> Result<Vec<(String, PathBuf, u64, i64)>> {
    let mut out = Vec::new();
    let mut total = 0u64;
    let walker = walkdir::WalkDir::new(dir).follow_links(false).max_depth(16).into_iter().filter_entry(|e| {
        e.depth() == 0 || !(e.file_type().is_dir() && skip_dir(&e.file_name().to_string_lossy()))
    });
    for entry in walker {
        let Ok(entry) = entry else { continue };
        if !entry.file_type().is_file() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if is_build_file(&name) {
            continue;
        }
        let path = entry.path().to_path_buf();
        if let Ok(canon) = std::fs::canonicalize(&path) {
            if leave_out.contains(&canon) {
                continue;
            }
        }
        let Ok(meta) = entry.metadata() else { continue };
        let rel = crate::fsutil::rel_string(dir, &path).unwrap_or_else(|| name.clone());
        total += meta.len();
        out.push((rel, path, meta.len(), mtime_ms(&meta)));
        if out.len() > MAX_SNAPSHOT_FILES {
            bail!("文件夹里的文件太多（超过 {MAX_SNAPSHOT_FILES} 个），请选择论文的源文件文件夹");
        }
        if total > MAX_SNAPSHOT_BYTES {
            bail!("文件夹太大（超过 800 MB），请选择论文的源文件文件夹");
        }
    }
    out.sort_by(|a, b| a.0.cmp(&b.0));
    Ok(out)
}

// ---------------------------------------------------------------- hashing and copying

fn sha256_file(path: &Path) -> Result<String> {
    let mut f = BufReader::new(std::fs::File::open(path)?);
    let mut h = Sha256::new();
    let mut buf = vec![0u8; 1 << 20];
    loop {
        let n = f.read(&mut buf)?;
        if n == 0 {
            break;
        }
        h.update(&buf[..n]);
    }
    Ok(h.finalize().iter().map(|b| format!("{b:02x}")).collect())
}

/// Copy through a temporary file (ignored by sync), hashing on the way; returns (size, sha256).
fn copy_hashed(src: &Path, dst: &Path) -> Result<(u64, String)> {
    let tmp = dst.with_file_name(format!(
        ".{}.{}.kero-tmp",
        dst.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        std::process::id()
    ));
    let result = (|| -> Result<(u64, String)> {
        let mut input = BufReader::new(std::fs::File::open(src).with_context(|| format!("无法读取 {}", src.display()))?);
        let mut output = BufWriter::new(std::fs::File::create(&tmp)?);
        let mut h = Sha256::new();
        let mut buf = vec![0u8; 1 << 20];
        let mut size = 0u64;
        loop {
            let n = input.read(&mut buf)?;
            if n == 0 {
                break;
            }
            h.update(&buf[..n]);
            output.write_all(&buf[..n])?;
            size += n as u64;
        }
        output.flush()?;
        drop(output);
        Ok((size, h.finalize().iter().map(|b| format!("{b:02x}")).collect()))
    })();
    match result {
        Ok(v) => {
            crate::fsutil::rename_replace(&tmp, dst)?;
            Ok(v)
        }
        Err(e) => {
            let _ = std::fs::remove_file(&tmp);
            Err(e)
        }
    }
}

/// Already-compressed formats are stored as they are (faster, no gain from deflate).
fn stored_ext(rel: &str) -> bool {
    let lower = rel.to_lowercase();
    [".png", ".jpg", ".jpeg", ".pdf", ".zip", ".gz", ".mp4", ".mov", ".webp", ".heic", ".7z", ".docx", ".pptx", ".xlsx"]
        .iter()
        .any(|e| lower.ends_with(e))
}

/// Zip a source folder (without build artifacts) into `dst`; returns (size, sha256, files).
fn zip_folder(dir: &Path, dst: &Path, leave_out: &[PathBuf]) -> Result<(u64, String, usize)> {
    let files = snapshot_files(dir, leave_out)?;
    if files.is_empty() {
        bail!("文件夹里没有可以保存的文件：{}", dir.display());
    }
    let tmp = dst.with_file_name(format!(
        ".{}.{}.kero-tmp",
        dst.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default(),
        std::process::id()
    ));
    let result = (|| -> Result<()> {
        let out = BufWriter::new(std::fs::File::create(&tmp)?);
        let mut zip = zip::ZipWriter::new(out);
        for (rel, path, _, _) in &files {
            let method = if stored_ext(rel) { zip::CompressionMethod::Stored } else { zip::CompressionMethod::Deflated };
            let opts = zip::write::SimpleFileOptions::default().compression_method(method).large_file(true);
            zip.start_file(rel.as_str(), opts)?;
            let mut f = std::fs::File::open(path).with_context(|| format!("无法读取 {}", path.display()))?;
            std::io::copy(&mut f, &mut zip)?;
        }
        let mut w = zip.finish()?;
        w.flush()?;
        Ok(())
    })();
    if let Err(e) = result {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    let sha = sha256_file(&tmp)?;
    let size = std::fs::metadata(&tmp)?.len();
    crate::fsutil::rename_replace(&tmp, dst)?;
    Ok((size, sha, files.len()))
}

// ---------------------------------------------------------------- what a dropped file is

fn kind_of(path: &Path, is_dir: bool) -> &'static str {
    if is_dir {
        return "folder";
    }
    let ext = path.extension().and_then(|e| e.to_str()).unwrap_or("").to_lowercase();
    match ext.as_str() {
        "pdf" => "pdf",
        "tex" => "source",
        "docx" | "doc" | "odt" | "rtf" => "word",
        "zip" => {
            // A zip with .tex files in it is a LaTeX source (Overleaf's "Source" download).
            let has_tex = std::fs::File::open(path)
                .ok()
                .and_then(|f| zip::ZipArchive::new(BufReader::new(f)).ok())
                .map(|mut a| (0..a.len().min(5000)).any(|i| a.by_index(i).map(|e| e.name().to_lowercase().ends_with(".tex")).unwrap_or(false)))
                .unwrap_or(false);
            if has_tex {
                "source"
            } else {
                "zip"
            }
        }
        _ => "other",
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Inspected {
    pub path: String,
    pub name: String,
    pub is_dir: bool,
    /// File size, or the source files' total for a folder.
    pub size: u64,
    /// Files a folder snapshot would hold.
    pub files: usize,
    /// sha256 of a file ("" for folders), to notice the same PDF uploaded twice.
    pub sha256: String,
    /// pdf | source | word | zip | folder | other
    pub kind: String,
    /// Newest modification time (ms) of the file / the folder's source files.
    pub modified: i64,
}

fn inspect_one(path: &str) -> Result<Inspected> {
    let p = PathBuf::from(path);
    let name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| path.to_string());
    let meta = std::fs::metadata(&p).with_context(|| format!("找不到：{name}"))?;
    if meta.is_dir() {
        let files = snapshot_files(&p, &[])?;
        return Ok(Inspected {
            path: path.to_string(),
            name,
            is_dir: true,
            size: files.iter().map(|f| f.2).sum(),
            files: files.len(),
            sha256: String::new(),
            kind: "folder".into(),
            modified: files.iter().map(|f| f.3).max().unwrap_or(0),
        });
    }
    if meta.len() > MAX_FILE {
        bail!("「{name}」太大（超过 500 MB）");
    }
    Ok(Inspected {
        path: path.to_string(),
        name: name.clone(),
        is_dir: false,
        size: meta.len(),
        files: 1,
        sha256: sha256_file(&p).with_context(|| format!("无法读取「{name}」"))?,
        kind: kind_of(&p, false).into(),
        modified: mtime_ms(&meta),
    })
}

/// What the dropped / picked files are, before they become a version.
#[tauri::command]
pub async fn manuscript_inspect(paths: Vec<String>) -> CmdResult<Vec<Inspected>> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<Inspected>> { paths.iter().map(|p| inspect_one(p)).collect() })
        .await
        .map_err(|e| e.to_string())?
        .map_err(to_err)
}

// ---------------------------------------------------------------- import

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportItem {
    pub path: String,
    /// pdf | source | word | supp | other (how the version lists it).
    pub kind: String,
    /// File name in the version (a folder becomes "<name>.zip"); default: the original name.
    pub name: Option<String>,
}

#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct StoredFile {
    pub name: String,
    pub size: u64,
    pub sha256: String,
    pub kind: String,
    /// For a folder snapshot: how many files went in.
    pub files: usize,
}

fn import_items(root: &Path, pid: &str, mid: &str, version: u32, items: &[ImportItem]) -> Result<Vec<StoredFile>> {
    let dir = version_dir(root, pid, mid, version)?;
    std::fs::create_dir_all(&dir)?;
    // A folder snapshot leaves out the files stored on their own (the compiled PDF next to main.tex).
    let singles: Vec<PathBuf> = items
        .iter()
        .filter(|i| !Path::new(&i.path).is_dir())
        .filter_map(|i| std::fs::canonicalize(&i.path).ok())
        .collect();
    let mut out: Vec<StoredFile> = Vec::new();
    for item in items {
        let src = PathBuf::from(&item.path);
        let original = src.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_else(|| "file".into());
        let meta = std::fs::metadata(&src).with_context(|| format!("找不到：{original}"))?;
        let taken: Vec<String> = out.iter().map(|f| f.name.clone()).collect();
        if meta.is_dir() {
            let wanted = item.name.clone().filter(|n| !n.trim().is_empty()).unwrap_or_else(|| format!("{original}.zip"));
            let wanted = if wanted.to_lowercase().ends_with(".zip") { wanted } else { format!("{wanted}.zip") };
            let name = unique_name(&dir, &safe_file_name(&wanted), &taken);
            let (size, sha256, files) = zip_folder(&src, &dir.join(&name), &singles)?;
            out.push(StoredFile { name, size, sha256, kind: if item.kind.is_empty() { "source".into() } else { item.kind.clone() }, files });
        } else {
            if meta.len() > MAX_FILE {
                bail!("「{original}」太大（超过 500 MB）");
            }
            let wanted = item.name.clone().filter(|n| !n.trim().is_empty()).unwrap_or(original.clone());
            let name = unique_name(&dir, &safe_file_name(&wanted), &taken);
            let (size, sha256) = copy_hashed(&src, &dir.join(&name)).with_context(|| format!("无法复制「{original}」（文件是否正在被其他程序使用？）"))?;
            out.push(StoredFile { name, size, sha256, kind: item.kind.clone(), files: 1 });
        }
    }
    Ok(out)
}

/// Copy files (and source folders, zipped) into a version's folder.
#[tauri::command]
pub async fn manuscript_import(app: AppHandle, pid: String, mid: String, version: u32, items: Vec<ImportItem>) -> CmdResult<Vec<StoredFile>> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<StoredFile>> {
        let root = app.state::<AppState>().require_root()?;
        import_items(&root, &pid, &mid, version, &items)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

/// The source of a version from a GitHub repository (an Overleaf project synced to GitHub, or
/// LaTeX kept in the project's repository): downloads the archive of `git_ref` as "<repo>-<sha>.zip".
#[tauri::command]
pub async fn manuscript_import_github(app: AppHandle, pid: String, mid: String, version: u32, repo: String, git_ref: String) -> CmdResult<StoredFile> {
    let run = async {
        let name_ok = |s: &str| !s.is_empty() && s.len() <= 100 && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) && s != "." && s != "..";
        let (owner, name) = repo.split_once('/').ok_or_else(|| anyhow!("仓库格式应为 owner/name"))?;
        if !name_ok(owner) || !name_ok(name) {
            bail!("无效的仓库：{repo}");
        }
        let git_ref = if git_ref.trim().is_empty() { "HEAD".to_string() } else { git_ref.trim().to_string() };
        if !git_ref.chars().all(|c| c.is_ascii_alphanumeric() || "-_./".contains(c)) || git_ref.contains("..") {
            bail!("无效的提交或分支：{git_ref}");
        }
        let url = format!("{}/repos/{owner}/{name}/zipball/{git_ref}", crate::github::API);
        let req = match crate::github::token() {
            Ok(t) => crate::github::request(reqwest::Method::GET, &url, &t),
            Err(_) => crate::github::http().get(&url).header("X-GitHub-Api-Version", "2022-11-28"),
        };
        let resp = req.send().await.context("无法连接 GitHub")?;
        let status = resp.status();
        if status.as_u16() == 404 {
            bail!("找不到这个仓库或提交（私有仓库需要先在「设置 → 同步」中连接 GitHub）");
        }
        if !status.is_success() {
            bail!("GitHub HTTP {status}");
        }
        // codeload names the file "<owner>-<repo>-<sha>.zip"; keep the short sha in ours.
        let sha: String = resp
            .headers()
            .get("content-disposition")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.rsplit('-').next())
            .map(|s| s.trim_end_matches(".zip").trim_end_matches('"').chars().filter(|c| c.is_ascii_hexdigit()).take(12).collect())
            .unwrap_or_default();
        let bytes = resp.bytes().await?;
        if bytes.len() as u64 > MAX_FILE {
            bail!("仓库太大（超过 500 MB）");
        }
        let root = app.state::<AppState>().require_root()?;
        let dir = version_dir(&root, &pid, &mid, version)?;
        std::fs::create_dir_all(&dir)?;
        let wanted = if sha.is_empty() { format!("{name}-source.zip") } else { format!("{name}-{sha}.zip") };
        let file_name = unique_name(&dir, &safe_file_name(&wanted), &[]);
        crate::fsutil::write_atomic(&dir.join(&file_name), &bytes)?;
        let mut h = Sha256::new();
        h.update(&bytes);
        Ok::<StoredFile, anyhow::Error>(StoredFile {
            name: file_name,
            size: bytes.len() as u64,
            sha256: h.finalize().iter().map(|b| format!("{b:02x}")).collect(),
            kind: "source".into(),
            files: 0,
        })
    };
    run.await.map_err(to_err)
}

// ---------------------------------------------------------------- versions

/// Move a version's folder (files and review) to `.kero/trash/`.
#[tauri::command(async)]
pub fn manuscript_version_delete(app: AppHandle, pid: String, mid: String, version: u32) -> CmdResult<()> {
    (|| -> Result<()> {
        let root = app.state::<AppState>().require_root()?;
        let dir = version_dir(&root, &pid, &mid, version)?;
        if dir.is_dir() {
            crate::records::trash(&root, &dir, &format!("{mid}-v{version}"))?;
        }
        Ok(())
    })()
    .map_err(to_err)
}

/// Bytes on disk of a manuscript's files (all versions).
#[tauri::command(async)]
pub fn manuscript_disk_usage(app: AppHandle, pid: String, mid: String) -> CmdResult<u64> {
    (|| -> Result<u64> {
        let root = app.state::<AppState>().require_root()?;
        let dir = manuscript_dir(&root, &pid, &mid)?;
        Ok(walkdir::WalkDir::new(dir)
            .into_iter()
            .flatten()
            .filter(|e| e.file_type().is_file())
            .filter_map(|e| e.metadata().ok())
            .map(|m| m.len())
            .sum())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- zip files (sources, .docx)

fn version_file(app: &AppHandle, pid: &str, mid: &str, version: u32, name: &str) -> Result<PathBuf> {
    plain_name(name)?;
    let root = app.state::<AppState>().require_root()?;
    let file = version_dir(&root, pid, mid, version)?.join(name);
    if !file.is_file() {
        bail!("文件不存在（可能还没有同步到这台电脑）：{name}");
    }
    Ok(file)
}

fn open_zip(path: &Path) -> Result<zip::ZipArchive<BufReader<std::fs::File>>> {
    let f = std::fs::File::open(path)?;
    zip::ZipArchive::new(BufReader::new(f)).map_err(|e| anyhow!("无法读取压缩包：{e}"))
}

fn hidden_entry(name: &str) -> bool {
    name.starts_with("__MACOSX/") || name.split('/').any(|p| p.starts_with('.'))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZipEntryInfo {
    pub path: String,
    pub size: u64,
    pub crc: u32,
}

/// The files in a zip (a source snapshot, Overleaf's source download, a .docx).
#[tauri::command]
pub async fn manuscript_zip_list(app: AppHandle, pid: String, mid: String, version: u32, name: String) -> CmdResult<Vec<ZipEntryInfo>> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<ZipEntryInfo>> {
        let file = version_file(&app, &pid, &mid, version, &name)?;
        let mut ar = open_zip(&file)?;
        let mut out = Vec::new();
        for i in 0..ar.len() {
            let e = ar.by_index(i)?;
            if e.is_dir() || hidden_entry(e.name()) {
                continue;
            }
            out.push(ZipEntryInfo { path: e.name().to_string(), size: e.size(), crc: e.crc32() });
        }
        out.sort_by(|a, b| a.path.cmp(&b.path));
        Ok(out)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

/// One file out of a zip (to show a .tex or an image without unpacking).
#[tauri::command]
pub async fn manuscript_zip_read(app: AppHandle, pid: String, mid: String, version: u32, name: String, entry: String) -> CmdResult<tauri::ipc::Response> {
    tauri::async_runtime::spawn_blocking(move || -> Result<tauri::ipc::Response> {
        let file = version_file(&app, &pid, &mid, version, &name)?;
        let mut ar = open_zip(&file)?;
        let mut e = ar.by_name(&entry).map_err(|_| anyhow!("压缩包里没有这个文件：{entry}"))?;
        if e.size() > MAX_ENTRY {
            bail!("文件太大，无法预览（超过 60 MB）");
        }
        let mut buf = Vec::with_capacity(e.size() as usize);
        e.read_to_end(&mut buf)?;
        Ok(tauri::ipc::Response::new(buf))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceText {
    pub path: String,
    pub text: String,
}

fn is_text_source(name: &str) -> bool {
    let lower = name.to_lowercase();
    [".tex", ".bib", ".txt", ".md", ".sty", ".cls", ".bst"].iter().any(|e| lower.ends_with(e))
}

/// The paragraphs of a .docx (word/document.xml), one per line.
pub fn docx_text(xml: &str) -> String {
    let Ok(doc) = roxmltree::Document::parse(xml) else { return String::new() };
    let mut out = String::new();
    for p in doc.descendants().filter(|n| n.is_element() && n.tag_name().name() == "p") {
        // Paragraphs inside table cells / text boxes are visited too; skip nested ones once
        // their outer paragraph has been taken.
        if p.ancestors().skip(1).any(|a| a.is_element() && a.tag_name().name() == "p") {
            continue;
        }
        let mut line = String::new();
        for n in p.descendants() {
            if !n.is_element() {
                continue;
            }
            match n.tag_name().name() {
                "t" => line.push_str(n.text().unwrap_or("")),
                "tab" => line.push('\t'),
                "br" | "cr" => line.push(' '),
                _ => {}
            }
        }
        out.push_str(line.trim_end());
        out.push('\n');
    }
    out
}

fn source_texts(file: &Path) -> Result<Vec<SourceText>> {
    let lower = file.to_string_lossy().to_lowercase();
    if lower.ends_with(".tex") || lower.ends_with(".txt") || lower.ends_with(".md") {
        let bytes = std::fs::read(file)?;
        let name = file.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        return Ok(vec![SourceText { path: name, text: String::from_utf8_lossy(&bytes).into_owned() }]);
    }
    let mut ar = open_zip(file)?;
    if lower.ends_with(".docx") {
        let mut xml = String::new();
        ar.by_name("word/document.xml").map_err(|_| anyhow!("不是有效的 Word 文件"))?.read_to_string(&mut xml)?;
        return Ok(vec![SourceText { path: "document".into(), text: docx_text(&xml) }]);
    }
    let mut out = Vec::new();
    let mut total = 0usize;
    for i in 0..ar.len() {
        let mut e = ar.by_index(i)?;
        let name = e.name().to_string();
        if e.is_dir() || hidden_entry(&name) || !is_text_source(&name) || e.size() > 4 * 1024 * 1024 {
            continue;
        }
        let mut bytes = Vec::with_capacity(e.size() as usize);
        e.read_to_end(&mut bytes)?;
        total += bytes.len();
        if total > MAX_TEXTS {
            break;
        }
        out.push(SourceText { path: name, text: String::from_utf8_lossy(&bytes).into_owned() });
    }
    out.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(out)
}

/// The text files of a version's source (LaTeX zip: .tex / .bib…; .docx: its paragraphs), for
/// comparing two versions.
#[tauri::command]
pub async fn manuscript_source_texts(app: AppHandle, pid: String, mid: String, version: u32, name: String) -> CmdResult<Vec<SourceText>> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Vec<SourceText>> {
        let file = version_file(&app, &pid, &mid, version, &name)?;
        source_texts(&file)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

// ---------------------------------------------------------------- linked local files

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PathStatus {
    pub path: String,
    pub exists: bool,
    pub is_dir: bool,
    /// Newest modification time (ms): the file's, or the newest source file's in a folder.
    pub modified: i64,
    pub size: u64,
}

/// Has the linked PDF / LaTeX folder changed since the last saved version? (Polled while a
/// manuscript is open; cheap: only metadata.)
#[tauri::command]
pub async fn manuscript_path_status(paths: Vec<String>) -> CmdResult<Vec<PathStatus>> {
    tauri::async_runtime::spawn_blocking(move || -> Vec<PathStatus> {
        paths
            .into_iter()
            .map(|path| {
                let p = PathBuf::from(&path);
                match std::fs::metadata(&p) {
                    Ok(m) if m.is_dir() => {
                        let files = snapshot_files(&p, &[]).unwrap_or_default();
                        PathStatus {
                            path,
                            exists: true,
                            is_dir: true,
                            modified: files.iter().map(|f| f.3).max().unwrap_or(0),
                            size: files.iter().map(|f| f.2).sum(),
                        }
                    }
                    Ok(m) => PathStatus { path, exists: true, is_dir: false, modified: mtime_ms(&m), size: m.len() },
                    Err(_) => PathStatus { path, exists: false, is_dir: false, modified: 0, size: 0 },
                }
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn version_dirs() {
        assert!(is_version_dir("v1"));
        assert!(is_version_dir("v120"));
        assert!(!is_version_dir("v0"));
        assert!(!is_version_dir("v01"));
        assert!(!is_version_dir("v1000"));
        assert!(!is_version_dir("x1"));
        assert!(!is_version_dir("v"));
    }

    #[test]
    fn file_names_are_portable() {
        assert_eq!(safe_file_name("paper: final?.pdf"), "paper_ final_.pdf");
        assert_eq!(safe_file_name("aux.tex"), "_aux.tex");
        assert_eq!(safe_file_name("CON"), "_CON");
        assert_eq!(safe_file_name("论文 v2.pdf"), "论文 v2.pdf");
        assert_eq!(safe_file_name("notes. "), "notes");
        assert_eq!(safe_file_name(".hidden.pdf"), "hidden.pdf");
        assert!(safe_file_name(&format!("{}.pdf", "a".repeat(300))).len() <= 100);
    }

    #[test]
    fn build_files_are_left_out() {
        for f in ["main.aux", "main.log", "main.synctex.gz", "main.fdb_latexmk", ".DS_Store", "~$paper.docx", "main.run.xml"] {
            assert!(is_build_file(f), "{f}");
        }
        for f in ["main.tex", "refs.bib", "fig1.pdf", "main.bbl", "plot.png"] {
            assert!(!is_build_file(f), "{f}");
        }
        assert!(skip_dir(".git"));
        assert!(skip_dir("_minted-main"));
        assert!(!skip_dir("figures"));
    }

    #[test]
    fn snapshot_zip_roundtrip() {
        let base = std::env::temp_dir().join(format!("kero-ms-test-{}", std::process::id()));
        let src = base.join("paper");
        std::fs::create_dir_all(src.join("figures")).unwrap();
        std::fs::create_dir_all(src.join(".git")).unwrap();
        std::fs::write(src.join("main.tex"), "\\documentclass{article}\n\\begin{document}Hello\\end{document}\n").unwrap();
        std::fs::write(src.join("main.aux"), "aux").unwrap();
        std::fs::write(src.join("main.pdf"), "%PDF-1.4 compiled").unwrap();
        std::fs::write(src.join("figures").join("plot.png"), [137u8, 80, 78, 71]).unwrap();
        std::fs::write(src.join(".git").join("HEAD"), "ref").unwrap();
        let out = base.join("v1");
        std::fs::create_dir_all(&out).unwrap();
        let leave = vec![std::fs::canonicalize(src.join("main.pdf")).unwrap()];
        let (size, sha, n) = zip_folder(&src, &out.join("source.zip"), &leave).unwrap();
        assert!(size > 0);
        assert_eq!(sha.len(), 64);
        assert_eq!(n, 2);
        let mut ar = open_zip(&out.join("source.zip")).unwrap();
        let names: Vec<String> = (0..ar.len()).map(|i| ar.by_index(i).unwrap().name().to_string()).collect();
        assert_eq!(names, vec!["figures/plot.png", "main.tex"]);
        let texts = source_texts(&out.join("source.zip")).unwrap();
        assert_eq!(texts.len(), 1);
        assert!(texts[0].text.contains("Hello"));
        // Copy with hashing; same bytes → same hash.
        let (_, h1) = copy_hashed(&src.join("main.tex"), &out.join("a.tex")).unwrap();
        assert_eq!(h1, sha256_file(&src.join("main.tex")).unwrap());
        assert_eq!(unique_name(&out, "a.tex", &[]), "a (2).tex");
        let _ = std::fs::remove_dir_all(&base);
    }

    #[test]
    fn docx_paragraphs() {
        let xml = r#"<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
            <w:p><w:r><w:t>Hello </w:t></w:r><w:r><w:t>world</w:t></w:r></w:p>
            <w:p><w:r><w:t>Second</w:t><w:tab/><w:t>para</w:t></w:r></w:p>
        </w:body></w:document>"#;
        assert_eq!(docx_text(xml), "Hello world\nSecond\tpara\n");
    }
}
