//! GitHub account for syncing the data folder: device-flow sign-in (OAuth
//! App) or a personal access token, plus the small REST helpers sync.rs uses.
//! The token lives in the OS keychain.

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::sync::OnceLock;
use std::time::Duration;
use tauri::{AppHandle, State};
use tauri_plugin_opener::OpenerExt;

const KEYRING_SERVICE: &str = "app.kero.desktop.github";
pub const API: &str = "https://api.github.com";

fn entry() -> Result<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, "default").map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

pub fn token() -> Result<String> {
    entry()?
        .get_password()
        .map_err(|_| anyhow!("还没有连接 GitHub，请在「设置 → 同步」中登录"))
}

fn store_token(t: &str) -> Result<()> {
    entry()?
        .set_password(t)
        .map_err(|e| anyhow!("无法保存到系统钥匙串：{e}"))
}

/// Client with a long timeout: blobs can be tens of megabytes.
pub fn http() -> &'static reqwest::Client {
    static C: OnceLock<reqwest::Client> = OnceLock::new();
    C.get_or_init(|| {
        reqwest::Client::builder()
            .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
            .connect_timeout(Duration::from_secs(20))
            .timeout(Duration::from_secs(600))
            .build()
            .expect("http client")
    })
}

/// Error from the GitHub API, keeping the status so callers can react.
#[derive(Debug)]
pub struct ApiError {
    pub status: u16,
    pub message: String,
    pub retry_after: Option<u64>,
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self.status {
            401 => write!(f, "GitHub 登录已失效，请重新连接（{}）", self.message),
            403 | 429 if self.retry_after.is_some() || self.message.to_lowercase().contains("rate limit") => {
                write!(f, "GitHub 速率限制，稍后会自动继续（{}）", self.message)
            }
            403 => write!(f, "GitHub 拒绝了请求，可能没有该仓库的写入权限（{}）", self.message),
            404 => write!(f, "GitHub 上找不到该仓库或没有访问权限（{}）", self.message),
            _ => write!(f, "GitHub 错误 {}：{}", self.status, self.message),
        }
    }
}

impl std::error::Error for ApiError {}

impl ApiError {
    pub fn is_rate_limit(&self) -> bool {
        (self.status == 403 || self.status == 429)
            && (self.retry_after.is_some() || self.message.to_lowercase().contains("rate limit"))
    }
}

pub fn request(method: reqwest::Method, path: &str, token: &str) -> reqwest::RequestBuilder {
    let url = if path.starts_with("https://") {
        path.to_string()
    } else {
        format!("{API}{path}")
    };
    http()
        .request(method, url)
        .bearer_auth(token)
        .header("Accept", "application/vnd.github+json")
        .header("X-GitHub-Api-Version", "2022-11-28")
}

async fn check(resp: reqwest::Response) -> Result<reqwest::Response> {
    let status = resp.status();
    if status.is_success() {
        return Ok(resp);
    }
    let retry_after = resp
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse::<u64>().ok())
        .or_else(|| {
            let remaining = resp.headers().get("x-ratelimit-remaining")?.to_str().ok()?;
            if remaining != "0" {
                return None;
            }
            let reset: i64 = resp.headers().get("x-ratelimit-reset")?.to_str().ok()?.parse().ok()?;
            Some((reset - chrono::Utc::now().timestamp()).max(1) as u64)
        });
    let body = resp.text().await.unwrap_or_default();
    let message = serde_json::from_str::<Value>(&body)
        .ok()
        .and_then(|v| v.get("message").and_then(|m| m.as_str()).map(String::from))
        .unwrap_or_else(|| body.chars().take(300).collect());
    Err(ApiError {
        status: status.as_u16(),
        message,
        retry_after,
    }
    .into())
}

pub async fn get_json(path: &str, token: &str) -> Result<Value> {
    let resp = request(reqwest::Method::GET, path, token).send().await?;
    Ok(check(resp).await?.json().await?)
}

pub async fn send_json(method: reqwest::Method, path: &str, token: &str, body: &Value) -> Result<Value> {
    let resp = request(method, path, token).json(body).send().await?;
    Ok(check(resp).await?.json().await?)
}

pub async fn get_raw(path: &str, token: &str) -> Result<Vec<u8>> {
    let resp = request(reqwest::Method::GET, path, token)
        .header("Accept", "application/vnd.github.raw+json")
        .send()
        .await?;
    Ok(check(resp).await?.bytes().await?.to_vec())
}

/// Status code of an API error inside an anyhow chain.
pub fn status_of(e: &anyhow::Error) -> Option<u16> {
    e.downcast_ref::<ApiError>().map(|a| a.status)
}

// ---------------------------------------------------------------- sign-in

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceCode {
    pub device_code: String,
    pub user_code: String,
    pub verification_uri: String,
    pub expires_in: u64,
    pub interval: u64,
}

#[tauri::command]
pub async fn github_device_start(app: AppHandle, state: State<'_, AppState>, client_id: String) -> CmdResult<DeviceCode> {
    async {
        let client_id = client_id.trim().to_string();
        if client_id.is_empty() {
            bail!("请先填写 GitHub OAuth App 的 Client ID");
        }
        state.update_config(|c| c.github.client_id = client_id.clone())?;
        let resp = http()
            .post("https://github.com/login/device/code")
            .header("Accept", "application/json")
            .form(&[("client_id", client_id.as_str()), ("scope", "repo")])
            .send()
            .await?;
        let v: Value = resp.json().await.context("GitHub 返回了无法识别的内容")?;
        if let Some(err) = v.get("error").and_then(|e| e.as_str()) {
            let desc = v.get("error_description").and_then(|e| e.as_str()).unwrap_or("");
            if err == "device_flow_disabled" {
                bail!("这个 OAuth App 没有启用 Device Flow，请在 GitHub 的应用设置中勾选「Enable Device Flow」");
            }
            bail!("GitHub 登录失败：{err} {desc}");
        }
        let code = DeviceCode {
            device_code: v["device_code"].as_str().unwrap_or_default().to_string(),
            user_code: v["user_code"].as_str().unwrap_or_default().to_string(),
            verification_uri: v["verification_uri"]
                .as_str()
                .unwrap_or("https://github.com/login/device")
                .to_string(),
            expires_in: v["expires_in"].as_u64().unwrap_or(900),
            interval: v["interval"].as_u64().unwrap_or(5),
        };
        if code.device_code.is_empty() {
            bail!("GitHub 没有返回登录码，请检查 Client ID");
        }
        let _ = app.opener().open_url(code.verification_uri.as_str(), None::<&str>);
        Ok::<_, anyhow::Error>(code)
    }
    .await
    .map_err(to_err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DevicePoll {
    /// "pending" | "slow_down" | "ok"
    pub status: String,
    pub info: Option<AppInfo>,
}

#[tauri::command]
pub async fn github_device_poll(state: State<'_, AppState>, device_code: String) -> CmdResult<DevicePoll> {
    async {
        let client_id = state.config_snapshot().github.client_id;
        let resp = http()
            .post("https://github.com/login/oauth/access_token")
            .header("Accept", "application/json")
            .form(&[
                ("client_id", client_id.as_str()),
                ("device_code", device_code.as_str()),
                ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ])
            .send()
            .await?;
        let v: Value = resp.json().await?;
        if let Some(t) = v.get("access_token").and_then(|t| t.as_str()) {
            let info = finish_login(&state, t).await?;
            return Ok(DevicePoll {
                status: "ok".into(),
                info: Some(info),
            });
        }
        match v.get("error").and_then(|e| e.as_str()).unwrap_or("") {
            "authorization_pending" => Ok(DevicePoll {
                status: "pending".into(),
                info: None,
            }),
            "slow_down" => Ok(DevicePoll {
                status: "slow_down".into(),
                info: None,
            }),
            "expired_token" => bail!("登录码已过期，请重新开始"),
            "access_denied" => bail!("已在 GitHub 上取消授权"),
            other => bail!(
                "GitHub 登录失败：{other} {}",
                v.get("error_description").and_then(|e| e.as_str()).unwrap_or("")
            ),
        }
    }
    .await
    .map_err(to_err)
}

/// Use a personal access token instead (classic with `repo`, or a
/// fine-grained token limited to one repository with Contents: read/write).
#[tauri::command]
pub async fn github_set_token(state: State<'_, AppState>, token: String) -> CmdResult<AppInfo> {
    let token = token.trim().to_string();
    if token.is_empty() {
        return Err("请粘贴访问令牌".into());
    }
    finish_login(&state, &token).await.map_err(to_err)
}

async fn finish_login(state: &AppState, token: &str) -> Result<AppInfo> {
    let user = get_json("/user", token).await?;
    store_token(token)?;
    let login = user["login"].as_str().unwrap_or_default().to_string();
    let avatar = user["avatar_url"].as_str().unwrap_or_default().to_string();
    let cfg = state.update_config(|c| {
        if c.github.login != login {
            // A different account: forget the old repository choice.
            c.github.repo.clear();
            c.github.branch.clear();
        }
        c.github.connected = true;
        c.github.login = login.clone();
        c.github.avatar = avatar.clone();
        if c.github.device_name.trim().is_empty() {
            c.github.device_name = default_device_name();
        }
    })?;
    Ok(AppInfo::from_config(&cfg))
}

#[tauri::command(async)]
pub fn github_disconnect(state: State<'_, AppState>) -> CmdResult<AppInfo> {
    if let Ok(e) = entry() {
        let _ = e.delete_credential();
    }
    let cfg = state
        .update_config(|c| {
            c.github.connected = false;
            c.github.login.clear();
            c.github.avatar.clear();
            c.github.repo.clear();
            c.github.branch.clear();
        })
        .map_err(to_err)?;
    crate::sync::refresh_status(&cfg);
    Ok(AppInfo::from_config(&cfg))
}

pub fn default_device_name() -> String {
    let name = gethostname::gethostname().to_string_lossy().to_string();
    let name = name.trim_end_matches(".local").trim().to_string();
    if name.is_empty() {
        "Computer".into()
    } else {
        name
    }
}

// ---------------------------------------------------------------- repositories

#[derive(Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct RepoInfo {
    pub full_name: String,
    pub private: bool,
    pub default_branch: String,
    pub html_url: String,
    /// KB, as reported by GitHub.
    pub size: u64,
    pub can_push: bool,
    pub updated_at: String,
}

fn repo_info(v: &Value) -> RepoInfo {
    RepoInfo {
        full_name: v["full_name"].as_str().unwrap_or_default().to_string(),
        private: v["private"].as_bool().unwrap_or(false),
        default_branch: v["default_branch"].as_str().unwrap_or("main").to_string(),
        html_url: v["html_url"].as_str().unwrap_or_default().to_string(),
        size: v["size"].as_u64().unwrap_or(0),
        can_push: v["permissions"]["push"].as_bool().unwrap_or(false),
        updated_at: v["updated_at"].as_str().unwrap_or_default().to_string(),
    }
}

#[tauri::command]
pub async fn github_repos() -> CmdResult<Vec<RepoInfo>> {
    async {
        let t = token()?;
        let mut out = Vec::new();
        for page in 1..=3 {
            let v = get_json(
                &format!("/user/repos?per_page=100&sort=updated&affiliation=owner,collaborator&page={page}"),
                &t,
            )
            .await?;
            let arr = v.as_array().cloned().unwrap_or_default();
            let n = arr.len();
            out.extend(arr.iter().map(repo_info));
            if n < 100 {
                break;
            }
        }
        Ok::<_, anyhow::Error>(out)
    }
    .await
    .map_err(to_err)
}

#[tauri::command]
pub async fn github_create_repo(name: String) -> CmdResult<RepoInfo> {
    async {
        let name = name.trim();
        if name.is_empty() || !name.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) {
            bail!("仓库名只能包含英文字母、数字、- _ .");
        }
        let t = token()?;
        let v = send_json(
            reqwest::Method::POST,
            "/user/repos",
            &t,
            &json!({ "name": name, "private": true, "description": "Kero data folder", "auto_init": false }),
        )
        .await
        .map_err(|e| {
            if status_of(&e) == Some(403) {
                anyhow!("当前令牌没有创建仓库的权限。请在 GitHub 网页上新建一个私有仓库，再回来选择它。")
            } else {
                e
            }
        })?;
        Ok::<_, anyhow::Error>(repo_info(&v))
    }
    .await
    .map_err(to_err)
}

/// Files that mark a source-code repository (not a Kero data folder).
const CODE_MARKERS: [&str; 10] = [
    "package.json",
    "Cargo.toml",
    "src-tauri",
    "pyproject.toml",
    "setup.py",
    "go.mod",
    "pom.xml",
    "CMakeLists.txt",
    "Makefile",
    "build.gradle",
];

/// The data folder holds private notes, so it may only sync with a private
/// repository that isn't somebody's code repository.
pub fn check_repo_safety(info: &Value, root_names: &[String]) -> Result<()> {
    let repo = info["full_name"].as_str().unwrap_or("");
    if !info["private"].as_bool().unwrap_or(false) {
        bail!(
            "{repo} 是公开仓库，任何人都能看到里面的文件。Kero 只能和私有仓库同步，请在「设置 → GitHub 同步」里新建一个私有仓库（或把这个仓库改为私有）。"
        );
    }
    if let Some(m) = root_names.iter().find(|n| CODE_MARKERS.contains(&n.as_str())) {
        bail!(
            "{repo} 里有代码文件（{m}），看起来是一个代码仓库。为了不把笔记和代码混在一起，请为 Kero 的数据新建一个空的私有仓库。"
        );
    }
    Ok(())
}

/// Names at the top of a repository ([] for an empty repository).
pub async fn root_names(repo: &str, token: &str) -> Result<Vec<String>> {
    match get_json(&format!("/repos/{repo}/contents"), token).await {
        Ok(v) => Ok(v
            .as_array()
            .map(|a| a.iter().filter_map(|x| x["name"].as_str().map(|s| s.to_string())).collect())
            .unwrap_or_default()),
        // 404: "This repository is empty".
        Err(e) if status_of(&e) == Some(404) => Ok(vec![]),
        Err(e) => Err(e),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GithubSettingsInput {
    pub repo: String,
    pub auto_sync: bool,
    pub interval_min: u32,
    pub sync_pdfs: bool,
    pub device_name: String,
}

#[tauri::command]
pub async fn github_configure(app: AppHandle, state: State<'_, AppState>, input: GithubSettingsInput) -> CmdResult<AppInfo> {
    async {
        let current = state.config_snapshot().github;
        let repo = input.repo.trim().trim_matches('/').to_string();
        let mut branch = current.branch.clone();
        if !repo.is_empty() && (repo != current.repo || branch.is_empty()) {
            if repo.split('/').count() != 2 {
                bail!("仓库格式应为 owner/name");
            }
            let t = token()?;
            let v = get_json(&format!("/repos/{repo}"), &t).await?;
            let info = repo_info(&v);
            if !info.can_push {
                bail!("当前账号对 {repo} 没有写入权限");
            }
            check_repo_safety(&v, &root_names(&repo, &t).await?)?;
            branch = info.default_branch;
        }
        let cfg = state.update_config(|c| {
            c.github.repo = repo.clone();
            c.github.branch = if repo.is_empty() { String::new() } else { branch.clone() };
            c.github.auto_sync = input.auto_sync;
            c.github.interval_min = input.interval_min.clamp(1, 24 * 60);
            c.github.sync_pdfs = input.sync_pdfs;
            let name = input.device_name.trim();
            c.github.device_name = if name.is_empty() { default_device_name() } else { name.to_string() };
        })?;
        crate::sync::refresh_status(&cfg);
        if !cfg.github.repo.is_empty() {
            crate::sync::request_soon(&app);
        }
        Ok::<_, anyhow::Error>(AppInfo::from_config(&cfg))
    }
    .await
    .map_err(to_err)
}

// ---------------------------------------------------------------- project repositories

/// Read-only GitHub API for a project's code repository: the repo itself and
/// its commits, issues, pull requests, releases, branches and README.
/// Uses the GitHub account from Settings → Sync when there is one (private
/// repositories), otherwise asks anonymously (public repositories only).
#[tauri::command]
pub async fn github_get(path: String) -> CmdResult<Value> {
    async {
        let (route, query) = path.split_once('?').unwrap_or((path.as_str(), ""));
        let parts: Vec<&str> = route.trim_matches('/').split('/').collect();
        let name_ok = |s: &str| !s.is_empty() && s.len() <= 100 && s.chars().all(|c| c.is_ascii_alphanumeric() || "-_.".contains(c)) && s != "." && s != "..";
        let ok = match parts.as_slice() {
            ["repos", o, r] => name_ok(o) && name_ok(r),
            ["repos", o, r, "commits" | "issues" | "pulls" | "releases" | "readme" | "branches" | "languages"] => name_ok(o) && name_ok(r),
            ["repos", o, r, "commits", sha] => name_ok(o) && name_ok(r) && sha.chars().all(|c| c.is_ascii_hexdigit()) && sha.len() <= 40,
            _ => false,
        };
        let query_ok = query.chars().all(|c| c.is_ascii_alphanumeric() || "=&_-.,:".contains(c));
        if !ok || !query_ok {
            bail!("不支持的 GitHub 请求：{path}");
        }
        let url = format!("{API}/{}{}", parts.join("/"), if query.is_empty() { String::new() } else { format!("?{query}") });
        let resp = match token() {
            Ok(t) => request(reqwest::Method::GET, &url, &t).send().await?,
            Err(_) => http()
                .get(&url)
                .header("Accept", "application/vnd.github+json")
                .header("X-GitHub-Api-Version", "2022-11-28")
                .send()
                .await?,
        };
        if resp.status().as_u16() == 404 {
            bail!("找不到这个仓库（如果是私有仓库，请先在「设置 → 同步」中连接 GitHub）");
        }
        Ok::<Value, anyhow::Error>(check(resp).await?.json().await?)
    }
    .await
    .map_err(to_err)
}

/// Whether a GitHub account is connected (private repositories available).
#[tauri::command]
pub fn github_connected() -> bool {
    token().is_ok()
}

#[cfg(test)]
mod safety_tests {
    use super::*;

    #[test]
    fn refuses_public_and_code_repositories() {
        let public = json!({ "full_name": "me/notes", "private": false });
        assert!(check_repo_safety(&public, &[]).is_err());
        let private = json!({ "full_name": "me/notes", "private": true });
        assert!(check_repo_safety(&private, &[]).is_ok());
        assert!(check_repo_safety(&private, &["journal".into(), ".kero".into(), "AGENTS.md".into()]).is_ok());
        assert!(check_repo_safety(&private, &["src".into(), "package.json".into()]).is_err());
        assert!(check_repo_safety(&private, &["src-tauri".into()]).is_err());
    }
}
