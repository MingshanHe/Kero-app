//! Kero Connector (v0.18): the browser extension saves the paper on the open web page — its
//! metadata and the PDF, downloaded with the browser's own sign-ins — into the library.
//!
//! A tiny HTTP endpoint on 127.0.0.1 (port 23120, or the next free one up to 23124), only while
//! Kero runs. Requests from web pages are refused: a request that carries an `Origin` must come
//! from a browser extension (`chrome-extension://…`), and the `Host` must be the loopback address
//! (DNS rebinding). It can be switched off in Settings (ui pref `connectorOff`).
//!
//! ```text
//! GET  /ping                 → { app, version, ready }
//! GET  /collections          → [{ id, name, parent }]
//! POST /import   (JSON)      → { id, duplicate, hasPdf, title }
//! POST /pdf?id=…  (raw PDF)  → { ok, size }
//! ```

use crate::library::{self, PaperMeta};
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::atomic::{AtomicU16, Ordering};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub const FIRST_PORT: u16 = 23120;
pub const LAST_PORT: u16 = 23124;
/// Largest PDF the extension may send.
const MAX_BODY: usize = 300 * 1024 * 1024;

static PORT: AtomicU16 = AtomicU16::new(0);
/// The last extension that talked to Kero.
static LAST: Mutex<Option<LastClient>> = Mutex::new(None);

#[derive(Clone, Default)]
struct LastClient {
    origin: String,
    /// "chrome", "edge"…
    client: String,
    /// The extension's version ("" = 1.0, which didn't send it).
    version: String,
    at: String,
}

/// "chrome/1.1.0" → ("chrome", "1.1.0"); "chrome" → ("chrome", "").
fn split_client(header: &str) -> (String, String) {
    let h: String = header.trim().chars().take(60).collect();
    match h.split_once('/') {
        Some((c, v)) if v.chars().all(|ch| ch.is_ascii_digit() || ch == '.') => (c.to_string(), v.to_string()),
        _ => (h, String::new()),
    }
}

/// Start listening (desktop, once at startup).
pub fn start(app: AppHandle) {
    std::thread::spawn(move || {
        for port in FIRST_PORT..=LAST_PORT {
            match TcpListener::bind(("127.0.0.1", port)) {
                Ok(listener) => {
                    PORT.store(port, Ordering::Relaxed);
                    crate::kinfo!("connector listening on 127.0.0.1:{port}");
                    for stream in listener.incoming().flatten() {
                        let app = app.clone();
                        std::thread::spawn(move || {
                            if let Err(e) = handle(stream, &app, port) {
                                crate::klog!("connector request failed: {e:#}");
                            }
                        });
                    }
                    return;
                }
                Err(_) => continue,
            }
        }
        crate::klog!("connector: ports {FIRST_PORT}-{LAST_PORT} are all in use");
    });
}

// ---------------------------------------------------------------- HTTP

struct Request {
    method: String,
    path: String,
    query: String,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl Request {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k == name).map(|(_, v)| v.as_str())
    }
    fn param(&self, name: &str) -> Option<String> {
        self.query.split('&').find_map(|kv| {
            let (k, v) = kv.split_once('=')?;
            (k == name).then(|| urlencoding::decode(v).map(|s| s.into_owned()).unwrap_or_default())
        })
    }
}

fn read_request(stream: &mut TcpStream) -> Result<Request> {
    stream.set_read_timeout(Some(Duration::from_secs(120)))?;
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut line = String::new();
    reader.read_line(&mut line)?;
    let mut parts = line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let target = parts.next().unwrap_or("/").to_string();
    let (path, query) = match target.split_once('?') {
        Some((p, q)) => (p.to_string(), q.to_string()),
        None => (target, String::new()),
    };
    let mut headers = Vec::new();
    let mut head_bytes = 0usize;
    loop {
        let mut h = String::new();
        let n = reader.read_line(&mut h)?;
        head_bytes += n;
        if n == 0 || h == "\r\n" || h == "\n" {
            break;
        }
        if head_bytes > 32 * 1024 {
            bail!("headers too large");
        }
        if let Some((k, v)) = h.split_once(':') {
            headers.push((k.trim().to_ascii_lowercase(), v.trim().to_string()));
        }
    }
    let len: usize = headers.iter().find(|(k, _)| k == "content-length").and_then(|(_, v)| v.parse().ok()).unwrap_or(0);
    if len > MAX_BODY {
        bail!("body too large");
    }
    let mut body = vec![0u8; len];
    reader.read_exact(&mut body)?;
    Ok(Request { method, path, query, headers, body })
}

fn respond(stream: &mut TcpStream, code: u16, origin: Option<&str>, body: &Value) -> Result<()> {
    let text = serde_json::to_string(body)?;
    let reason = match code {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        403 => "Forbidden",
        404 => "Not Found",
        503 => "Service Unavailable",
        _ => "Error",
    };
    let mut head = format!("HTTP/1.1 {code} {reason}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n", text.len());
    if let Some(o) = origin {
        head.push_str(&format!(
            "Access-Control-Allow-Origin: {o}\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nAccess-Control-Allow-Headers: Content-Type, X-Kero-Client\r\nAccess-Control-Allow-Private-Network: true\r\nVary: Origin\r\n"
        ));
    }
    head.push_str("\r\n");
    stream.write_all(head.as_bytes())?;
    stream.write_all(text.as_bytes())?;
    stream.flush()?;
    Ok(())
}

/// Browser-extension origins (Chrome, Edge, Brave… use chrome-extension://).
pub fn extension_origin(origin: &str) -> bool {
    ["chrome-extension://", "moz-extension://", "safari-web-extension://", "extension://"].iter().any(|p| origin.starts_with(p))
}

/// Host header of a loopback request ("127.0.0.1:23120", "localhost:23120").
pub fn loopback_host(host: &str, port: u16) -> bool {
    host == format!("127.0.0.1:{port}") || host == format!("localhost:{port}") || host == format!("[::1]:{port}")
}

fn handle(mut stream: TcpStream, app: &AppHandle, port: u16) -> Result<()> {
    let req = match read_request(&mut stream) {
        Ok(r) => r,
        Err(e) => return respond(&mut stream, 400, None, &json!({ "error": format!("{e:#}") })),
    };
    let origin = req.header("origin").map(|s| s.to_string());
    // Web pages (and DNS-rebinding tricks) are turned away.
    if let Some(o) = &origin {
        if !extension_origin(o) {
            return respond(&mut stream, 403, None, &json!({ "error": "only the Kero browser extension may connect" }));
        }
    }
    if !req.header("host").map(|h| loopback_host(h, port)).unwrap_or(false) {
        return respond(&mut stream, 403, None, &json!({ "error": "bad host" }));
    }
    let cors = origin.as_deref();
    if req.method == "OPTIONS" {
        return respond(&mut stream, 204, cors, &json!({}));
    }
    let state = app.state::<AppState>();
    if state.config_snapshot().ui.get("connectorOff").and_then(|v| v.as_bool()).unwrap_or(false) {
        return respond(&mut stream, 503, cors, &json!({ "error": "disabled", "message": "Kero 设置里关掉了浏览器插件连接" }));
    }
    // The extension names itself (and, from 1.1, its version) on every request; GET requests from an
    // extension carry no Origin, so this is also how a plain /ping is recognised.
    if let Some(h) = req.header("x-kero-client") {
        let (client, version) = split_client(h);
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        let prev_origin = last.as_ref().map(|l| l.origin.clone()).unwrap_or_default();
        *last = Some(LastClient {
            origin: origin.clone().unwrap_or(prev_origin),
            client,
            version,
            at: chrono::Local::now().to_rfc3339(),
        });
    }
    let result: Result<Value> = match (req.method.as_str(), req.path.as_str()) {
        ("GET", "/ping") => Ok(json!({
            "app": "Kero",
            "version": env!("CARGO_PKG_VERSION"),
            "connector": 1,
            "ready": state.require_root().is_ok(),
        })),
        ("GET", "/collections") => collections(&state),
        ("POST", "/import") => import(app, &state, &req.body),
        ("POST", "/pdf") => attach_pdf(app, &state, req.param("id").unwrap_or_default(), &req.body, req.param("name")),
        ("POST", "/scholar") => scholar(&state, &req.body),
        _ => return respond(&mut stream, 404, cors, &json!({ "error": "not found" })),
    };
    match result {
        Ok(v) => respond(&mut stream, 200, cors, &v),
        Err(e) => respond(&mut stream, 400, cors, &json!({ "error": format!("{e:#}") })),
    }
}

// ---------------------------------------------------------------- endpoints

/// A Google Scholar profile the user opened in their own browser (extension 1.1): "this is me"
/// or "follow this author". Kept as plain JSON in the data folder (scholar/, synced); Kero itself
/// never visits Google Scholar.
fn scholar(state: &AppState, body: &[u8]) -> Result<Value> {
    // A profile page is a few hundred KB at most.
    if body.len() > 2 * 1024 * 1024 {
        bail!("too large");
    }
    let v: Value = serde_json::from_slice(body).context("bad JSON")?;
    let action = v.get("action").and_then(|a| a.as_str()).unwrap_or("").to_string();
    let mut profile = v.get("profile").cloned().filter(|p| p.is_object()).context("no profile")?;
    let user = profile.get("user").and_then(|u| u.as_str()).unwrap_or("").to_string();
    if !valid_scholar_user(&user) {
        bail!("bad profile id");
    }
    if let Some(o) = profile.as_object_mut() {
        o.insert("importedAt".into(), json!(chrono::Local::now().to_rfc3339()));
        o.remove("kind");
    }
    let dir = state.require_root()?.join("scholar");
    std::fs::create_dir_all(&dir)?;
    match action.as_str() {
        "me" => crate::fsutil::write_atomic(&dir.join("google-me.json"), serde_json::to_string_pretty(&profile)?.as_bytes())?,
        "follow" => {
            let path = dir.join("google-follows.json");
            let mut list: Vec<Value> = std::fs::read(&path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
            // Following needs who it is, not their whole list of papers.
            if let Some(o) = profile.as_object_mut() {
                o.remove("papers");
            }
            list.retain(|x| x.get("user").and_then(|u| u.as_str()) != Some(user.as_str()));
            list.push(profile);
            crate::fsutil::write_atomic(&path, serde_json::to_string_pretty(&list)?.as_bytes())?;
        }
        _ => bail!("unknown action"),
    }
    Ok(json!({ "ok": true, "action": action }))
}

/// Scholar profile ids look like "qc6CJjYAAAAJ".
fn valid_scholar_user(u: &str) -> bool {
    !u.is_empty() && u.len() <= 40 && u.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

fn collections(state: &AppState) -> Result<Value> {
    let path = library::library_root(state)?.join("collections.json");
    let raw = std::fs::read_to_string(path).unwrap_or_else(|_| "[]".into());
    let v: Value = serde_json::from_str(&raw).unwrap_or(Value::Array(vec![]));
    let list = match &v {
        Value::Array(a) => a.clone(),
        Value::Object(o) => o.get("collections").and_then(|x| x.as_array()).cloned().unwrap_or_default(),
        _ => vec![],
    };
    Ok(Value::Array(
        list.iter()
            .filter_map(|c| {
                let id = c.get("id")?.as_str()?;
                Some(json!({ "id": id, "name": c.get("name").and_then(|x| x.as_str()).unwrap_or(""), "parent": c.get("parent").and_then(|x| x.as_str()) }))
            })
            .collect(),
    ))
}

#[derive(Deserialize, Default)]
#[serde(rename_all = "camelCase", default)]
pub struct Incoming {
    pub title: String,
    pub authors: Vec<String>,
    pub year: Option<i32>,
    pub venue: String,
    pub entry_type: String,
    pub volume: String,
    pub issue: String,
    pub pages: String,
    pub publisher: String,
    pub issn: String,
    pub doi: String,
    pub arxiv: String,
    pub url: String,
    #[serde(rename = "abstract")]
    pub abstract_text: String,
    pub tags: Vec<String>,
    pub collections: Vec<String>,
    /// Add even if the library seems to have it already.
    pub force: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Imported {
    id: String,
    title: String,
    duplicate: bool,
    has_pdf: bool,
}

/// "10.1109/TRO.2024.123" (lower case, no URL prefix).
pub fn norm_doi(s: &str) -> String {
    let t = s.trim().to_lowercase();
    let t = t.trim_start_matches("https://doi.org/").trim_start_matches("http://doi.org/").trim_start_matches("doi:").trim();
    t.trim_end_matches(['.', ',', ';']).to_string()
}

/// "2410.01234v2" → "2410.01234".
pub fn norm_arxiv(s: &str) -> String {
    let t = s.trim().to_lowercase();
    let t = t.trim_start_matches("arxiv:");
    match t.rfind('v') {
        Some(i) if i > 0 && t[i + 1..].chars().all(|c| c.is_ascii_digit()) && !t[i + 1..].is_empty() => t[..i].to_string(),
        _ => t.to_string(),
    }
}

pub fn norm_title(s: &str) -> String {
    s.to_lowercase().chars().filter(|c| c.is_alphanumeric()).collect()
}

/// The library entry this paper already is (same DOI, arXiv id or title).
pub fn find_duplicate<'a>(existing: &'a [PaperMeta], m: &Incoming) -> Option<&'a PaperMeta> {
    let doi = norm_doi(&m.doi);
    let ax = norm_arxiv(&m.arxiv);
    let title = norm_title(&m.title);
    existing.iter().find(|p| {
        (!doi.is_empty() && norm_doi(&p.doi) == doi)
            || (!ax.is_empty() && norm_arxiv(&p.arxiv) == ax)
            || (title.len() >= 12 && norm_title(&p.title) == title)
    })
}

fn fill(dst: &mut String, src: &str) {
    if dst.trim().is_empty() && !src.trim().is_empty() {
        *dst = src.trim().to_string();
    }
}

fn import(app: &AppHandle, state: &AppState, body: &[u8]) -> Result<Value> {
    let mut m: Incoming = serde_json::from_slice(body).context("论文信息格式不对")?;
    let lib = library::library_root(state)?;
    std::fs::create_dir_all(&lib)?;
    // Fill what the page didn't say from Crossref / arXiv.
    let lookup = if !m.doi.trim().is_empty() {
        tauri::async_runtime::block_on(library::crossref(&state.http, &norm_doi(&m.doi))).ok()
    } else if !m.arxiv.trim().is_empty() {
        tauri::async_runtime::block_on(library::arxiv(&state.http, &norm_arxiv(&m.arxiv))).ok()
    } else {
        None
    };
    if let Some(f) = &lookup {
        fill(&mut m.title, &f.title);
        if m.authors.is_empty() {
            m.authors = f.authors.clone();
        }
        if m.year.is_none() {
            m.year = f.year;
        }
        fill(&mut m.venue, &f.venue);
        fill(&mut m.entry_type, &f.entry_type);
        fill(&mut m.volume, &f.volume);
        fill(&mut m.issue, &f.issue);
        fill(&mut m.pages, &f.pages);
        fill(&mut m.publisher, &f.publisher);
        fill(&mut m.issn, &f.issn);
        fill(&mut m.abstract_text, &f.abstract_text);
        fill(&mut m.doi, &f.doi);
        fill(&mut m.arxiv, &f.arxiv);
    }
    let existing = library::list_all(&lib);
    if !m.force {
        if let Some(p) = find_duplicate(&existing, &m) {
            return Ok(serde_json::to_value(Imported { id: p.id.clone(), title: p.title.clone(), duplicate: true, has_pdf: p.pdf.is_some() })?);
        }
    }
    let title = if m.title.trim().is_empty() { m.url.rsplit('/').next().unwrap_or("Untitled").to_string() } else { m.title.trim().to_string() };
    let id = library::new_id(&format!("{}{}{}", m.doi, m.arxiv, title));
    let dir = lib.join(&id);
    std::fs::create_dir_all(&dir)?;
    let ts = library::now();
    let meta = PaperMeta {
        id: id.clone(),
        title: title.clone(),
        authors: m.authors.iter().map(|a| a.trim().to_string()).filter(|a| !a.is_empty()).collect(),
        year: m.year,
        venue: m.venue.trim().to_string(),
        entry_type: if m.entry_type.is_empty() { "article".into() } else { m.entry_type.clone() },
        volume: m.volume.clone(),
        issue: m.issue.clone(),
        pages: m.pages.clone(),
        publisher: m.publisher.clone(),
        issn: m.issn.clone(),
        doi: norm_doi(&m.doi),
        arxiv: norm_arxiv(&m.arxiv),
        url: m.url.clone(),
        abstract_text: m.abstract_text.trim().to_string(),
        tags: m.tags.iter().map(|t| t.trim().to_string()).filter(|t| !t.is_empty()).collect(),
        collections: m.collections.clone(),
        status: "unread".into(),
        added_at: ts.clone(),
        updated_at: ts,
        ..Default::default()
    };
    library::write_meta(&dir, &meta)?;
    let _ = app.emit("connector-imported", json!({ "id": id, "title": title, "pdf": false }));
    Ok(serde_json::to_value(Imported { id, title, duplicate: false, has_pdf: false })?)
}

fn attach_pdf(app: &AppHandle, state: &AppState, id: String, body: &[u8], name: Option<String>) -> Result<Value> {
    if !crate::vault::is_paper_id(&id) {
        bail!("无效的文献 ID");
    }
    if body.len() < 5 || &body[..5] != b"%PDF-" {
        bail!("下载到的不是 PDF（可能需要登录或人机验证）");
    }
    let dir = library::library_root(state)?.join(&id);
    let mut meta = library::read_meta(&dir).ok_or_else(|| anyhow!("文献不存在：{id}"))?;
    crate::fsutil::write_atomic(&dir.join(library::PDF_NAME), body)?;
    meta.pdf = Some(library::PDF_NAME.into());
    meta.sha256 = format!("{:x}", Sha256::digest(body));
    meta.original_name = name.unwrap_or_default().chars().take(120).collect();
    meta.updated_at = library::now();
    library::write_meta(&dir, &meta)?;
    // A PDF without details yet (saved from a PDF tab): the app looks for its DOI / arXiv id.
    let needs_identify = meta.doi.is_empty() && meta.arxiv.is_empty() && meta.authors.is_empty();
    let _ = app.emit("connector-imported", json!({ "id": id, "title": meta.title, "pdf": true, "identify": needs_identify }));
    Ok(json!({ "ok": true, "size": body.len() }))
}

// ---------------------------------------------------------------- commands

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConnectorStatus {
    /// 0 = not listening.
    pub port: u16,
    pub last_origin: String,
    pub last_client: String,
    /// Version of the extension that last connected ("" = 1.0 or none yet).
    pub last_version: String,
    /// When it last connected (RFC 3339, "" = not since Kero started).
    pub last_at: String,
}

#[tauri::command]
pub fn connector_status() -> ConnectorStatus {
    let last = LAST.lock().unwrap_or_else(|e| e.into_inner()).clone().unwrap_or_default();
    ConnectorStatus {
        port: PORT.load(Ordering::Relaxed),
        last_origin: last.origin,
        last_client: last.client,
        last_version: last.version,
        last_at: last.at,
    }
}

/// The extension's files, built into Kero (written out for "Load unpacked").
const EXTENSION: &[(&str, &[u8])] = &[
    ("manifest.json", include_bytes!("../../browser-extension/manifest.json")),
    ("background.js", include_bytes!("../../browser-extension/background.js")),
    ("extract.js", include_bytes!("../../browser-extension/extract.js")),
    ("popup.html", include_bytes!("../../browser-extension/popup.html")),
    ("popup.css", include_bytes!("../../browser-extension/popup.css")),
    ("popup.js", include_bytes!("../../browser-extension/popup.js")),
    ("i18n.js", include_bytes!("../../browser-extension/i18n.js")),
    ("_locales/en/messages.json", include_bytes!("../../browser-extension/_locales/en/messages.json")),
    ("_locales/zh_CN/messages.json", include_bytes!("../../browser-extension/_locales/zh_CN/messages.json")),
    ("_locales/ja/messages.json", include_bytes!("../../browser-extension/_locales/ja/messages.json")),
    ("_locales/ko/messages.json", include_bytes!("../../browser-extension/_locales/ko/messages.json")),
    ("icons/icon16.png", include_bytes!("../../browser-extension/icons/icon16.png")),
    ("icons/icon32.png", include_bytes!("../../browser-extension/icons/icon32.png")),
    ("icons/icon48.png", include_bytes!("../../browser-extension/icons/icon48.png")),
    ("icons/icon128.png", include_bytes!("../../browser-extension/icons/icon128.png")),
];

/// The extension version built into this Kero (from its manifest).
pub fn extension_version() -> String {
    let manifest: Value = serde_json::from_slice(EXTENSION[0].1).unwrap_or(Value::Null);
    manifest.get("version").and_then(|v| v.as_str()).unwrap_or("").to_string()
}

#[tauri::command]
pub fn connector_extension_version() -> String {
    extension_version()
}

/// Write the extension into `<dir>/Kero-Connector` (replacing an older copy); returns that folder.
#[tauri::command(async)]
pub fn connector_export_extension(dir: String) -> crate::commands::CmdResult<String> {
    (|| -> Result<String> {
        let base = std::path::PathBuf::from(&dir);
        if !base.is_dir() {
            bail!("文件夹不存在：{dir}");
        }
        let out = base.join("Kero-Connector");
        for (name, bytes) in EXTENSION {
            let path = name.split('/').fold(out.clone(), |p, seg| p.join(seg));
            if let Some(parent) = path.parent() {
                std::fs::create_dir_all(parent)?;
            }
            std::fs::write(&path, bytes).with_context(|| format!("无法写入 {}", path.display()))?;
        }
        Ok(out.display().to_string())
    })()
    .map_err(crate::commands::to_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scholar_ids() {
        assert!(valid_scholar_user("qc6CJjYAAAAJ"));
        assert!(!valid_scholar_user(""));
        assert!(!valid_scholar_user("../x"));
        assert!(!valid_scholar_user(&"a".repeat(41)));
    }

    #[test]
    fn client_header() {
        assert_eq!(split_client("chrome/1.1.0"), ("chrome".into(), "1.1.0".into()));
        assert_eq!(split_client("chrome"), ("chrome".into(), String::new()));
        assert_eq!(split_client("edge/x y"), ("edge/x y".into(), String::new()));
    }

    #[test]
    fn origins_and_hosts() {
        assert!(extension_origin("chrome-extension://abcdefghijklmnop"));
        assert!(extension_origin("moz-extension://1234"));
        assert!(!extension_origin("https://evil.example"));
        assert!(!extension_origin("null"));
        assert!(loopback_host("127.0.0.1:23120", 23120));
        assert!(loopback_host("localhost:23120", 23120));
        assert!(!loopback_host("evil.example:23120", 23120));
        assert!(!loopback_host("127.0.0.1:80", 23120));
    }

    #[test]
    fn identifiers() {
        assert_eq!(norm_doi("https://doi.org/10.1109/TRO.2024.123."), "10.1109/tro.2024.123");
        assert_eq!(norm_arxiv("arXiv:2410.01234v2"), "2410.01234");
        assert_eq!(norm_arxiv("2410.01234"), "2410.01234");
        let existing = vec![PaperMeta { id: "p-1".into(), title: "Learning Stable Grasps".into(), doi: "10.1/ABC".into(), ..Default::default() }];
        let m = Incoming { doi: "https://doi.org/10.1/abc".into(), ..Default::default() };
        assert_eq!(find_duplicate(&existing, &m).map(|p| p.id.as_str()), Some("p-1"));
        let m = Incoming { title: "Learning  stable grasps!".into(), ..Default::default() };
        assert_eq!(find_duplicate(&existing, &m).map(|p| p.id.as_str()), Some("p-1"));
        let m = Incoming { title: "Something else entirely".into(), ..Default::default() };
        assert!(find_duplicate(&existing, &m).is_none());
    }

    #[test]
    fn extension_is_embedded() {
        assert!(!extension_version().is_empty());
        let manifest: Value = serde_json::from_slice(EXTENSION[0].1).unwrap();
        assert_eq!(manifest["manifest_version"], 3);
    }
}
