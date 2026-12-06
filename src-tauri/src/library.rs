//! Literature library. One folder per paper inside `<vault>/library/`:
//!
//! ```text
//! library/<id>/meta.json         metadata (title, authors, tags, status…)
//! library/<id>/paper.pdf         the PDF (optional)
//! library/<id>/annotations.json  highlights + comments
//! library/<id>/notes.md          reading notes
//! library/collections.json       collection names
//! ```
//!
//! Everything is a plain file so it syncs through the user's cloud drive.

use crate::commands::{to_err, CmdResult};
use crate::fsutil::write_atomic;
use crate::state::AppState;
use crate::vault::{is_paper_id, LIBRARY_DIR, META_DIR};
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use tauri::{ipc::Response, AppHandle, Manager, State};

pub(crate) const PDF_NAME: &str = "paper.pdf";

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", default)]
pub struct PaperMeta {
    pub id: String,
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<i32>,
    /// Journal / conference / "arXiv".
    pub venue: String,
    /// "article" | "inproceedings" | "preprint" | "book" | "misc"
    pub entry_type: String,
    pub volume: String,
    pub issue: String,
    pub pages: String,
    pub publisher: String,
    /// The journal's ISSN (from Crossref), for matching its metrics.
    pub issn: String,
    pub doi: String,
    pub arxiv: String,
    pub url: String,
    #[serde(rename = "abstract")]
    pub abstract_text: String,
    pub tags: Vec<String>,
    /// Collection ids (see collections.json).
    pub collections: Vec<String>,
    /// "unread" | "reading" | "read"
    pub status: String,
    pub favorite: bool,
    pub added_at: String,
    pub updated_at: String,
    /// File name of the PDF inside the paper folder, if any.
    pub pdf: Option<String>,
    pub sha256: String,
    pub original_name: String,
}

pub(crate) fn library_root(state: &AppState) -> Result<PathBuf> {
    Ok(state.require_root()?.join(LIBRARY_DIR))
}

fn paper_dir(state: &AppState, id: &str) -> Result<PathBuf> {
    if !is_paper_id(id) {
        bail!("无效的文献 ID：{id}");
    }
    Ok(library_root(state)?.join(id))
}

pub(crate) fn now() -> String {
    chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

pub(crate) fn read_meta(dir: &Path) -> Option<PaperMeta> {
    let text = std::fs::read_to_string(dir.join("meta.json")).ok()?;
    let mut meta: PaperMeta = serde_json::from_str(&text).ok()?;
    // The folder name is authoritative.
    meta.id = dir.file_name()?.to_string_lossy().to_string();
    Some(meta)
}

pub(crate) fn write_meta(dir: &Path, meta: &PaperMeta) -> Result<()> {
    write_atomic(&dir.join("meta.json"), serde_json::to_string_pretty(meta)?.as_bytes())
}

pub(crate) fn list_all(lib: &Path) -> Vec<PaperMeta> {
    let mut out = Vec::new();
    if let Ok(rd) = std::fs::read_dir(lib) {
        for entry in rd.flatten() {
            let path = entry.path();
            let name = entry.file_name().to_string_lossy().to_string();
            if path.is_dir() && is_paper_id(&name) {
                if let Some(m) = read_meta(&path) {
                    out.push(m);
                }
            }
        }
    }
    out.sort_by(|a, b| b.added_at.cmp(&a.added_at));
    out
}

pub(crate) fn new_id(seed: &str) -> String {
    let mut h = Sha256::new();
    h.update(seed.as_bytes());
    h.update(chrono::Local::now().timestamp_nanos_opt().unwrap_or(0).to_le_bytes());
    let hex = format!("{:x}", h.finalize());
    format!("p-{}-{}", chrono::Local::now().format("%Y%m%d"), &hex[..8])
}

fn title_from_file(path: &Path) -> String {
    path.file_stem()
        .map(|s| s.to_string_lossy().replace(['_', '+'], " "))
        .unwrap_or_default()
        .trim()
        .to_string()
}

// ---------------------------------------------------------------- commands

#[tauri::command(async)]
pub fn library_list(state: State<'_, AppState>) -> CmdResult<Vec<PaperMeta>> {
    Ok(list_all(&library_root(&state).map_err(to_err)?))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportResult {
    pub added: Vec<PaperMeta>,
    /// File names that were already in the library.
    pub duplicates: Vec<String>,
    pub errors: Vec<String>,
}

/// Copy PDFs into the library (one new folder each).
#[tauri::command]
pub async fn library_import(app: AppHandle, paths: Vec<String>) -> CmdResult<ImportResult> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        import_files(&state, &paths)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

fn import_files(state: &AppState, paths: &[String]) -> Result<ImportResult> {
    let lib = library_root(state)?;
    std::fs::create_dir_all(&lib)?;
    let existing = list_all(&lib);
    let mut result = ImportResult {
        added: vec![],
        duplicates: vec![],
        errors: vec![],
    };
    for p in paths {
        let src = PathBuf::from(p);
        let name = src
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        let is_pdf = src.extension().map(|e| e.eq_ignore_ascii_case("pdf")).unwrap_or(false);
        if !is_pdf {
            result.errors.push(format!("{name}：不是 PDF 文件"));
            continue;
        }
        let bytes = match std::fs::read(&src) {
            Ok(b) => b,
            Err(e) => {
                result.errors.push(format!("{name}：{e}"));
                continue;
            }
        };
        let sha = format!("{:x}", Sha256::digest(&bytes));
        if existing.iter().chain(result.added.iter()).any(|m| m.sha256 == sha) {
            result.duplicates.push(name);
            continue;
        }
        let id = new_id(&sha);
        let dir = lib.join(&id);
        std::fs::create_dir_all(&dir)?;
        write_atomic(&dir.join(PDF_NAME), &bytes)?;
        let ts = now();
        let meta = PaperMeta {
            id: id.clone(),
            title: title_from_file(&src),
            entry_type: "article".into(),
            status: "unread".into(),
            added_at: ts.clone(),
            updated_at: ts,
            pdf: Some(PDF_NAME.into()),
            sha256: sha,
            original_name: name,
            ..Default::default()
        };
        write_meta(&dir, &meta)?;
        result.added.push(meta);
    }
    Ok(result)
}

/// Create an entry without a PDF (e.g. from a DOI / arXiv lookup).
#[tauri::command(async)]
pub fn library_create(state: State<'_, AppState>, meta: PaperMeta) -> CmdResult<PaperMeta> {
    (|| -> Result<_> {
        let lib = library_root(&state)?;
        let id = new_id(&format!("{}{}{}", meta.doi, meta.arxiv, meta.title));
        let dir = lib.join(&id);
        std::fs::create_dir_all(&dir)?;
        let ts = now();
        let meta = PaperMeta {
            id,
            status: if meta.status.is_empty() {
                "unread".into()
            } else {
                meta.status.clone()
            },
            added_at: ts.clone(),
            updated_at: ts,
            pdf: None,
            ..meta
        };
        write_meta(&dir, &meta)?;
        Ok(meta)
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn library_update(state: State<'_, AppState>, meta: PaperMeta) -> CmdResult<PaperMeta> {
    (|| -> Result<_> {
        let dir = paper_dir(&state, &meta.id)?;
        let current = read_meta(&dir).ok_or_else(|| anyhow!("文献不存在：{}", meta.id))?;
        let updated = PaperMeta {
            updated_at: now(),
            // These are managed by Kero, not the editor.
            added_at: current.added_at,
            pdf: current.pdf,
            sha256: current.sha256,
            original_name: current.original_name,
            ..meta
        };
        write_meta(&dir, &updated)?;
        Ok(updated)
    })()
    .map_err(to_err)
}

/// Changes applied to several papers at once (collections, favorite, status).
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BulkPatch {
    pub add_collections: Vec<String>,
    pub remove_collections: Vec<String>,
    pub favorite: Option<bool>,
    pub status: Option<String>,
}

pub(crate) fn apply_patch(meta: &mut PaperMeta, patch: &BulkPatch) -> bool {
    let before = (meta.collections.clone(), meta.favorite, meta.status.clone());
    meta.collections.retain(|c| !patch.remove_collections.contains(c));
    for c in &patch.add_collections {
        if !meta.collections.contains(c) {
            meta.collections.push(c.clone());
        }
    }
    if let Some(f) = patch.favorite {
        meta.favorite = f;
    }
    if let Some(s) = &patch.status {
        if matches!(s.as_str(), "unread" | "reading" | "read") {
            meta.status = s.clone();
        }
    }
    before != (meta.collections.clone(), meta.favorite, meta.status.clone())
}

/// Update many papers in one go; each paper keeps its own meta.json, so
/// edits from two computers to different papers never conflict.
#[tauri::command(async)]
pub fn library_bulk_update(state: State<'_, AppState>, ids: Vec<String>, patch: BulkPatch) -> CmdResult<Vec<PaperMeta>> {
    (|| -> Result<_> {
        let mut out = Vec::new();
        for id in &ids {
            let dir = paper_dir(&state, id)?;
            let Some(mut meta) = read_meta(&dir) else { continue };
            if apply_patch(&mut meta, &patch) {
                meta.updated_at = now();
                write_meta(&dir, &meta)?;
            }
            out.push(meta);
        }
        Ok(out)
    })()
    .map_err(to_err)
}

/// Attach (or replace) the PDF of an existing entry.
#[tauri::command]
pub async fn paper_attach_pdf(app: AppHandle, id: String, path: String) -> CmdResult<PaperMeta> {
    tauri::async_runtime::spawn_blocking(move || -> Result<PaperMeta> {
        let state = app.state::<AppState>();
        let dir = paper_dir(&state, &id)?;
        let mut meta = read_meta(&dir).ok_or_else(|| anyhow!("文献不存在：{id}"))?;
        let src = PathBuf::from(&path);
        let bytes = std::fs::read(&src).with_context(|| format!("无法读取 {path}"))?;
        write_atomic(&dir.join(PDF_NAME), &bytes)?;
        meta.pdf = Some(PDF_NAME.into());
        meta.sha256 = format!("{:x}", Sha256::digest(&bytes));
        meta.original_name = src
            .file_name()
            .map(|n| n.to_string_lossy().to_string())
            .unwrap_or_default();
        meta.updated_at = now();
        write_meta(&dir, &meta)?;
        Ok(meta)
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

/// Move the paper folder into `.kero/trash/` (recoverable by hand).
#[tauri::command(async)]
pub fn library_delete(state: State<'_, AppState>, id: String) -> CmdResult<()> {
    (|| -> Result<_> {
        let dir = paper_dir(&state, &id)?;
        if !dir.is_dir() {
            return Ok(());
        }
        let trash = state.require_root()?.join(META_DIR).join("trash");
        std::fs::create_dir_all(&trash)?;
        let target = trash.join(format!("{id}-{}", chrono::Local::now().format("%Y%m%d%H%M%S")));
        std::fs::rename(&dir, &target).with_context(|| format!("无法移动到回收站：{}", dir.display()))?;
        Ok(())
    })()
    .map_err(to_err)
}

/// Raw PDF bytes (sent as binary, not JSON).
#[tauri::command]
pub async fn paper_pdf(app: AppHandle, id: String) -> CmdResult<Response> {
    tauri::async_runtime::spawn_blocking(move || -> Result<Response> {
        let state = app.state::<AppState>();
        let dir = paper_dir(&state, &id)?;
        let meta = read_meta(&dir).ok_or_else(|| anyhow!("文献不存在：{id}"))?;
        let name = meta.pdf.ok_or_else(|| anyhow!("这篇文献还没有 PDF"))?;
        if name.contains('/') || name.contains('\\') || name.starts_with('.') {
            bail!("无效的 PDF 文件名");
        }
        let bytes = std::fs::read(dir.join(&name)).with_context(|| "PDF 文件不存在（可能还在从网盘同步）")?;
        Ok(Response::new(bytes))
    })
    .await
    .map_err(|e| e.to_string())?
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn paper_pdf_path(state: State<'_, AppState>, id: String) -> CmdResult<Option<String>> {
    (|| -> Result<_> {
        let dir = paper_dir(&state, &id)?;
        let meta = read_meta(&dir).ok_or_else(|| anyhow!("文献不存在：{id}"))?;
        Ok(meta.pdf.map(|n| dir.join(n).to_string_lossy().to_string()))
    })()
    .map_err(to_err)
}

/// Make sure the paper's PDF is on this device. The iPhone leaves PDFs out of sync, so a PDF that
/// is missing is downloaded from the sync remote (GitHub, OneDrive or Dropbox) into the paper's
/// folder; sync itself goes on ignoring it there. False: the paper has no PDF, sync isn't set
/// up, or the remote doesn't have the file (not uploaded yet). Network and sign-in problems are
/// errors.
#[tauri::command]
pub async fn library_pdf_fetch(app: AppHandle, id: String) -> CmdResult<bool> {
    let run = async {
        let (file, rel) = {
            let state = app.state::<AppState>();
            let dir = paper_dir(&state, &id)?;
            let meta = read_meta(&dir).ok_or_else(|| anyhow!("文献不存在：{id}"))?;
            let Some(name) = meta.pdf else { return Ok(false) };
            if name.is_empty() || name.contains('/') || name.contains('\\') || name.starts_with('.') {
                bail!("无效的 PDF 文件名");
            }
            (dir.join(&name), format!("{LIBRARY_DIR}/{id}/{name}"))
        };
        if file.is_file() {
            return Ok(true);
        }
        let Some(bytes) = crate::sync::fetch_remote_file(&app, &rel).await? else { return Ok(false) };
        tauri::async_runtime::spawn_blocking(move || write_atomic(&file, &bytes))
            .await
            .map_err(|e| anyhow!("保存 PDF 失败：{e}"))??;
        Ok::<bool, anyhow::Error>(true)
    };
    run.await.map_err(to_err)
}

fn read_text(path: &Path) -> Result<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(e.into()),
    }
}

#[tauri::command(async)]
pub fn paper_annotations_read(state: State<'_, AppState>, id: String) -> CmdResult<String> {
    (|| -> Result<_> {
        let dir = paper_dir(&state, &id)?;
        Ok(read_text(&dir.join("annotations.json"))?.unwrap_or_else(|| "{\"highlights\":[]}".into()))
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn paper_annotations_write(state: State<'_, AppState>, id: String, content: String) -> CmdResult<()> {
    (|| -> Result<_> {
        serde_json::from_str::<Value>(&content).context("批注数据格式错误")?;
        let dir = paper_dir(&state, &id)?;
        write_atomic(&dir.join("annotations.json"), content.as_bytes())
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn paper_notes_read(state: State<'_, AppState>, id: String) -> CmdResult<Option<String>> {
    (|| -> Result<_> { read_text(&paper_dir(&state, &id)?.join("notes.md")) })().map_err(to_err)
}

#[tauri::command(async)]
pub fn paper_notes_write(state: State<'_, AppState>, id: String, content: String) -> CmdResult<()> {
    (|| -> Result<_> { write_atomic(&paper_dir(&state, &id)?.join("notes.md"), content.as_bytes()) })().map_err(to_err)
}

#[tauri::command(async)]
pub fn library_collections_read(state: State<'_, AppState>) -> CmdResult<String> {
    (|| -> Result<_> {
        Ok(read_text(&library_root(&state)?.join("collections.json"))?.unwrap_or_else(|| "[]".into()))
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn library_collections_write(state: State<'_, AppState>, content: String) -> CmdResult<()> {
    (|| -> Result<_> {
        serde_json::from_str::<Value>(&content).context("收藏夹数据格式错误")?;
        let lib = library_root(&state)?;
        write_atomic(&lib.join("collections.json"), content.as_bytes())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- metadata lookup

#[derive(Debug, PartialEq)]
pub enum Identifier {
    Doi(String),
    Arxiv(String),
}

/// Recognise a DOI or arXiv id in free text (URL, "doi:…", "arXiv:…", bare id).
pub fn parse_identifier(input: &str) -> Option<Identifier> {
    let s = input.trim();
    let lower = s.to_lowercase();
    // arXiv first: arxiv DOIs (10.48550/arXiv.xxxx) are better served by the arXiv API.
    for marker in ["arxiv.org/abs/", "arxiv.org/pdf/", "arxiv:", "10.48550/arxiv."] {
        if let Some(pos) = lower.find(marker) {
            let rest = &s[pos + marker.len()..];
            let id: String = rest
                .chars()
                .take_while(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '/' || *c == '-')
                .collect();
            let id = id.trim_end_matches(".pdf").trim_end_matches('.').to_string();
            if !id.is_empty() {
                return Some(Identifier::Arxiv(id));
            }
        }
    }
    if let Some(pos) = lower.find("10.") {
        let rest = &s[pos..];
        let doi: String = rest
            .chars()
            .take_while(|c| !c.is_whitespace() && *c != '"' && *c != '<')
            .collect();
        let doi = doi.trim_end_matches(['.', ',', ';', ')', ']']).to_string();
        if doi.contains('/') && doi.len() > 7 {
            return Some(Identifier::Doi(doi));
        }
    }
    // Bare new-style arXiv id, e.g. 2301.12345 or 2301.12345v2
    let bare = s.trim_start_matches("arXiv").trim_start_matches(':').trim();
    let mut parts = bare.splitn(2, '.');
    if let (Some(a), Some(b)) = (parts.next(), parts.next()) {
        let b_digits: String = b.chars().take_while(|c| c.is_ascii_digit()).collect();
        if a.len() == 4 && a.chars().all(|c| c.is_ascii_digit()) && (4..=5).contains(&b_digits.len()) {
            return Some(Identifier::Arxiv(bare.to_string()));
        }
    }
    None
}

/// Look up metadata for a DOI or arXiv id. Returns a partially-filled PaperMeta.
#[tauri::command]
pub async fn lookup_metadata(state: State<'_, AppState>, query: String) -> CmdResult<PaperMeta> {
    let ident = parse_identifier(&query).ok_or_else(|| "没有识别到 DOI 或 arXiv 编号".to_string())?;
    match ident {
        Identifier::Doi(doi) => crossref(&state.http, &doi).await,
        Identifier::Arxiv(id) => arxiv(&state.http, &id).await,
    }
    .map_err(to_err)
}

fn strip_tags(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut in_tag = false;
    for c in s.chars() {
        match c {
            '<' => in_tag = true,
            '>' => in_tag = false,
            _ if !in_tag => out.push(c),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}

pub(crate) async fn crossref(http: &reqwest::Client, doi: &str) -> Result<PaperMeta> {
    let url = format!("https://api.crossref.org/works/{}", urlencoding::encode(doi));
    let resp = http.get(&url).send().await?;
    if resp.status().as_u16() == 404 {
        bail!("Crossref 中找不到这个 DOI：{doi}");
    }
    if !resp.status().is_success() {
        bail!("Crossref 请求失败：{}", resp.status());
    }
    let v: Value = resp.json().await?;
    Ok(parse_crossref(&v["message"], doi))
}

pub fn parse_crossref(m: &Value, doi: &str) -> PaperMeta {
    let first = |k: &str| {
        m.get(k)
            .and_then(|x| x.as_array())
            .and_then(|a| a.first())
            .and_then(|x| x.as_str())
            .unwrap_or("")
            .to_string()
    };
    let s = |k: &str| m.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
    let authors = m
        .get("author")
        .and_then(|x| x.as_array())
        .map(|a| {
            a.iter()
                .filter_map(|p| {
                    let given = p.get("given").and_then(|x| x.as_str()).unwrap_or("");
                    let family = p.get("family").and_then(|x| x.as_str()).unwrap_or("");
                    let name = p.get("name").and_then(|x| x.as_str()).unwrap_or("");
                    let full = format!("{given} {family}").trim().to_string();
                    if !full.is_empty() {
                        Some(full)
                    } else if !name.is_empty() {
                        Some(name.to_string())
                    } else {
                        None
                    }
                })
                .collect()
        })
        .unwrap_or_default();
    let year = ["issued", "published-print", "published-online", "created"]
        .iter()
        .find_map(|k| m.get(*k)?.get("date-parts")?.get(0)?.get(0)?.as_i64())
        .map(|y| y as i32);
    let entry_type = match s("type").as_str() {
        "journal-article" => "article",
        "proceedings-article" => "inproceedings",
        "posted-content" => "preprint",
        "book" | "monograph" => "book",
        _ => "misc",
    };
    PaperMeta {
        title: strip_tags(&first("title")),
        authors,
        year,
        venue: first("container-title"),
        entry_type: entry_type.into(),
        volume: s("volume"),
        issue: s("issue"),
        pages: s("page"),
        publisher: s("publisher"),
        issn: first("ISSN"),
        doi: doi.to_string(),
        url: s("URL"),
        abstract_text: strip_tags(&s("abstract")),
        ..Default::default()
    }
}

pub(crate) async fn arxiv(http: &reqwest::Client, id: &str) -> Result<PaperMeta> {
    let resp = http
        .get("https://export.arxiv.org/api/query")
        .query(&[("id_list", id), ("max_results", "1")])
        .send()
        .await?;
    if !resp.status().is_success() {
        bail!("arXiv 请求失败：{}", resp.status());
    }
    let xml = resp.text().await?;
    parse_arxiv(&xml, id)
}

pub fn parse_arxiv(xml: &str, id: &str) -> Result<PaperMeta> {
    let doc = roxmltree::Document::parse(xml).context("arXiv 返回的数据无法解析")?;
    let entry = doc
        .descendants()
        .find(|n| n.has_tag_name(("http://www.w3.org/2005/Atom", "entry")))
        .ok_or_else(|| anyhow!("arXiv 中找不到 {id}"))?;
    let child_text = |name: &str| {
        entry
            .children()
            .find(|n| n.tag_name().name() == name)
            .and_then(|n| n.text())
            .map(|t| t.split_whitespace().collect::<Vec<_>>().join(" "))
            .unwrap_or_default()
    };
    let title = child_text("title");
    if title.is_empty() || title == "Error" {
        bail!("arXiv 中找不到 {id}");
    }
    let authors = entry
        .children()
        .filter(|n| n.tag_name().name() == "author")
        .filter_map(|a| {
            a.children()
                .find(|n| n.tag_name().name() == "name")
                .and_then(|n| n.text())
        })
        .map(|s| s.trim().to_string())
        .collect();
    let published = child_text("published");
    let year = published.get(0..4).and_then(|y| y.parse().ok());
    let doi = child_text("doi");
    let journal = child_text("journal_ref");
    let clean_id = id
        .split('v')
        .next()
        .filter(|_| id.contains('.'))
        .unwrap_or(id)
        .to_string();
    Ok(PaperMeta {
        title,
        authors,
        year,
        venue: if journal.is_empty() { "arXiv".into() } else { journal },
        entry_type: if doi.is_empty() {
            "preprint".into()
        } else {
            "article".into()
        },
        doi,
        arxiv: clean_id.clone(),
        url: format!("https://arxiv.org/abs/{clean_id}"),
        abstract_text: child_text("summary"),
        ..Default::default()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bulk_patch_applies() {
        let mut m = PaperMeta {
            collections: vec!["a".into(), "b".into()],
            status: "unread".into(),
            ..Default::default()
        };
        let p = BulkPatch {
            add_collections: vec!["c".into(), "a".into()],
            remove_collections: vec!["b".into()],
            favorite: Some(true),
            status: Some("reading".into()),
        };
        assert!(apply_patch(&mut m, &p));
        assert_eq!(m.collections, vec!["a".to_string(), "c".to_string()]);
        assert!(m.favorite);
        assert_eq!(m.status, "reading");
        assert!(!apply_patch(&mut m, &p));
        let bad = BulkPatch { status: Some("nope".into()), ..Default::default() };
        assert!(!apply_patch(&mut m, &bad));
    }

    #[test]
    fn identifiers() {
        assert_eq!(
            parse_identifier("10.1038/nature14539"),
            Some(Identifier::Doi("10.1038/nature14539".into()))
        );
        assert_eq!(
            parse_identifier("https://doi.org/10.1109/CVPR.2016.90."),
            Some(Identifier::Doi("10.1109/CVPR.2016.90".into()))
        );
        assert_eq!(
            parse_identifier("arXiv:1707.06347v2"),
            Some(Identifier::Arxiv("1707.06347v2".into()))
        );
        assert_eq!(
            parse_identifier("https://arxiv.org/abs/2301.12345"),
            Some(Identifier::Arxiv("2301.12345".into()))
        );
        assert_eq!(
            parse_identifier("https://arxiv.org/pdf/2301.12345.pdf"),
            Some(Identifier::Arxiv("2301.12345".into()))
        );
        assert_eq!(
            parse_identifier("1707.06347"),
            Some(Identifier::Arxiv("1707.06347".into()))
        );
        assert_eq!(
            parse_identifier("10.48550/arXiv.1707.06347"),
            Some(Identifier::Arxiv("1707.06347".into()))
        );
        assert_eq!(parse_identifier("hello world"), None);
    }

    #[test]
    fn crossref_parsing() {
        let v: Value = serde_json::from_str(
            r#"{"title":["Deep <i>learning</i>"],"author":[{"given":"Yann","family":"LeCun"},{"name":"Consortium"}],
                "issued":{"date-parts":[[2015,5,27]]},"container-title":["Nature"],"type":"journal-article",
                "volume":"521","page":"436-444","URL":"https://doi.org/10.1038/nature14539"}"#,
        )
        .unwrap();
        let m = parse_crossref(&v, "10.1038/nature14539");
        assert_eq!(m.title, "Deep learning");
        assert_eq!(m.authors, vec!["Yann LeCun", "Consortium"]);
        assert_eq!(m.year, Some(2015));
        assert_eq!(m.venue, "Nature");
        assert_eq!(m.entry_type, "article");
    }

    #[test]
    fn arxiv_parsing() {
        let xml = r#"<?xml version="1.0" encoding="UTF-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:arxiv="http://arxiv.org/schemas/atom">
  <entry>
    <id>http://arxiv.org/abs/1707.06347v2</id>
    <published>2017-07-20T02:32:33Z</published>
    <title>Proximal Policy
      Optimization Algorithms</title>
    <summary>  We propose a new family of policy gradient methods. </summary>
    <author><name>John Schulman</name></author>
    <author><name>Filip Wolski</name></author>
  </entry>
</feed>"#;
        let m = parse_arxiv(xml, "1707.06347v2").unwrap();
        assert_eq!(m.title, "Proximal Policy Optimization Algorithms");
        assert_eq!(m.authors.len(), 2);
        assert_eq!(m.year, Some(2017));
        assert_eq!(m.arxiv, "1707.06347");
        assert_eq!(m.venue, "arXiv");
    }

    #[test]
    fn meta_roundtrip_uses_abstract_key() {
        let m = PaperMeta {
            abstract_text: "x".into(),
            ..Default::default()
        };
        let s = serde_json::to_string(&m).unwrap();
        assert!(s.contains("\"abstract\":\"x\""));
        assert!(s.contains("\"entryType\""));
    }
}
