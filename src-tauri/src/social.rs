//! Pet friends without a server: GitHub is the post office.
//!
//! - Sign-in: the Kero GitHub App (installed only on Kero-Agent/pet-plaza), device flow. The token
//!   can only touch that repository; it lives in the system keychain and is refreshed without a
//!   client secret (allowed for device-flow tokens).
//! - Each pet's home is an issue in pet-plaza; its body is the public pet card. Friends leave
//!   messages as comments, sealed with the receiver's public key (X25519 + XSalsa20-Poly1305), so
//!   only the receiver can read them. The keys live in the data folder (social/identity.json),
//!   so all of your computers can read your messages.
//! - Only calls to pet-plaza (and /user) are made with the token; the frontend can't reach
//!   anything else through here.

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use crypto_box::aead::{Aead, AeadCore};
use crypto_box::{PublicKey, SalsaBox, SecretKey};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::time::Duration;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

pub const REPO: &str = "Kero-Agent/pet-plaza";
/// The Kero GitHub App (Kero-Agent), when built in. Otherwise it comes from the plaza's
/// `app.json` (so pet friends can open without a new release); `socialClientId` in the config
/// overrides both. A Client ID is public: it identifies the App, it grants nothing.
const CLIENT_ID: &str = "";
const KEYRING_SERVICE: &str = "app.kero.desktop.social";
const IDENTITY: &str = "social/identity.json";

/// The Client ID read from the plaza, and when it was last looked for (unix seconds).
static PLAZA_CLIENT: std::sync::Mutex<(String, i64)> = std::sync::Mutex::new((String::new(), 0));

pub fn valid_client_id(s: &str) -> bool {
    (8..=40).contains(&s.len()) && s.starts_with("Iv") && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '.')
}

fn client_id(state: &AppState) -> String {
    let cfg = state.config_snapshot();
    let over = cfg.ui.get("socialClientId").and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
    if !over.is_empty() {
        return over;
    }
    if !CLIENT_ID.is_empty() {
        return CLIENT_ID.to_string();
    }
    PLAZA_CLIENT.lock().unwrap_or_else(|e| e.into_inner()).0.clone()
}

/// The Client ID, asking the plaza (at most every 10 minutes) when none is known yet.
async fn ensure_client_id(state: &AppState) -> String {
    let id = client_id(state);
    if !id.is_empty() {
        return id;
    }
    {
        let mut g = PLAZA_CLIENT.lock().unwrap_or_else(|e| e.into_inner());
        if now() - g.1 < 600 {
            return String::new();
        }
        g.1 = now();
    }
    let found = plaza_file("app.json")
        .await
        .ok()
        .and_then(|t| serde_json::from_str::<Value>(&t).ok())
        .and_then(|v| v.get("clientId").and_then(|c| c.as_str()).map(|c| c.trim().to_string()))
        .filter(|c| valid_client_id(c))
        .unwrap_or_default();
    PLAZA_CLIENT.lock().unwrap_or_else(|e| e.into_inner()).0 = found.clone();
    found
}

// ---------------------------------------------------------------- the token (keychain)

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
struct Token {
    access: String,
    refresh: String,
    /// Unix seconds; 0 = doesn't expire.
    expires_at: i64,
    login: String,
}

fn entry() -> Result<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, "github").map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

fn load_token() -> Option<Token> {
    let s = entry().ok()?.get_password().ok()?;
    serde_json::from_str(&s).ok()
}

fn save_token(t: &Token) -> Result<()> {
    entry()?.set_password(&serde_json::to_string(t)?).map_err(|e| anyhow!("无法保存到系统钥匙串：{e}"))
}

fn now() -> i64 {
    chrono::Utc::now().timestamp()
}

fn token_from(v: &Value, login: &str) -> Option<Token> {
    let access = v.get("access_token")?.as_str()?.to_string();
    let expires_in = v.get("expires_in").and_then(|x| x.as_i64()).unwrap_or(0);
    Some(Token {
        access,
        refresh: v.get("refresh_token").and_then(|x| x.as_str()).unwrap_or("").to_string(),
        expires_at: if expires_in > 0 { now() + expires_in } else { 0 },
        login: login.to_string(),
    })
}

async fn refresh(state: &AppState, t: &Token) -> Result<Token> {
    if t.refresh.is_empty() {
        bail!("GitHub 登录已过期，请重新登录");
    }
    let v: Value = crate::github::http()
        .post("https://github.com/login/oauth/access_token")
        .header("Accept", "application/json")
        .form(&[("client_id", client_id(state).as_str()), ("grant_type", "refresh_token"), ("refresh_token", t.refresh.as_str())])
        .send()
        .await?
        .json()
        .await?;
    let next = token_from(&v, &t.login).ok_or_else(|| anyhow!("GitHub 登录已过期，请重新登录"))?;
    save_token(&next)?;
    Ok(next)
}

/// A token that is good for a while longer.
async fn fresh_token(state: &AppState) -> Result<Token> {
    let t = load_token().ok_or_else(|| anyhow!("还没有登录 GitHub"))?;
    if t.expires_at != 0 && t.expires_at - now() < 120 {
        return refresh(state, &t).await;
    }
    Ok(t)
}

// ---------------------------------------------------------------- the GitHub calls allowed

/// Only pet-plaza and the signed-in user.
fn allowed_path(path: &str) -> bool {
    let p = path.split('?').next().unwrap_or("");
    let safe = !p.contains("..") && !p.contains("//") && p.chars().all(|c| c.is_ascii_alphanumeric() || "/-_.".contains(c));
    safe && (p == "/user" || p == format!("/repos/{REPO}") || p.starts_with(&format!("/repos/{REPO}/")))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ApiReply {
    pub status: u16,
    pub etag: String,
    pub body: Value,
    /// Requests left this hour.
    pub remaining: i64,
}

async fn call(state: &AppState, method: &str, path: &str, body: Option<&Value>, etag: Option<&str>) -> Result<ApiReply> {
    if !allowed_path(path) {
        bail!("不允许的请求：{path}");
    }
    let method = reqwest::Method::from_bytes(method.as_bytes())?;
    let mut tok = fresh_token(state).await?;
    for attempt in 0..2 {
        let mut rb = crate::github::request(method.clone(), path, &tok.access).timeout(Duration::from_secs(30));
        if let Some(e) = etag.filter(|e| !e.is_empty()) {
            rb = rb.header("If-None-Match", e);
        }
        if let Some(b) = body {
            rb = rb.json(b);
        }
        let resp = rb.send().await.map_err(|e| anyhow!("连不上 GitHub：{e}"))?;
        let status = resp.status().as_u16();
        if status == 401 && attempt == 0 {
            tok = refresh(state, &tok).await?;
            continue;
        }
        let etag = resp.headers().get("etag").and_then(|v| v.to_str().ok()).unwrap_or("").to_string();
        let remaining: i64 = resp.headers().get("x-ratelimit-remaining").and_then(|v| v.to_str().ok()).and_then(|v| v.parse().ok()).unwrap_or(-1);
        let text = resp.text().await.unwrap_or_default();
        let body = if text.trim().is_empty() { Value::Null } else { serde_json::from_str(&text).unwrap_or(Value::String(text)) };
        return Ok(ApiReply { status, etag, body, remaining });
    }
    bail!("GitHub 登录已过期，请重新登录")
}

// ---------------------------------------------------------------- keys and sealed messages

#[derive(Serialize, Deserialize)]
struct Identity {
    pk: String,
    sk: String,
}

fn read_identity(path: &std::path::Path) -> Result<SecretKey> {
    let text = std::fs::read_to_string(path).context("读不了 social/identity.json")?;
    let id: Identity = serde_json::from_str(&text).context("social/identity.json 格式不对")?;
    let bytes: [u8; 32] = B64.decode(id.sk)?.try_into().map_err(|_| anyhow!("密钥长度不对"))?;
    Ok(SecretKey::from(bytes))
}

/// The message key: made once, only when there is none (a key that can't be read is an error,
/// never replaced — that would lose every message sealed for it).
fn identity(root: &std::path::Path) -> Result<SecretKey> {
    use std::io::Write;
    let path = root.join(IDENTITY);
    if path.exists() {
        return read_identity(&path);
    }
    let sk = SecretKey::generate(&mut rand::rngs::OsRng);
    let id = Identity { pk: B64.encode(sk.public_key().as_bytes()), sk: B64.encode(sk.to_bytes()) };
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    match std::fs::OpenOptions::new().write(true).create_new(true).open(&path) {
        Ok(mut f) => {
            f.write_all(serde_json::to_string_pretty(&id)?.as_bytes())?;
            f.sync_all()?;
            Ok(sk)
        }
        // Made a moment ago by another window: use that one.
        Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => read_identity(&path),
        Err(e) => Err(e.into()),
    }
}

fn public_key(b64: &str) -> Result<PublicKey> {
    let bytes: [u8; 32] = B64.decode(b64.trim())?.try_into().map_err(|_| anyhow!("公钥长度不对"))?;
    Ok(PublicKey::from(bytes))
}

/// "kero1:<sender public key>:<nonce + ciphertext>", all base64.
pub fn seal(sk: &SecretKey, to: &PublicKey, plain: &str) -> Result<String> {
    let b = SalsaBox::new(to, sk);
    let nonce = SalsaBox::generate_nonce(&mut rand::rngs::OsRng);
    let ct = b.encrypt(&nonce, plain.as_bytes()).map_err(|_| anyhow!("加密失败"))?;
    let mut out = nonce.to_vec();
    out.extend_from_slice(&ct);
    Ok(format!("kero1:{}:{}", B64.encode(sk.public_key().as_bytes()), B64.encode(out)))
}

/// The sender's public key and the text.
pub fn open(sk: &SecretKey, sealed: &str) -> Result<(String, String)> {
    let mut parts = sealed.trim().splitn(3, ':');
    if parts.next() != Some("kero1") {
        bail!("不是 Kero 的留言");
    }
    let from = parts.next().ok_or_else(|| anyhow!("留言不完整"))?.to_string();
    let data = B64.decode(parts.next().ok_or_else(|| anyhow!("留言不完整"))?)?;
    if data.len() < 25 {
        bail!("留言不完整");
    }
    let b = SalsaBox::new(&public_key(&from)?, sk);
    let nonce = crypto_box::aead::Nonce::<SalsaBox>::from_slice(&data[..24]);
    let plain = b.decrypt(nonce, &data[24..]).map_err(|_| anyhow!("解不开这条留言（不是给你的，或者被改过）"))?;
    Ok((from, String::from_utf8(plain)?))
}

// ---------------------------------------------------------------- commands

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SocialStatus {
    pub signed_in: bool,
    pub login: String,
    /// The Kero GitHub App is set up in this build (or the config).
    pub ready: bool,
    pub repo: String,
}

#[tauri::command]
pub async fn social_status(state: State<'_, AppState>) -> CmdResult<SocialStatus> {
    let ready = !ensure_client_id(&state).await.is_empty();
    let t = load_token();
    Ok(SocialStatus { signed_in: t.is_some(), login: t.map(|x| x.login).unwrap_or_default(), ready, repo: REPO.into() })
}

#[tauri::command]
pub async fn social_login_start(app: AppHandle, state: State<'_, AppState>) -> CmdResult<crate::github::DeviceCode> {
    async {
        let cid = ensure_client_id(&state).await;
        if cid.is_empty() {
            bail!("Kero 的 GitHub App 还没有配置好");
        }
        let v: Value = crate::github::http()
            .post("https://github.com/login/device/code")
            .header("Accept", "application/json")
            .form(&[("client_id", cid.as_str())])
            .send()
            .await?
            .json()
            .await
            .context("GitHub 返回了无法识别的内容")?;
        if let Some(err) = v.get("error").and_then(|e| e.as_str()) {
            bail!("GitHub 登录失败：{err} {}", v.get("error_description").and_then(|e| e.as_str()).unwrap_or(""));
        }
        let code = crate::github::DeviceCode {
            device_code: v["device_code"].as_str().unwrap_or_default().to_string(),
            user_code: v["user_code"].as_str().unwrap_or_default().to_string(),
            verification_uri: v["verification_uri"].as_str().unwrap_or("https://github.com/login/device").to_string(),
            expires_in: v["expires_in"].as_u64().unwrap_or(900),
            interval: v["interval"].as_u64().unwrap_or(5),
        };
        if code.device_code.is_empty() {
            bail!("GitHub 没有返回登录码");
        }
        let _ = app.opener().open_url(code.verification_uri.as_str(), None::<&str>);
        Ok::<_, anyhow::Error>(code)
    }
    .await
    .map_err(to_err)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LoginPoll {
    /// "pending" | "slow_down" | "ok"
    pub status: String,
    pub login: String,
}

#[tauri::command]
pub async fn social_login_poll(state: State<'_, AppState>, device_code: String) -> CmdResult<LoginPoll> {
    async {
        let v: Value = crate::github::http()
            .post("https://github.com/login/oauth/access_token")
            .header("Accept", "application/json")
            .form(&[("client_id", client_id(&state).as_str()), ("device_code", device_code.as_str()), ("grant_type", "urn:ietf:params:oauth:grant-type:device_code")])
            .send()
            .await?
            .json()
            .await?;
        if let Some(mut t) = token_from(&v, "") {
            let user = crate::github::get_json("/user", &t.access).await?;
            t.login = user.get("login").and_then(|l| l.as_str()).unwrap_or("").to_string();
            save_token(&t)?;
            return Ok(LoginPoll { status: "ok".into(), login: t.login });
        }
        match v.get("error").and_then(|e| e.as_str()).unwrap_or("") {
            "authorization_pending" => Ok::<_, anyhow::Error>(LoginPoll { status: "pending".into(), login: String::new() }),
            "slow_down" => Ok(LoginPoll { status: "slow_down".into(), login: String::new() }),
            "expired_token" => bail!("登录码已过期，请重新开始"),
            "access_denied" => bail!("已在 GitHub 上取消授权"),
            other => bail!("GitHub 登录失败：{other} {}", v.get("error_description").and_then(|e| e.as_str()).unwrap_or("")),
        }
    }
    .await
    .map_err(to_err)
}

/// Forget the GitHub sign-in on this computer.
#[tauri::command]
pub fn social_logout() -> CmdResult<()> {
    match entry().map_err(to_err)?.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(to_err(anyhow!("无法删除：{e}"))),
    }
}

/// Leaving pet friends: sign out here and delete social/ (friends, messages, the message key).
#[tauri::command(async)]
pub fn social_forget(state: State<'_, AppState>) -> CmdResult<()> {
    social_logout()?;
    (|| -> Result<()> {
        let dir = state.require_root()?.join("social");
        if dir.exists() {
            std::fs::remove_dir_all(&dir)?;
        }
        Ok(())
    })()
    .map_err(to_err)
}

/// A GitHub API call for the pet plaza (only that repository and /user).
#[tauri::command]
pub async fn social_api(state: State<'_, AppState>, method: String, path: String, body: Option<Value>, etag: Option<String>) -> CmdResult<ApiReply> {
    call(&state, &method, &path, body.as_ref(), etag.as_deref()).await.map_err(to_err)
}

/// The plaza's public lists (homes, featured pets, events, blocked users), from GitHub or its
/// jsDelivr mirror (GitHub can be slow or unreachable in some places). No sign-in needed.
#[tauri::command]
pub async fn social_plaza_file(name: String) -> CmdResult<String> {
    const FILES: &[&str] = &["homes.json", "featured.json", "events.json", "blocklist.json"];
    if !FILES.contains(&name.as_str()) {
        return Err(to_err(anyhow!("不允许的文件：{name}")));
    }
    plaza_file(&name).await.map_err(to_err)
}

async fn plaza_file(name: &str) -> Result<String> {
    let urls = [format!("https://raw.githubusercontent.com/{REPO}/main/{name}"), format!("https://cdn.jsdelivr.net/gh/{REPO}@main/{name}")];
    let mut last = String::new();
    for url in &urls {
        let got = async {
            let resp = crate::github::http().get(url).timeout(Duration::from_secs(30)).send().await?;
            if !resp.status().is_success() {
                bail!("{}", resp.status());
            }
            let bytes = resp.bytes().await?;
            if bytes.len() > 4 * 1024 * 1024 {
                bail!("文件太大");
            }
            let text = String::from_utf8_lossy(&bytes).into_owned();
            serde_json::from_str::<Value>(&text)?;
            Ok::<_, anyhow::Error>(text)
        }
        .await;
        match got {
            Ok(text) => return Ok(text),
            Err(e) => last = format!("{url}: {e:#}"),
        }
    }
    bail!("连不上宠物广场：{last}")
}

/// This computer's public key (made once, kept in the data folder).
#[tauri::command(async)]
pub fn social_public_key(state: State<'_, AppState>) -> CmdResult<String> {
    (|| -> Result<String> { Ok(B64.encode(identity(&state.require_root()?)?.public_key().as_bytes())) })().map_err(to_err)
}

#[tauri::command(async)]
pub fn social_seal(state: State<'_, AppState>, to: String, text: String) -> CmdResult<String> {
    (|| -> Result<String> {
        if text.len() > 16 * 1024 {
            bail!("留言太长");
        }
        seal(&identity(&state.require_root()?)?, &public_key(&to)?, &text)
    })()
    .map_err(to_err)
}

#[derive(Debug, Serialize)]
pub struct Opened {
    pub from: String,
    pub text: String,
}

#[tauri::command(async)]
pub fn social_open(state: State<'_, AppState>, sealed: String) -> CmdResult<Opened> {
    (|| -> Result<Opened> {
        let (from, text) = open(&identity(&state.require_root()?)?, &sealed)?;
        Ok(Opened { from, text })
    })()
    .map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn client_ids_look_like_github_apps() {
        assert!(valid_client_id("Iv23liAbCdEf1234"));
        assert!(valid_client_id("Iv1.0123456789abcdef"));
        assert!(!valid_client_id(""));
        assert!(!valid_client_id("Ov23liAbCdEf1234"));
        assert!(!valid_client_id("Iv23<script>"));
    }

    #[test]
    fn only_pet_plaza_is_reachable() {
        assert!(allowed_path("/user"));
        assert!(allowed_path("/repos/Kero-Agent/pet-plaza/issues?creator=a&state=open"));
        assert!(allowed_path("/repos/Kero-Agent/pet-plaza/issues/3/comments"));
        assert!(!allowed_path("/repos/Kero-Agent/pet-plaza-evil/issues"));
        assert!(!allowed_path("/repos/someone/private/contents/x"));
        assert!(!allowed_path("/repos/Kero-Agent/pet-plaza/../../user/repos"));
        assert!(!allowed_path("/user/repos"));
        assert!(!allowed_path("https://api.github.com/user"));
    }

    #[test]
    fn sealed_messages_only_open_for_the_receiver() {
        let a = SecretKey::generate(&mut rand::rngs::OsRng);
        let b = SecretKey::generate(&mut rand::rngs::OsRng);
        let c = SecretKey::generate(&mut rand::rngs::OsRng);
        let msg = seal(&a, &b.public_key(), "{\"t\":\"note\",\"text\":\"你好\"}").unwrap();
        let (from, text) = open(&b, &msg).unwrap();
        assert_eq!(from, B64.encode(a.public_key().as_bytes()));
        assert_eq!(text, "{\"t\":\"note\",\"text\":\"你好\"}");
        assert!(open(&c, &msg).is_err(), "someone else can't read it");
        let mut bad = msg.clone();
        bad.pop();
        bad.push(if msg.ends_with('A') { 'B' } else { 'A' });
        assert!(open(&b, &bad).is_err(), "tampered");
        assert!(open(&b, "hello").is_err());
    }

    #[test]
    fn identity_is_made_once() {
        let root = std::env::temp_dir().join(format!("kero-social-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let k1 = identity(&root).unwrap();
        let k2 = identity(&root).unwrap();
        assert_eq!(k1.public_key().as_bytes(), k2.public_key().as_bytes());
        // A broken key file is an error, not replaced.
        std::fs::write(root.join(IDENTITY), "oops").unwrap();
        assert!(identity(&root).is_err());
        assert_eq!(std::fs::read_to_string(root.join(IDENTITY)).unwrap(), "oops");
        let _ = std::fs::remove_dir_all(&root);
    }
}
