//! OneDrive and Dropbox for data-folder sync: sign-in (OAuth 2 with PKCE through the
//! browser and a loopback redirect), the handful of file operations sync.rs needs, and
//! the services' content hashes. Kero asks for the "app folder" permission only, so it
//! sees nothing in the drive except its own folder (Apps/Kero). Refresh tokens live in
//! the OS keychain.

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::config::CloudConfig;
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use base64::engine::general_purpose::{STANDARD, URL_SAFE_NO_PAD};
use base64::Engine;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{Ipv6Addr, TcpListener, TcpStream};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::{AppHandle, State};
use url::Url;

const KEYRING_SERVICE: &str = "app.kero.desktop.cloud";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);

/// App registrations built into this copy of Kero (set at build time).
const BUILTIN_DROPBOX: Option<&str> = option_env!("KERO_DROPBOX_APP_KEY");
const BUILTIN_ONEDRIVE: Option<&str> = option_env!("KERO_ONEDRIVE_CLIENT_ID");

const DBX_AUTH: &str = "https://www.dropbox.com/oauth2/authorize";
const DBX_TOKEN: &str = "https://api.dropboxapi.com/oauth2/token";
const DBX_API: &str = "https://api.dropboxapi.com/2";
const DBX_CONTENT: &str = "https://content.dropboxapi.com/2";
/// Dropbox only accepts redirect URIs registered in advance, so this one is fixed.
const DBX_PORT: u16 = 53682;

const MS_AUTH: &str = "https://login.microsoftonline.com/common/oauth2/v2.0/authorize";
const MS_TOKEN: &str = "https://login.microsoftonline.com/common/oauth2/v2.0/token";
const MS_SCOPES: &str = "offline_access User.Read Files.ReadWrite.AppFolder";
const GRAPH: &str = "https://graph.microsoft.com/v1.0";
const APPROOT: &str = "https://graph.microsoft.com/v1.0/me/drive/special/approot";

/// Largest file sent in one request (Dropbox allows 150 MB; OneDrive's simple upload 4 MB).
pub const DBX_MAX_FILE: u64 = 140 * 1024 * 1024;
const OD_SIMPLE_MAX: usize = 4 * 1024 * 1024;
/// OneDrive upload-session chunks must be multiples of 320 KiB.
const OD_CHUNK: usize = 320 * 1024 * 32;
/// Upper limit for one file in OneDrive sync (read into memory).
pub const OD_MAX_FILE: u64 = 250 * 1024 * 1024;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Provider {
    Dropbox,
    OneDrive,
}

impl Provider {
    pub fn parse(s: &str) -> Option<Self> {
        match s {
            "dropbox" => Some(Self::Dropbox),
            "onedrive" => Some(Self::OneDrive),
            _ => None,
        }
    }
    pub fn id(self) -> &'static str {
        match self {
            Self::Dropbox => "dropbox",
            Self::OneDrive => "onedrive",
        }
    }
    pub fn name(self) -> &'static str {
        match self {
            Self::Dropbox => "Dropbox",
            Self::OneDrive => "OneDrive",
        }
    }
    pub fn max_file(self) -> u64 {
        match self {
            Self::Dropbox => DBX_MAX_FILE,
            Self::OneDrive => OD_MAX_FILE,
        }
    }
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct BuiltinApps {
    pub dropbox: bool,
    pub onedrive: bool,
}

pub fn builtin_apps() -> BuiltinApps {
    BuiltinApps {
        dropbox: BUILTIN_DROPBOX.map_or(false, |s| !s.trim().is_empty()),
        onedrive: BUILTIN_ONEDRIVE.map_or(false, |s| !s.trim().is_empty()),
    }
}

/// The app key / client id to sign in with: your own registration, else the built-in one.
pub fn client_id(cfg: &CloudConfig, p: Provider) -> Result<String> {
    let own = match p {
        Provider::Dropbox => cfg.dropbox_app_key.trim(),
        Provider::OneDrive => cfg.onedrive_client_id.trim(),
    };
    if !own.is_empty() {
        return Ok(own.to_string());
    }
    let built = match p {
        Provider::Dropbox => BUILTIN_DROPBOX,
        Provider::OneDrive => BUILTIN_ONEDRIVE,
    }
    .unwrap_or("")
    .trim()
    .to_string();
    if built.is_empty() {
        bail!(
            "这个版本的 Kero 没有内置 {} 应用，请先在设置里填写自己的 {}",
            p.name(),
            if p == Provider::Dropbox { "App key" } else { "Client ID" }
        );
    }
    Ok(built)
}

fn http() -> &'static reqwest::Client {
    crate::github::http()
}

// ---------------------------------------------------------------- errors

/// An error answer from Dropbox / Microsoft Graph.
#[derive(Debug)]
pub struct CloudError {
    pub status: u16,
    pub message: String,
    pub retry_after: Option<u64>,
    /// The file changed on the other side (version check failed / already exists).
    pub conflict: bool,
    pub not_found: bool,
}

impl std::fmt::Display for CloudError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self.status {
            401 => write!(f, "网盘登录已失效，请在设置 → 同步里重新连接（{}）", self.message),
            429 | 503 => write!(f, "网盘请求太频繁，稍后会自动继续（{}）", self.message),
            507 => write!(f, "网盘空间不足（{}）", self.message),
            _ => write!(f, "网盘返回错误 {}：{}", self.status, self.message),
        }
    }
}

impl std::error::Error for CloudError {}

impl CloudError {
    pub fn is_rate_limit(&self) -> bool {
        self.status == 429 || self.status == 503
    }
}

pub fn is_conflict(e: &anyhow::Error) -> bool {
    e.downcast_ref::<CloudError>().map(|c| c.conflict).unwrap_or(false)
}

pub fn is_not_found(e: &anyhow::Error) -> bool {
    e.downcast_ref::<CloudError>().map(|c| c.not_found).unwrap_or(false)
}

async fn check(resp: reqwest::Response) -> Result<reqwest::Response> {
    let status = resp.status().as_u16();
    if resp.status().is_success() {
        return Ok(resp);
    }
    let retry_after = resp
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<u64>().ok());
    let text = resp.text().await.unwrap_or_default();
    let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
    // Dropbox: {"error_summary": "path/conflict/file/..", "error": {...}}; Graph: {"error": {"code", "message"}}.
    let summary = v["error_summary"].as_str().unwrap_or("").to_string();
    let code = v["error"]["code"].as_str().unwrap_or("").to_string();
    let message = if !summary.is_empty() {
        summary.clone()
    } else if let Some(m) = v["error"]["message"].as_str() {
        format!("{code} {m}").trim().to_string()
    } else if let Some(m) = v["error_description"].as_str() {
        m.to_string()
    } else {
        text.chars().take(300).collect()
    };
    let conflict = status == 412 || (status == 409 && (summary.contains("conflict") || code == "nameAlreadyExists" || summary.is_empty()));
    let not_found = status == 404 || summary.contains("not_found");
    Err(CloudError { status, message, retry_after, conflict: conflict && !not_found, not_found }.into())
}

// ---------------------------------------------------------------- sign-in

fn random_token(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::thread_rng().fill_bytes(&mut buf);
    URL_SAFE_NO_PAD.encode(buf)
}

fn pkce_pair() -> (String, String) {
    let verifier = random_token(48);
    let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
    (verifier, challenge)
}

#[derive(Debug, Deserialize)]
struct TokenResponse {
    access_token: String,
    #[serde(default = "default_expiry")]
    expires_in: u64,
    refresh_token: Option<String>,
}

fn default_expiry() -> u64 {
    3600
}

/// Browser sign-in; returns the tokens.
async fn authorize(app: &AppHandle, p: Provider, client_id: &str) -> Result<TokenResponse> {
    let (listeners, redirect_uri) = match p {
        Provider::Dropbox => {
            let l = TcpListener::bind(("127.0.0.1", DBX_PORT)).with_context(|| format!("无法使用本机端口 {DBX_PORT} 接收 Dropbox 登录回调（是否有另一个程序占用？）"))?;
            (vec![l], format!("http://localhost:{DBX_PORT}/"))
        }
        Provider::OneDrive => {
            let l = TcpListener::bind("127.0.0.1:0").context("无法启动本地登录回调")?;
            let port = l.local_addr()?.port();
            let mut ls = vec![l];
            // The redirect says "localhost", which the iPhone may resolve to ::1 first,
            // so answer there too when the port is free on that side.
            if let Ok(l6) = TcpListener::bind((Ipv6Addr::LOCALHOST, port)) {
                if l6.set_nonblocking(true).is_ok() {
                    ls.push(l6);
                }
            }
            (ls, format!("http://localhost:{port}"))
        }
    };
    let (verifier, challenge) = pkce_pair();
    let state = random_token(16);
    let url = match p {
        Provider::Dropbox => Url::parse_with_params(
            DBX_AUTH,
            &[
                ("client_id", client_id),
                ("response_type", "code"),
                ("redirect_uri", redirect_uri.as_str()),
                ("code_challenge", challenge.as_str()),
                ("code_challenge_method", "S256"),
                ("token_access_type", "offline"),
                ("state", state.as_str()),
            ],
        )?,
        Provider::OneDrive => Url::parse_with_params(
            MS_AUTH,
            &[
                ("client_id", client_id),
                ("response_type", "code"),
                ("redirect_uri", redirect_uri.as_str()),
                ("response_mode", "query"),
                ("scope", MS_SCOPES),
                ("code_challenge", challenge.as_str()),
                ("code_challenge_method", "S256"),
                ("state", state.as_str()),
                ("prompt", "select_account"),
            ],
        )?,
    };
    crate::authweb::open(app, url.as_str())?;

    let name = p.name();
    let code = tauri::async_runtime::spawn_blocking(move || wait_for_code(listeners, &state, name))
        .await
        .map_err(|e| anyhow!("登录回调失败：{e}"));
    crate::authweb::close();
    let code = code??;

    let form: Vec<(&str, &str)> = match p {
        Provider::Dropbox => vec![
            ("code", code.as_str()),
            ("grant_type", "authorization_code"),
            ("client_id", client_id),
            ("code_verifier", verifier.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
        ],
        Provider::OneDrive => vec![
            ("client_id", client_id),
            ("scope", MS_SCOPES),
            ("code", code.as_str()),
            ("redirect_uri", redirect_uri.as_str()),
            ("grant_type", "authorization_code"),
            ("code_verifier", verifier.as_str()),
        ],
    };
    let token_url = if p == Provider::Dropbox { DBX_TOKEN } else { MS_TOKEN };
    let resp = check(http().post(token_url).form(&form).send().await?).await.context("换取登录令牌失败")?;
    Ok(resp.json::<TokenResponse>().await?)
}

/// Wait for the browser to come back on any of the listeners; the first one is the
/// one that must work, the others are extras whose errors are ignored.
fn wait_for_code(listeners: Vec<TcpListener>, expected_state: &str, service: &str) -> Result<String> {
    for l in &listeners {
        l.set_nonblocking(true)?;
    }
    let deadline = Instant::now() + LOGIN_TIMEOUT;
    loop {
        let mut idle = true;
        for (i, listener) in listeners.iter().enumerate() {
            match listener.accept() {
                Ok((stream, _)) => {
                    idle = false;
                    if let Some(code) = read_code(stream, expected_state, service)? {
                        return Ok(code);
                    }
                }
                Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {}
                Err(e) if i == 0 => return Err(e.into()),
                Err(_) => {}
            }
        }
        if idle {
            if crate::authweb::cancelled() {
                bail!("登录已取消");
            }
            if Instant::now() > deadline {
                bail!("登录超时（5 分钟），请重试");
            }
            std::thread::sleep(Duration::from_millis(150));
        }
    }
}

/// One request from the browser: the sign-in code when this is the callback we wait for.
fn read_code(mut stream: TcpStream, expected_state: &str, service: &str) -> Result<Option<String>> {
    stream.set_nonblocking(false)?;
    stream.set_read_timeout(Some(Duration::from_secs(5)))?;
    let mut buf = [0u8; 8192];
    let n = stream.read(&mut buf).unwrap_or(0);
    let request = String::from_utf8_lossy(&buf[..n]);
    let target = request
        .lines()
        .next()
        .and_then(|l| l.split_whitespace().nth(1))
        .unwrap_or("/")
        .to_string();
    let url = Url::parse(&format!("http://127.0.0.1{target}"))?;
    let params: HashMap<String, String> = url.query_pairs().into_owned().collect();
    if let Some(err) = params.get("error") {
        respond(&mut stream, false, "登录已取消，可以关闭此页面。");
        let desc = params.get("error_description").cloned().unwrap_or_default();
        bail!("{service} 登录被取消或拒绝：{err} {desc}");
    }
    match (params.get("code"), params.get("state")) {
        (Some(code), Some(st)) if st == expected_state => {
            respond(&mut stream, true, "登录成功！请回到 Kero。");
            Ok(Some(code.clone()))
        }
        _ => {
            respond(&mut stream, false, "等待登录回调…");
            Ok(None)
        }
    }
}

fn respond(stream: &mut TcpStream, ok: bool, message: &str) {
    let color = if ok { "#2fa36b" } else { "#888" };
    let body = format!(
        "<!doctype html><html><head><meta charset=\"utf-8\"><title>Kero</title></head>\
         <body style=\"font-family:-apple-system,Segoe UI,sans-serif;display:flex;align-items:center;\
         justify-content:center;height:100vh;margin:0;background:#f6f7f9\">\
         <div style=\"text-align:center\"><div style=\"font-size:42px;font-weight:700;color:{color}\">Kero</div>\
         <p style=\"font-size:18px;color:#333\">{message}</p></div></body></html>"
    );
    let status = if ok { "200 OK" } else { "400 Bad Request" };
    let resp = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    );
    let _ = stream.write_all(resp.as_bytes());
    let _ = stream.flush();
}

fn entry(p: Provider) -> Result<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, p.id()).map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

fn store_refresh_token(p: Provider, token: &str) -> Result<()> {
    entry(p)?
        .set_password(token)
        .map_err(|e| anyhow!("无法保存到系统钥匙串：{e}"))
}

fn load_refresh_token(p: Provider) -> Result<String> {
    entry(p)?
        .get_password()
        .map_err(|_| anyhow!("没有找到 {} 的登录信息，请在设置 → 同步里重新连接", p.name()))
}

struct Cached {
    provider: Provider,
    token: String,
    until: Instant,
}

static ACCESS: Mutex<Option<Cached>> = Mutex::new(None);

fn cache(p: Provider, t: &TokenResponse) {
    let life = Duration::from_secs(t.expires_in.saturating_sub(120).max(60));
    *ACCESS.lock().unwrap() = Some(Cached { provider: p, token: t.access_token.clone(), until: Instant::now() + life });
}

pub fn forget_access_token() {
    *ACCESS.lock().unwrap() = None;
}

/// A valid access token (refreshed when needed).
pub async fn access_token(p: Provider, client_id: &str) -> Result<String> {
    if let Some(c) = ACCESS.lock().unwrap().as_ref() {
        if c.provider == p && Instant::now() < c.until {
            return Ok(c.token.clone());
        }
    }
    let refresh = load_refresh_token(p)?;
    let form: Vec<(&str, &str)> = match p {
        Provider::Dropbox => vec![("grant_type", "refresh_token"), ("refresh_token", refresh.as_str()), ("client_id", client_id)],
        Provider::OneDrive => vec![
            ("client_id", client_id),
            ("scope", MS_SCOPES),
            ("refresh_token", refresh.as_str()),
            ("grant_type", "refresh_token"),
        ],
    };
    let url = if p == Provider::Dropbox { DBX_TOKEN } else { MS_TOKEN };
    let resp = check(http().post(url).form(&form).send().await?)
        .await
        .map_err(|e| e.context(format!("{} 登录已失效，请在设置 → 同步里重新连接", p.name())))?;
    let t: TokenResponse = resp.json().await?;
    // Microsoft hands out a new refresh token each time.
    if let Some(r) = t.refresh_token.as_deref().filter(|r| !r.is_empty()) {
        let _ = store_refresh_token(p, r);
    }
    cache(p, &t);
    Ok(t.access_token)
}

async fn account_name(p: Provider, token: &str) -> Result<String> {
    match p {
        Provider::Dropbox => {
            let v: Value = check(
                http()
                    .post(format!("{DBX_API}/users/get_current_account"))
                    .bearer_auth(token)
                    .header("Content-Type", "application/json")
                    .body("null")
                    .send()
                    .await?,
            )
            .await?
            .json()
            .await?;
            let name = v["name"]["display_name"].as_str().unwrap_or("");
            let email = v["email"].as_str().unwrap_or("");
            Ok(join_name(name, email))
        }
        Provider::OneDrive => {
            let v: Value = check(http().get(format!("{GRAPH}/me")).bearer_auth(token).send().await?).await?.json().await?;
            let name = v["displayName"].as_str().unwrap_or("");
            let email = v["mail"].as_str().or_else(|| v["userPrincipalName"].as_str()).unwrap_or("");
            Ok(join_name(name, email))
        }
    }
}

fn join_name(name: &str, email: &str) -> String {
    match (name.is_empty(), email.is_empty()) {
        (false, false) => format!("{name} <{email}>"),
        (false, true) => name.to_string(),
        _ => email.to_string(),
    }
}

// ---------------------------------------------------------------- files

/// A file in the cloud folder.
#[derive(Clone, Debug, PartialEq)]
pub struct RemoteEntry {
    /// Changes only when the content changes (Dropbox rev / OneDrive cTag).
    pub rev: String,
    /// Version to check against when overwriting or deleting (Dropbox rev / OneDrive eTag).
    pub etag: String,
    pub size: u64,
    /// The service's content hash ("" if it gave none).
    pub hash: String,
}

/// What to expect on the other side when writing a file.
pub enum Expect {
    /// The file must not exist yet.
    New,
    /// The file must still be at this version (`RemoteEntry::etag`).
    Version(String),
}

/// JSON for the Dropbox-API-Arg header: HTTP headers must be ASCII.
fn header_json(v: &Value) -> String {
    let mut out = String::new();
    for c in v.to_string().chars() {
        if c.is_ascii() {
            out.push(c);
        } else {
            let mut buf = [0u16; 2];
            for unit in c.encode_utf16(&mut buf) {
                out.push_str(&format!("\\u{unit:04x}"));
            }
        }
    }
    out
}

fn dbx_path(folder: &str, rel: &str) -> String {
    if rel.is_empty() {
        format!("/{folder}")
    } else {
        format!("/{folder}/{rel}")
    }
}

/// approot:/<folder>/<rel>: with each segment percent-encoded.
fn od_item(folder: &str, rel: &str) -> String {
    let mut p = urlencoding::encode(folder).into_owned();
    for seg in rel.split('/').filter(|s| !s.is_empty()) {
        p.push('/');
        p.push_str(&urlencoding::encode(seg));
    }
    format!("{APPROOT}:/{p}:")
}

fn dbx_entry(v: &Value) -> RemoteEntry {
    let rev = v["rev"].as_str().unwrap_or("").to_string();
    RemoteEntry {
        etag: rev.clone(),
        rev,
        size: v["size"].as_u64().unwrap_or(0),
        hash: v["content_hash"].as_str().unwrap_or("").to_string(),
    }
}

fn od_entry(v: &Value) -> RemoteEntry {
    RemoteEntry {
        rev: v["cTag"].as_str().unwrap_or("").to_string(),
        etag: v["eTag"].as_str().unwrap_or("").to_string(),
        size: v["size"].as_u64().unwrap_or(0),
        hash: v["file"]["hashes"]["quickXorHash"].as_str().unwrap_or("").to_string(),
    }
}

/// Create the folder that holds the data folder (fine if it already exists).
pub async fn ensure_folder(p: Provider, token: &str, folder: &str) -> Result<()> {
    let res = match p {
        Provider::Dropbox => {
            check(
                http()
                    .post(format!("{DBX_API}/files/create_folder_v2"))
                    .bearer_auth(token)
                    .json(&json!({ "path": dbx_path(folder, ""), "autorename": false }))
                    .send()
                    .await?,
            )
            .await
        }
        Provider::OneDrive => {
            check(
                http()
                    .post(format!("{APPROOT}/children"))
                    .bearer_auth(token)
                    .json(&json!({ "name": folder, "folder": {}, "@microsoft.graph.conflictBehavior": "fail" }))
                    .send()
                    .await?,
            )
            .await
        }
    };
    match res {
        Ok(_) => Ok(()),
        Err(e) if e.downcast_ref::<CloudError>().map(|c| c.status == 409).unwrap_or(false) => Ok(()),
        Err(e) => Err(e),
    }
}

/// Every file under the folder, by path relative to it ("journal/2026/10/x.md").
pub async fn list(p: Provider, token: &str, folder: &str) -> Result<Vec<(String, RemoteEntry)>> {
    match p {
        Provider::Dropbox => dbx_list(token, folder).await,
        Provider::OneDrive => od_list(token, folder).await,
    }
}

async fn dbx_list(token: &str, folder: &str) -> Result<Vec<(String, RemoteEntry)>> {
    let root = dbx_path(folder, "");
    let skip = root.split('/').count();
    let mut out = Vec::new();
    let mut url = format!("{DBX_API}/files/list_folder");
    let mut body = json!({ "path": root, "recursive": true, "include_deleted": false, "limit": 2000 });
    loop {
        let resp = http().post(&url).bearer_auth(token).json(&body).send().await?;
        let v: Value = match check(resp).await {
            Ok(r) => r.json().await?,
            Err(e) if is_not_found(&e) => return Ok(out),
            Err(e) => return Err(e),
        };
        for e in v["entries"].as_array().into_iter().flatten() {
            if e[".tag"].as_str() != Some("file") {
                continue;
            }
            let Some(display) = e["path_display"].as_str() else { continue };
            let rel = display.split('/').skip(skip).collect::<Vec<_>>().join("/");
            if !rel.is_empty() {
                out.push((rel, dbx_entry(e)));
            }
        }
        if v["has_more"].as_bool() != Some(true) {
            break;
        }
        url = format!("{DBX_API}/files/list_folder/continue");
        body = json!({ "cursor": v["cursor"].as_str().unwrap_or("") });
    }
    Ok(out)
}

const OD_SELECT: &str = "$top=200&$select=id,name,size,file,folder,eTag,cTag";

async fn od_list(token: &str, folder: &str) -> Result<Vec<(String, RemoteEntry)>> {
    let mut out = Vec::new();
    let mut stack: Vec<(String, String)> = vec![(String::new(), format!("{}/children?{OD_SELECT}", od_item(folder, "")))];
    while let Some((prefix, first)) = stack.pop() {
        let mut url = first;
        loop {
            let resp = http().get(&url).bearer_auth(token).send().await?;
            let v: Value = match check(resp).await {
                Ok(r) => r.json().await?,
                Err(e) if is_not_found(&e) && prefix.is_empty() => return Ok(out),
                Err(e) => return Err(e),
            };
            for item in v["value"].as_array().into_iter().flatten() {
                let Some(name) = item["name"].as_str() else { continue };
                let rel = if prefix.is_empty() { name.to_string() } else { format!("{prefix}/{name}") };
                if item.get("folder").is_some() {
                    if let Some(id) = item["id"].as_str() {
                        stack.push((rel, format!("{GRAPH}/me/drive/items/{id}/children?{OD_SELECT}")));
                    }
                } else if item.get("file").is_some() {
                    out.push((rel, od_entry(item)));
                }
            }
            match v["@odata.nextLink"].as_str() {
                Some(next) => url = next.to_string(),
                None => break,
            }
        }
    }
    Ok(out)
}

pub async fn download(p: Provider, token: &str, folder: &str, rel: &str) -> Result<Vec<u8>> {
    let resp = match p {
        Provider::Dropbox => {
            http()
                .post(format!("{DBX_CONTENT}/files/download"))
                .bearer_auth(token)
                .header("Dropbox-API-Arg", header_json(&json!({ "path": dbx_path(folder, rel) })))
                .send()
                .await?
        }
        Provider::OneDrive => http().get(format!("{}/content", od_item(folder, rel))).bearer_auth(token).send().await?,
    };
    Ok(check(resp).await?.bytes().await?.to_vec())
}

/// Write a file; fails with a conflict (`is_conflict`) when the other side doesn't match `expect`.
pub async fn upload(p: Provider, token: &str, folder: &str, rel: &str, bytes: Vec<u8>, expect: Expect) -> Result<RemoteEntry> {
    match p {
        Provider::Dropbox => {
            let mode = match &expect {
                Expect::New => json!("add"),
                Expect::Version(rev) => json!({ ".tag": "update", "update": rev }),
            };
            let arg = json!({ "path": dbx_path(folder, rel), "mode": mode, "autorename": false, "mute": true, "strict_conflict": true });
            let v: Value = check(
                http()
                    .post(format!("{DBX_CONTENT}/files/upload"))
                    .bearer_auth(token)
                    .header("Dropbox-API-Arg", header_json(&arg))
                    .header("Content-Type", "application/octet-stream")
                    .body(bytes)
                    .send()
                    .await?,
            )
            .await?
            .json()
            .await?;
            Ok(dbx_entry(&v))
        }
        Provider::OneDrive if bytes.len() <= OD_SIMPLE_MAX => {
            let mut url = format!("{}/content", od_item(folder, rel));
            if matches!(expect, Expect::New) {
                url.push_str("?@microsoft.graph.conflictBehavior=fail");
            }
            let mut req = http()
                .put(&url)
                .bearer_auth(token)
                .header("Content-Type", "application/octet-stream")
                .body(bytes);
            if let Expect::Version(etag) = &expect {
                req = req.header("If-Match", etag.as_str());
            }
            let v: Value = check(req.send().await?).await?.json().await?;
            Ok(od_entry(&v))
        }
        Provider::OneDrive => {
            let behavior = if matches!(expect, Expect::New) { "fail" } else { "replace" };
            let mut req = http()
                .post(format!("{}/createUploadSession", od_item(folder, rel)))
                .bearer_auth(token)
                .json(&json!({ "item": { "@microsoft.graph.conflictBehavior": behavior } }));
            if let Expect::Version(etag) = &expect {
                req = req.header("If-Match", etag.as_str());
            }
            let s: Value = check(req.send().await?).await?.json().await?;
            let upload_url = s["uploadUrl"].as_str().ok_or_else(|| anyhow!("OneDrive 没有返回上传地址"))?.to_string();
            let total = bytes.len();
            let mut last = Value::Null;
            for (i, chunk) in bytes.chunks(OD_CHUNK).enumerate() {
                let start = i * OD_CHUNK;
                let end = start + chunk.len() - 1;
                // The upload URL carries its own authorization; no bearer token here.
                let resp = http()
                    .put(&upload_url)
                    .header("Content-Range", format!("bytes {start}-{end}/{total}"))
                    .body(chunk.to_vec())
                    .send()
                    .await?;
                let resp = check(resp).await?;
                if end + 1 == total {
                    last = resp.json().await?;
                }
            }
            Ok(od_entry(&last))
        }
    }
}

/// Delete a file if it is still at version `etag` (already gone counts as done).
pub async fn delete(p: Provider, token: &str, folder: &str, rel: &str, etag: &str) -> Result<()> {
    let res = match p {
        Provider::Dropbox => {
            let mut arg = json!({ "path": dbx_path(folder, rel) });
            if !etag.is_empty() {
                arg["parent_rev"] = json!(etag);
            }
            check(http().post(format!("{DBX_API}/files/delete_v2")).bearer_auth(token).json(&arg).send().await?).await
        }
        Provider::OneDrive => {
            let mut req = http().delete(od_item(folder, rel)).bearer_auth(token);
            if !etag.is_empty() {
                req = req.header("If-Match", etag);
            }
            check(req.send().await?).await
        }
    };
    match res {
        Ok(_) => Ok(()),
        Err(e) if is_not_found(&e) => Ok(()),
        Err(e) => Err(e),
    }
}

// ---------------------------------------------------------------- hashes

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/// Dropbox content_hash: SHA-256 over the SHA-256 of each 4 MiB block.
pub fn dropbox_hash(data: &[u8]) -> String {
    let mut outer = Sha256::new();
    for block in data.chunks(4 * 1024 * 1024) {
        outer.update(Sha256::digest(block));
    }
    hex(&outer.finalize())
}

/// OneDrive quickXorHash (base64), after Microsoft's reference implementation.
pub fn quickxor_hash(data: &[u8]) -> String {
    const WIDTH: usize = 160;
    const SHIFT: usize = 11;
    let mut cells = [0u64; 3];
    let n = data.len();
    let mut idx = 0usize;
    let mut off = 0usize;
    for i in 0..n.min(WIDTH) {
        let last = idx == cells.len() - 1;
        let bits = if last { 32 } else { 64 };
        if off + 8 <= bits {
            let mut j = i;
            while j < n {
                cells[idx] ^= (data[j] as u64) << off;
                j += WIDTH;
            }
        } else {
            let idx2 = if last { 0 } else { idx + 1 };
            let low = bits - off;
            let mut x: u8 = 0;
            let mut j = i;
            while j < n {
                x ^= data[j];
                j += WIDTH;
            }
            cells[idx] ^= (x as u64) << off;
            cells[idx2] ^= (x as u64) >> low;
        }
        off += SHIFT;
        while off >= bits {
            idx = if last { 0 } else { idx + 1 };
            off -= bits;
        }
    }
    let mut out = [0u8; 20];
    out[0..8].copy_from_slice(&cells[0].to_le_bytes());
    out[8..16].copy_from_slice(&cells[1].to_le_bytes());
    out[16..20].copy_from_slice(&cells[2].to_le_bytes()[0..4]);
    let len = (n as u64).to_le_bytes();
    for (i, b) in len.iter().enumerate() {
        out[12 + i] ^= b;
    }
    STANDARD.encode(out)
}

/// The service's hash of some bytes, to compare with `RemoteEntry::hash`.
pub fn content_hash(p: Provider, data: &[u8]) -> String {
    match p {
        Provider::Dropbox => dropbox_hash(data),
        Provider::OneDrive => quickxor_hash(data),
    }
}

/// Folder name for the cloud: no slashes, not empty.
pub fn clean_folder(name: &str) -> String {
    let n: String = name.trim().chars().filter(|c| !matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|')).collect();
    let n = n.trim().trim_matches('.').trim().to_string();
    if n.is_empty() {
        "Kero Data".into()
    } else {
        n
    }
}

// ---------------------------------------------------------------- commands

#[tauri::command(async)]
pub async fn cloud_connect(app: AppHandle, state: State<'_, AppState>, provider: String, client_id: String) -> CmdResult<AppInfo> {
    async {
        let p = Provider::parse(&provider).ok_or_else(|| anyhow!("不支持的同步方式：{provider}"))?;
        let own = client_id.trim().to_string();
        state.update_config(|c| match p {
            Provider::Dropbox => c.cloud.dropbox_app_key = own.clone(),
            Provider::OneDrive => c.cloud.onedrive_client_id = own.clone(),
        })?;
        let cfg = state.config_snapshot();
        let id = client_id_for(&cfg.cloud, p)?;
        let tokens = authorize(&app, p, &id).await?;
        let refresh = tokens
            .refresh_token
            .clone()
            .filter(|r| !r.is_empty())
            .ok_or_else(|| anyhow!("{} 没有返回长期有效的登录令牌，请重试", p.name()))?;
        store_refresh_token(p, &refresh)?;
        cache(p, &tokens);
        let account = account_name(p, &tokens.access_token).await.unwrap_or_default();
        let folder = clean_folder(&cfg.cloud.folder);
        ensure_folder(p, &tokens.access_token, &folder).await?;
        let cfg = state.update_config(|c| {
            c.cloud.provider = p.id().to_string();
            c.cloud.connected = true;
            c.cloud.account_provider = p.id().to_string();
            c.cloud.account = account.clone();
            c.cloud.folder = folder.clone();
            if c.github.device_name.trim().is_empty() {
                c.github.device_name = crate::github::default_device_name();
            }
        })?;
        crate::sync::refresh_status(&cfg);
        crate::sync::request_soon(&app);
        Ok(AppInfo::from_config(&cfg))
    }
    .await
    .map_err(to_err)
}

fn client_id_for(cfg: &CloudConfig, p: Provider) -> Result<String> {
    client_id(cfg, p)
}

#[tauri::command(async)]
pub fn cloud_disconnect(state: State<'_, AppState>) -> CmdResult<AppInfo> {
    let current = state.config_snapshot().cloud;
    if let Some(p) = Provider::parse(&current.account_provider) {
        if let Ok(e) = entry(p) {
            let _ = e.delete_credential();
        }
    }
    forget_access_token();
    let cfg = state
        .update_config(|c| {
            c.cloud.connected = false;
            c.cloud.account.clear();
            c.cloud.account_provider.clear();
        })
        .map_err(to_err)?;
    crate::sync::refresh_status(&cfg);
    Ok(AppInfo::from_config(&cfg))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncSettingsInput {
    /// "github", "onedrive" or "dropbox".
    pub provider: String,
    pub folder: String,
    pub auto_sync: bool,
    pub interval_min: u32,
    pub sync_pdfs: bool,
    pub device_name: String,
}

/// Choose the sync service and the options shared by all of them.
#[tauri::command(async)]
pub fn sync_settings(app: AppHandle, state: State<'_, AppState>, input: SyncSettingsInput) -> CmdResult<AppInfo> {
    let provider = match input.provider.as_str() {
        "onedrive" | "dropbox" => input.provider.clone(),
        _ => "github".to_string(),
    };
    let cfg = state
        .update_config(|c| {
            if c.cloud.provider != provider {
                forget_access_token();
            }
            c.cloud.provider = provider.clone();
            c.cloud.folder = clean_folder(&input.folder);
            c.github.auto_sync = input.auto_sync;
            c.github.interval_min = input.interval_min.clamp(1, 24 * 60);
            c.github.sync_pdfs = input.sync_pdfs;
            let name = input.device_name.trim();
            c.github.device_name = if name.is_empty() { crate::github::default_device_name() } else { name.to_string() };
        })
        .map_err(to_err)?;
    crate::sync::refresh_status(&cfg);
    crate::sync::request_soon(&app);
    Ok(AppInfo::from_config(&cfg))
}

/// Where to look at the synced folder in a browser.
#[tauri::command(async)]
pub async fn cloud_web_url(state: State<'_, AppState>) -> CmdResult<String> {
    async {
        let cfg = state.config_snapshot().cloud;
        let p = Provider::parse(&cfg.provider).ok_or_else(|| anyhow!("没有使用网盘同步"))?;
        match p {
            Provider::Dropbox => Ok("https://www.dropbox.com/home/Apps".to_string()),
            Provider::OneDrive => {
                let id = client_id(&cfg, p)?;
                let token = access_token(p, &id).await?;
                let v: Value = check(http().get(od_item(&cfg.folder, "")).bearer_auth(&token).send().await?).await?.json().await?;
                Ok(v["webUrl"].as_str().unwrap_or("https://onedrive.live.com/").to_string())
            }
        }
    }
    .await
    .map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quickxor_matches_known_values() {
        assert_eq!(quickxor_hash(b""), "AAAAAAAAAAAAAAAAAAAAAAAAAAA=");
        assert_eq!(quickxor_hash(&[0x4a]), "SgAAAAAAAAAAAAAAAQAAAAAAAAA=");
        assert_eq!(quickxor_hash(&[0xb5, 0xb4]), "taAFAAAAAAAAAAAAAgAAAAAAAAA=");
    }

    #[test]
    fn dropbox_hash_of_empty_file() {
        assert_eq!(dropbox_hash(b""), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    }

    #[test]
    fn header_json_is_ascii() {
        let s = header_json(&json!({ "path": "/Kero Data/日报.md" }));
        assert!(s.is_ascii());
        assert!(s.contains("\\u65e5"));
    }

    #[test]
    fn onedrive_paths_are_encoded() {
        assert_eq!(od_item("Kero Data", "a b/c#.md"), format!("{APPROOT}:/Kero%20Data/a%20b/c%23.md:"));
        assert_eq!(od_item("Kero Data", ""), format!("{APPROOT}:/Kero%20Data:"));
    }

    #[test]
    fn folder_names_are_cleaned() {
        assert_eq!(clean_folder(" a/b "), "ab");
        assert_eq!(clean_folder(""), "Kero Data");
    }
}
