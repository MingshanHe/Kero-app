//! Installed-app OAuth 2.0 for Google: opens the system browser, receives
//! the redirect on a one-shot loopback HTTP listener, exchanges the code
//! with PKCE. See https://developers.google.com/identity/protocols/oauth2/native-app

use anyhow::{anyhow, bail, Context, Result};
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use rand::RngCore;
use serde::Deserialize;
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::TcpListener;
use std::time::{Duration, Instant};
use tauri::AppHandle;
use tauri_plugin_opener::OpenerExt;
use url::Url;

const AUTH_URL: &str = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL: &str = "https://oauth2.googleapis.com/token";
const REVOKE_URL: &str = "https://oauth2.googleapis.com/revoke";
const USERINFO_URL: &str = "https://openidconnect.googleapis.com/v1/userinfo";
pub const GMAIL_SCOPE: &str = "https://www.googleapis.com/auth/gmail.modify";
const SCOPES: &str =
    "openid email profile https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/gmail.modify";
const KEYRING_SERVICE: &str = "app.kero.desktop.google";
const LOGIN_TIMEOUT: Duration = Duration::from_secs(300);

#[derive(Debug, Deserialize)]
pub struct TokenResponse {
    pub access_token: String,
    #[serde(default = "default_expiry")]
    pub expires_in: u64,
    pub refresh_token: Option<String>,
    /// Space-separated scopes actually granted.
    #[serde(default)]
    pub scope: Option<String>,
}

fn default_expiry() -> u64 {
    3600
}

#[derive(Debug, Deserialize)]
pub struct UserInfo {
    pub email: String,
    pub name: Option<String>,
    pub picture: Option<String>,
}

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

/// Full interactive sign-in. Returns tokens for the chosen Google account.
pub async fn authorize(
    app: &AppHandle,
    http: &reqwest::Client,
    client_id: &str,
    client_secret: &str,
) -> Result<TokenResponse> {
    let listener = TcpListener::bind("127.0.0.1:0").context("无法启动本地登录回调")?;
    let port = listener.local_addr()?.port();
    let redirect_uri = format!("http://127.0.0.1:{port}");
    let (verifier, challenge) = pkce_pair();
    let state = random_token(16);

    let auth_url = Url::parse_with_params(
        AUTH_URL,
        &[
            ("client_id", client_id),
            ("redirect_uri", redirect_uri.as_str()),
            ("response_type", "code"),
            ("scope", SCOPES),
            ("code_challenge", challenge.as_str()),
            ("code_challenge_method", "S256"),
            ("state", state.as_str()),
            ("access_type", "offline"),
            ("include_granted_scopes", "true"),
            ("prompt", "consent select_account"),
        ],
    )?;
    app.opener()
        .open_url(auth_url.as_str(), None::<&str>)
        .map_err(|e| anyhow!("无法打开浏览器：{e}"))?;

    let code = tauri::async_runtime::spawn_blocking(move || wait_for_code(listener, &state))
        .await
        .map_err(|e| anyhow!("登录回调失败：{e}"))??;

    let resp = http
        .post(TOKEN_URL)
        .form(&[
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("code", code.as_str()),
            ("code_verifier", verifier.as_str()),
            ("grant_type", "authorization_code"),
            ("redirect_uri", redirect_uri.as_str()),
        ])
        .send()
        .await?;
    if !resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        bail!("换取令牌失败：{text}");
    }
    Ok(resp.json::<TokenResponse>().await?)
}

fn wait_for_code(listener: TcpListener, expected_state: &str) -> Result<String> {
    listener.set_nonblocking(true)?;
    let deadline = Instant::now() + LOGIN_TIMEOUT;
    loop {
        match listener.accept() {
            Ok((mut stream, _)) => {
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
                    bail!("Google 登录被取消或拒绝：{err}");
                }
                match (params.get("code"), params.get("state")) {
                    (Some(code), Some(st)) if st == expected_state => {
                        respond(&mut stream, true, "登录成功！请回到 Kero。");
                        return Ok(code.clone());
                    }
                    _ => {
                        // favicon or stray request — keep waiting.
                        respond(&mut stream, false, "等待 Google 登录回调…");
                    }
                }
            }
            Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                if Instant::now() > deadline {
                    bail!("登录超时（5 分钟），请重试");
                }
                std::thread::sleep(Duration::from_millis(150));
            }
            Err(e) => return Err(e.into()),
        }
    }
}

fn respond(stream: &mut std::net::TcpStream, ok: bool, message: &str) {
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

pub async fn refresh(
    http: &reqwest::Client,
    client_id: &str,
    client_secret: &str,
    refresh_token: &str,
) -> Result<TokenResponse> {
    let resp = http
        .post(TOKEN_URL)
        .form(&[
            ("client_id", client_id),
            ("client_secret", client_secret),
            ("refresh_token", refresh_token),
            ("grant_type", "refresh_token"),
        ])
        .send()
        .await?;
    if !resp.status().is_success() {
        let text = resp.text().await.unwrap_or_default();
        bail!("刷新令牌失败：{text}");
    }
    Ok(resp.json::<TokenResponse>().await?)
}

pub async fn userinfo(http: &reqwest::Client, access_token: &str) -> Result<UserInfo> {
    let resp = http.get(USERINFO_URL).bearer_auth(access_token).send().await?;
    if !resp.status().is_success() {
        bail!("获取账号信息失败：{}", resp.status());
    }
    Ok(resp.json::<UserInfo>().await?)
}

pub async fn revoke(http: &reqwest::Client, token: &str) {
    let _ = http.post(REVOKE_URL).form(&[("token", token)]).send().await;
}

fn entry(email: &str) -> Result<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, email).map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

pub fn store_refresh_token(email: &str, token: &str) -> Result<()> {
    entry(email)?
        .set_password(token)
        .map_err(|e| anyhow!("无法保存登录凭证到钥匙串：{e}"))
}

pub fn load_refresh_token(email: &str) -> Result<String> {
    entry(email)?
        .get_password()
        .map_err(|e| anyhow!("找不到 {email} 的登录凭证（{e}），请重新登录"))
}

pub fn delete_refresh_token(email: &str) {
    if let Ok(e) = entry(email) {
        let _ = e.delete_credential();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pkce_challenge_is_s256_of_verifier() {
        let (v, c) = pkce_pair();
        assert!(v.len() >= 43 && v.len() <= 128);
        assert_eq!(c, URL_SAFE_NO_PAD.encode(Sha256::digest(v.as_bytes())));
    }
}
