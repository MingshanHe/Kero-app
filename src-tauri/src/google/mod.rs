//! Google accounts (desktop OAuth with loopback redirect + PKCE) and
//! Google Calendar access. Refresh tokens are kept in the OS keychain.

pub mod drive;
pub mod gmail;
pub mod mailwatch;
pub(crate) mod oauth;

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::config::{Config, GoogleAccount};
use crate::state::AppState;
use anyhow::{anyhow, bail, Result};
use futures::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State};

const CAL_BASE: &str = "https://www.googleapis.com/calendar/v3";
const ACCOUNT_COLORS: [&str; 6] = ["#4f7cff", "#e2574c", "#2fa36b", "#f2a33a", "#8e5cf6", "#16a2b8"];

// ---------------------------------------------------------------- tokens

pub fn remember_client_secret(client_id: &str, secret: &str) -> Result<()> {
    oauth::store_client_secret(client_id, secret)
}

const CALENDAR_SCOPE: &str = "https://www.googleapis.com/auth/calendar";

/// The Google sign-in built into this build: an OAuth client of type "Desktop app" in Kero's own
/// Google Cloud project, given at compile time. With it, signing in is one click; without it (or
/// when you'd rather use your own), the client comes from Settings. Google doesn't treat the
/// secret of a desktop client as confidential, so it can live in the binary.
const BUILTIN_ID: Option<&str> = option_env!("KERO_GOOGLE_CLIENT_ID");
const BUILTIN_SECRET: Option<&str> = option_env!("KERO_GOOGLE_CLIENT_SECRET");

pub fn builtin_client() -> Option<(&'static str, &'static str)> {
    let id = BUILTIN_ID.map(str::trim).filter(|s| !s.is_empty())?;
    let secret = BUILTIN_SECRET.map(str::trim).filter(|s| !s.is_empty())?;
    Some((id, secret))
}

/// The client you filled in under Settings (both parts), if any.
pub fn own_client(c: &Config) -> Option<(&str, &str)> {
    let (id, secret) = (c.google_client_id.trim(), c.google_client_secret.trim());
    (!id.is_empty() && !secret.is_empty()).then_some((id, secret))
}

/// The client new sign-ins use: your own when you filled one in, else the built-in one.
fn default_client<'a>(own: Option<(&'a str, &'a str)>, builtin: Option<(&'a str, &'a str)>) -> Option<(&'a str, &'a str)> {
    own.or(builtin)
}

/// The ID of the client new sign-ins use ("" = none: nobody can sign in yet).
pub fn default_client_id(c: &Config) -> String {
    default_client(own_client(c), builtin_client()).map(|(id, _)| id.to_string()).unwrap_or_default()
}

/// The client (ID, secret) for an account that signed in with `account_client` ("" = the default
/// one). Refresh tokens only work with the client that issued them, so an account keeps its
/// client when the default changes: the built-in one stays known, others are in the keychain
/// (`stored`).
fn pick_client(
    own: Option<(&str, &str)>,
    builtin: Option<(&str, &str)>,
    account_client: &str,
    stored: impl Fn(&str) -> Option<String>,
) -> Option<(String, String)> {
    let pair = |(id, secret): (&str, &str)| (id.to_string(), secret.to_string());
    let default = default_client(own, builtin);
    let id = account_client.trim();
    if id.is_empty() || default.is_some_and(|(d, _)| d == id) {
        return default.map(pair);
    }
    if let Some(b) = builtin.filter(|(b, _)| *b == id) {
        return Some(pair(b));
    }
    stored(id).map(|secret| (id.to_string(), secret))
}

fn client_credentials(state: &AppState) -> Result<(String, String)> {
    let c = state.config_snapshot();
    pick_client(own_client(&c), builtin_client(), "", |_| None)
        .ok_or_else(|| anyhow!("请先在设置中填写 Google OAuth 客户端 ID 和密钥"))
}

/// The OAuth client an account signed in with (refresh tokens are bound to
/// the client that issued them).
fn client_for(state: &AppState, email: &str) -> Result<(String, String)> {
    let c = state.config_snapshot();
    let account = c.accounts.iter().find(|a| a.email == email).map(|a| a.client_id.as_str()).unwrap_or("");
    if account.trim().is_empty() {
        return client_credentials(state);
    }
    pick_client(own_client(&c), builtin_client(), account, oauth::load_client_secret)
        .ok_or_else(|| anyhow!("找不到 {email} 使用的 OAuth 客户端密钥，请重新登录这个账号"))
}

/// A valid access token for `email`, refreshing it when needed.
async fn access_token(state: &AppState, email: &str) -> Result<String> {
    let cached = { state.tokens.lock().unwrap().get(email).cloned() };
    if let Some((token, expiry)) = cached {
        if expiry > Instant::now() + Duration::from_secs(60) {
            return Ok(token);
        }
    }
    fresh_token(state, email).await
}

async fn fresh_token(state: &AppState, email: &str) -> Result<String> {
    let (client_id, client_secret) = client_for(state, email)?;
    let refresh = oauth::load_refresh_token(email)?;
    let tok = oauth::refresh(&state.http, &client_id, &client_secret, &refresh)
        .await
        .map_err(|e| match e.downcast_ref::<oauth::RefreshError>() {
            Some(r) => anyhow::Error::new(oauth::RefreshError { kind: r.kind, message: format!("{email}：{}", r.message) }),
            None => e.context(format!("{email}：无法连接 Google")),
        })?;
    let expiry = Instant::now() + Duration::from_secs(tok.expires_in);
    state
        .tokens
        .lock()
        .unwrap()
        .insert(email.to_string(), (tok.access_token.clone(), expiry));
    Ok(tok.access_token)
}

/// A fresh ID token for `email`: Google's signed statement of who the account is (it opens
/// nothing). The license server takes it as proof of the address (license.rs).
pub async fn id_token(state: &AppState, email: &str) -> Result<String> {
    let (client_id, client_secret) = client_for(state, email)?;
    let refresh = oauth::load_refresh_token(email)?;
    let tok = oauth::refresh(&state.http, &client_id, &client_secret, &refresh).await?;
    state
        .tokens
        .lock()
        .unwrap()
        .insert(email.to_string(), (tok.access_token.clone(), Instant::now() + Duration::from_secs(tok.expires_in)));
    tok.id_token
        .filter(|t| !t.is_empty())
        .ok_or_else(|| anyhow!("Google 没有返回身份凭证，请重新登录这个账号"))
}

async fn get_json(state: &AppState, email: &str, url: &str, query: &[(&str, String)]) -> Result<Value> {
    let token = access_token(state, email).await?;
    let resp = state.http.get(url).bearer_auth(token).query(query).send().await?;
    let status = resp.status();
    let body: Value = resp.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        bail!("Google API 错误 {status}: {}", api_error_message(&body));
    }
    Ok(body)
}

fn api_error_message(body: &Value) -> String {
    body.pointer("/error/message")
        .and_then(|v| v.as_str())
        .unwrap_or("unknown error")
        .to_string()
}

// ---------------------------------------------------------------- accounts

#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct AddAccountInput {
    /// Use a separate OAuth client for this account (e.g. a school's own).
    pub client_id: String,
    pub client_secret: String,
    /// Pre-select this Google account on the sign-in page.
    pub login_hint: String,
}

/// Whether a sign-in also asks for Google Drive. It is never asked by default: only people who
/// share a project folder see that permission.
#[derive(Clone, Copy, PartialEq, Eq)]
enum DriveAsk {
    No,
    /// Signing in again to an account that already has Drive: ask again, so it keeps it.
    Keep,
    /// "Allow Google Drive" for one account: that account only, and Drive must be ticked.
    Grant,
}

#[tauri::command]
pub async fn google_add_account(app: AppHandle, input: Option<AddAccountInput>) -> CmdResult<AppInfo> {
    let state = app.state::<AppState>();
    add_account(&app, &state, input.unwrap_or_default(), DriveAsk::No).await.map_err(to_err)
}

/// A sign-in for an account Kero already knows: the account preselected, with the client it uses.
fn again_input(cfg: &Config, email: &str) -> AddAccountInput {
    let own = cfg.accounts.iter().find(|a| a.email == email).map(|a| a.client_id.trim().to_string()).unwrap_or_default();
    let mut input = AddAccountInput { login_hint: email.to_string(), ..Default::default() };
    // Not the default client: the one it signed in with (when Kero still has its secret).
    if !own.is_empty() && own != default_client_id(cfg) {
        if let Some((id, secret)) = pick_client(own_client(cfg), builtin_client(), &own, oauth::load_client_secret) {
            input.client_id = id;
            input.client_secret = secret;
        }
    }
    input
}

fn has_drive(cfg: &Config, email: &str) -> bool {
    cfg.accounts.iter().any(|a| a.email == email && a.scopes.iter().any(|s| drive::is_drive(s)))
}

/// Sign in again to an existing account, with the client it uses.
#[tauri::command]
pub async fn google_reauth_account(app: AppHandle, email: String) -> CmdResult<AppInfo> {
    let state = app.state::<AppState>();
    let run = async {
        let cfg = state.config_snapshot();
        let ask = if has_drive(&cfg, &email) { DriveAsk::Keep } else { DriveAsk::No };
        add_account(&app, &state, again_input(&cfg, &email), ask).await
    };
    run.await.map_err(to_err)
}

/// Google's permission page once more for `email`, asking for what it has plus Google Drive
/// (drive.rs: `google_drive_grant`). The new token is stored the way a sign-in stores it.
/// What can go wrong with Drive itself comes back as a code the Sharing tab translates.
async fn grant_drive(app: &AppHandle, state: &AppState, email: &str) -> Result<AppInfo> {
    let cfg = state.config_snapshot();
    if !cfg.accounts.iter().any(|a| a.email == email) {
        return Err(drive::coded("no_account", ""));
    }
    add_account(app, state, again_input(&cfg, email), DriveAsk::Grant).await
}

async fn add_account(app: &AppHandle, state: &AppState, input: AddAccountInput, drive_ask: DriveAsk) -> Result<AppInfo> {
    let custom = !input.client_id.trim().is_empty();
    let (client_id, client_secret) = if custom {
        if input.client_secret.trim().is_empty() {
            bail!("请同时填写这个 OAuth 客户端的密钥");
        }
        (input.client_id.trim().to_string(), input.client_secret.trim().to_string())
    } else {
        client_credentials(state)?
    };
    let hint = input.login_hint.trim();
    let builtin = builtin_client().is_some_and(|(id, _)| id == client_id);
    // With Drive: everything the account already has, plus Drive.
    let mut extra: Vec<String> = Vec::new();
    if drive_ask != DriveAsk::No {
        // (not the narrow Drive permission of 1.5.0 test version 1: the whole Drive replaces it)
        if let Some(a) = state.config_snapshot().accounts.iter().find(|a| a.email == hint) {
            extra.extend(a.scopes.iter().filter(|s| s.as_str() != drive::FILE_SCOPE).cloned());
        }
        extra.push(drive::DRIVE_SCOPE.to_string());
    }
    let choose_account = drive_ask != DriveAsk::Grant;
    let tok = oauth::authorize(app, &state.http, &client_id, &client_secret, Some(hint), &extra, choose_account).await.map_err(|e| {
        // Kero's own client: nothing for the user to change in Google Cloud.
        if builtin && e.downcast_ref::<oauth::AccessDenied>().is_some() {
            anyhow!("{BUILTIN_DENIED}")
        } else {
            e
        }
    })?;
    let refresh = tok
        .refresh_token
        .clone()
        .ok_or_else(|| anyhow!("Google 没有返回 refresh token，请重试"))?;
    let user = oauth::userinfo(&state.http, &tok.access_token).await?;
    // The permission was asked for one account: nothing is stored when another one answered.
    if drive_ask == DriveAsk::Grant && !user.email.eq_ignore_ascii_case(hint) {
        return Err(drive::coded("wrong_account", &user.email));
    }
    if custom && !builtin {
        oauth::store_client_secret(&client_id, &client_secret)?;
    }
    oauth::store_refresh_token(&user.email, &refresh)?;
    state.tokens.lock().unwrap().insert(
        user.email.clone(),
        (
            tok.access_token.clone(),
            Instant::now() + Duration::from_secs(tok.expires_in),
        ),
    );
    let cfg = state.update_config(|c| {
        let color = c
            .accounts
            .iter()
            .find(|a| a.email == user.email)
            .map(|a| a.color.clone())
            .unwrap_or_else(|| ACCOUNT_COLORS[c.accounts.len() % ACCOUNT_COLORS.len()].to_string());
        c.accounts.retain(|a| a.email != user.email);
        c.accounts.push(GoogleAccount {
            email: user.email.clone(),
            name: user.name.clone(),
            picture: user.picture.clone(),
            color,
            scopes: tok
                .scope
                .as_deref()
                .unwrap_or("")
                .split_whitespace()
                .map(|s| s.to_string())
                .collect(),
            client_id: client_id.clone(),
        });
    })?;
    // Google lets people untick permissions on the consent page.
    let granted = tok.scope.as_deref().unwrap_or("");
    // Asked for the whole Drive: the narrow permission an account may still hold is not it.
    if drive_ask == DriveAsk::Grant && !granted.split_whitespace().any(|s| s == drive::DRIVE_SCOPE) {
        return Err(drive::coded("unticked", ""));
    }
    let missing = missing_scopes(granted);
    if !missing.is_empty() {
        bail!(
            "已登录 {}，但没有授予{}权限。请点这个账号的「重新登录」，并在 Google 授权页勾选所有权限。",
            user.email,
            missing.join("、")
        );
    }
    Ok(AppInfo::from_config(&cfg))
}

/// Why Google can refuse a sign-in through the client built into Kero. (No error code in the
/// text: the settings page offers "open test users" for the code, which is for your own client.)
const BUILTIN_DENIED: &str = "Google 拒绝了登录。常见原因：1）在授权页点了「取消」；2）账号所属的组织（如学校、公司）禁止未验证的应用——可以在「高级」里为这个账号使用组织自己的 OAuth 客户端；3）Kero 的 Google 登录名额已满（Google 验证通过之前最多 100 个用户），请联系开发者。";

fn missing_scopes(granted: &str) -> Vec<&'static str> {
    let g: Vec<&str> = granted.split_whitespace().collect();
    let mut out = Vec::new();
    if !g.contains(&CALENDAR_SCOPE) {
        out.push("日历");
    }
    if !g.contains(&oauth::GMAIL_SCOPE) {
        out.push("Gmail");
    }
    out
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountStatus {
    pub email: String,
    pub ok: bool,
    /// "" | "expired" | "client" | "admin" | "scopes" | "credential" | "network" | "other"
    pub kind: String,
    pub message: String,
    /// The account signs in with its own OAuth client instead of the default.
    pub own_client: bool,
}

/// Check every account against Google (fresh token + granted scopes).
#[tauri::command]
pub async fn google_account_status(state: State<'_, AppState>) -> CmdResult<Vec<AccountStatus>> {
    let cfg = state.config_snapshot();
    let default_id = default_client_id(&cfg);
    let checks = cfg.accounts.iter().map(|a| {
        let state = state.inner();
        let email = a.email.clone();
        let own_client = !a.client_id.trim().is_empty() && a.client_id.trim() != default_id;
        async move {
            let mut st = AccountStatus { email: email.clone(), ok: false, kind: String::new(), message: String::new(), own_client };
            if oauth::load_refresh_token(&email).is_err() {
                st.kind = "credential".into();
                st.message = "这台电脑上找不到这个账号的登录凭证，请重新登录。".into();
                return st;
            }
            let token = match fresh_token(state, &email).await {
                Ok(t) => t,
                Err(e) => {
                    match e.downcast_ref::<oauth::RefreshError>() {
                        Some(r) => {
                            st.kind = r.kind.into();
                            st.message = r.message.clone();
                        }
                        None => {
                            st.kind = if e.to_string().contains("OAuth 客户端密钥") { "client" } else { "network" }.into();
                            st.message = format!("{e:#}");
                        }
                    }
                    return st;
                }
            };
            match oauth::granted_scopes(&state.http, &token).await {
                Ok(scopes) => {
                    let missing = missing_scopes(&scopes.join(" "));
                    if !missing.is_empty() {
                        st.kind = "scopes".into();
                        st.message = format!("没有授予{}权限，请重新登录并勾选所有权限。", missing.join("、"));
                        return st;
                    }
                }
                Err(_) => {}
            }
            st.ok = true;
            st
        }
    });
    Ok(join_all(checks).await)
}

#[tauri::command]
pub async fn google_remove_account(app: AppHandle, email: String) -> CmdResult<AppInfo> {
    let state = app.state::<AppState>();
    if let Ok(refresh) = oauth::load_refresh_token(&email) {
        oauth::revoke(&state.http, &refresh).await;
    }
    oauth::delete_refresh_token(&email);
    state.tokens.lock().unwrap().remove(&email);
    let prefix = format!("{email}|");
    let cfg = state
        .update_config(|c| {
            c.accounts.retain(|a| a.email != email);
            c.hidden_calendars.retain(|k| !k.starts_with(&prefix));
        })
        .map_err(to_err)?;
    Ok(AppInfo::from_config(&cfg))
}

// ---------------------------------------------------------------- calendar

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarInfo {
    pub account: String,
    pub id: String,
    pub summary: String,
    pub color: String,
    pub primary: bool,
    pub access_role: String,
    pub hidden: bool,
    /// The calendar's default notification times (minutes before; "popup" ones only).
    pub default_reminders: Vec<i64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalEvent {
    pub id: String,
    pub account: String,
    pub calendar_id: String,
    pub title: String,
    pub start: String,
    pub end: String,
    pub all_day: bool,
    pub location: Option<String>,
    pub description: Option<String>,
    pub html_link: Option<String>,
    pub color: String,
    /// "Name <email>" (or the email) of each attendee.
    pub attendees: Vec<String>,
    /// Google Meet / video call link.
    pub meet_link: Option<String>,
    /// The series a repeating event belongs to.
    pub recurring_event_id: Option<String>,
    /// When to notify, in minutes before the start ("popup" reminders; the
    /// calendar's defaults when the event uses them). Empty = no reminder.
    pub reminders: Vec<i64>,
}

/// Minutes of the "popup" entries of a Google reminders list.
fn popup_minutes(list: Option<&Value>) -> Vec<i64> {
    let mut out: Vec<i64> = list
        .and_then(|v| v.as_array())
        .map(|a| {
            a.iter()
                .filter(|r| r.get("method").and_then(|m| m.as_str()).unwrap_or("popup") == "popup")
                .filter_map(|r| r.get("minutes").and_then(|m| m.as_i64()))
                .filter(|m| (0..=40320).contains(m))
                .collect()
        })
        .unwrap_or_default();
    out.sort_unstable();
    out.dedup();
    out
}

async fn calendars_for(state: &AppState, email: &str, hidden: &[String]) -> Result<Vec<CalendarInfo>> {
    let body = get_json(
        state,
        email,
        &format!("{CAL_BASE}/users/me/calendarList"),
        &[("maxResults", "250".to_string())],
    )
    .await?;
    let items = body
        .get("items")
        .and_then(|v| v.as_array())
        .cloned()
        .unwrap_or_default();
    let mut out: Vec<CalendarInfo> = items
        .iter()
        .filter_map(|it| {
            let id = it.get("id")?.as_str()?.to_string();
            let summary = it
                .get("summaryOverride")
                .or_else(|| it.get("summary"))
                .and_then(|v| v.as_str())
                .unwrap_or(&id)
                .to_string();
            let key = format!("{email}|{id}");
            Some(CalendarInfo {
                account: email.to_string(),
                summary,
                color: it
                    .get("backgroundColor")
                    .and_then(|v| v.as_str())
                    .unwrap_or("#4f7cff")
                    .to_string(),
                primary: it.get("primary").and_then(|v| v.as_bool()).unwrap_or(false),
                access_role: it
                    .get("accessRole")
                    .and_then(|v| v.as_str())
                    .unwrap_or("reader")
                    .to_string(),
                hidden: hidden.contains(&key),
                default_reminders: popup_minutes(it.get("defaultReminders")),
                id,
            })
        })
        .collect();
    out.sort_by(|a, b| b.primary.cmp(&a.primary).then(a.summary.cmp(&b.summary)));
    Ok(out)
}

async fn all_calendars(state: &AppState) -> (Vec<CalendarInfo>, Vec<String>) {
    let cfg = state.config_snapshot();
    let futures = cfg
        .accounts
        .iter()
        .map(|a| calendars_for(state, &a.email, &cfg.hidden_calendars));
    let results = join_all(futures).await;
    let mut cals = Vec::new();
    let mut errors = Vec::new();
    for (acc, r) in cfg.accounts.iter().zip(results) {
        match r {
            Ok(mut c) => cals.append(&mut c),
            Err(e) => errors.push(format!("{}: {e:#}", acc.email)),
        }
    }
    (cals, errors)
}

#[tauri::command]
pub async fn calendar_list(state: State<'_, AppState>) -> CmdResult<Vec<CalendarInfo>> {
    let (cals, errors) = all_calendars(&state).await;
    if cals.is_empty() && !errors.is_empty() {
        return Err(errors.join("\n"));
    }
    Ok(cals)
}

fn parse_event(v: &Value, cal: &CalendarInfo) -> Option<CalEvent> {
    if v.get("status").and_then(|s| s.as_str()) == Some("cancelled") {
        return None;
    }
    let start = v.get("start")?;
    let end = v.get("end")?;
    let (start_s, all_day) = match start.get("dateTime").and_then(|x| x.as_str()) {
        Some(dt) => (dt.to_string(), false),
        None => (start.get("date")?.as_str()?.to_string(), true),
    };
    let end_s = end
        .get("dateTime")
        .or_else(|| end.get("date"))
        .and_then(|x| x.as_str())
        .unwrap_or(&start_s)
        .to_string();
    let s = |k: &str| v.get(k).and_then(|x| x.as_str()).map(|x| x.to_string());
    Some(CalEvent {
        id: s("id")?,
        account: cal.account.clone(),
        calendar_id: cal.id.clone(),
        title: s("summary").unwrap_or_else(|| "（无标题）".to_string()),
        start: start_s,
        end: end_s,
        all_day,
        location: s("location"),
        description: s("description"),
        html_link: s("htmlLink"),
        recurring_event_id: s("recurringEventId"),
        reminders: match v.get("reminders") {
            Some(r) if r.get("useDefault").and_then(|u| u.as_bool()).unwrap_or(false) => cal.default_reminders.clone(),
            Some(r) => popup_minutes(r.get("overrides")),
            None => cal.default_reminders.clone(),
        },
        color: cal.color.clone(),
        attendees: v
            .get("attendees")
            .and_then(|a| a.as_array())
            .map(|a| {
                a.iter()
                    .filter(|x| !x.get("resource").and_then(|r| r.as_bool()).unwrap_or(false))
                    .filter_map(|x| {
                        let email = x.get("email").and_then(|e| e.as_str()).unwrap_or("");
                        let name = x.get("displayName").and_then(|e| e.as_str()).unwrap_or("");
                        match (name.is_empty(), email.is_empty()) {
                            (false, false) => Some(format!("{name} <{email}>")),
                            (false, true) => Some(name.to_string()),
                            (true, false) => Some(email.to_string()),
                            _ => None,
                        }
                    })
                    .collect()
            })
            .unwrap_or_default(),
        meet_link: s("hangoutLink").or_else(|| {
            v.pointer("/conferenceData/entryPoints")
                .and_then(|e| e.as_array())
                .and_then(|e| e.iter().find(|x| x.get("entryPointType").and_then(|t| t.as_str()) == Some("video")))
                .and_then(|x| x.get("uri"))
                .and_then(|u| u.as_str())
                .map(|u| u.to_string())
        }),
    })
}

async fn events_for(state: &AppState, cal: &CalendarInfo, time_min: &str, time_max: &str) -> Result<Vec<CalEvent>> {
    let url = format!("{CAL_BASE}/calendars/{}/events", urlencoding::encode(&cal.id));
    let mut out = Vec::new();
    let mut page_token: Option<String> = None;
    // Follow pagination, but cap it so a huge calendar can't stall the UI.
    for _ in 0..5 {
        let mut query = vec![
            ("timeMin", time_min.to_string()),
            ("timeMax", time_max.to_string()),
            ("singleEvents", "true".to_string()),
            ("orderBy", "startTime".to_string()),
            ("maxResults", "1000".to_string()),
        ];
        if let Some(t) = &page_token {
            query.push(("pageToken", t.clone()));
        }
        let body = get_json(state, &cal.account, &url, &query).await?;
        if let Some(items) = body.get("items").and_then(|v| v.as_array()) {
            out.extend(items.iter().filter_map(|it| parse_event(it, cal)));
        }
        page_token = body
            .get("nextPageToken")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string());
        if page_token.is_none() {
            break;
        }
    }
    Ok(out)
}

/// Events of every visible calendar of every account in [timeMin, timeMax).
#[tauri::command]
pub async fn calendar_events(
    state: State<'_, AppState>,
    time_min: String,
    time_max: String,
) -> CmdResult<Vec<CalEvent>> {
    events_between(&state, &time_min, &time_max).await
}

/// Events of all visible calendars; errors only when nothing could be loaded.
pub async fn events_between(state: &AppState, time_min: &str, time_max: &str) -> Result<Vec<CalEvent>, String> {
    let (cals, mut errors) = all_calendars(state).await;
    let visible: Vec<&CalendarInfo> = cals.iter().filter(|c| !c.hidden).collect();
    let results = join_all(visible.iter().map(|c| events_for(state, c, time_min, time_max))).await;
    let mut events = Vec::new();
    for (cal, r) in visible.iter().zip(results) {
        match r {
            Ok(mut e) => events.append(&mut e),
            Err(e) => errors.push(format!("{} / {}: {e:#}", cal.account, cal.summary)),
        }
    }
    if events.is_empty() && !errors.is_empty() {
        return Err(errors.join("\n"));
    }
    if !errors.is_empty() {
        crate::klog!("some calendars failed: {}", errors.join("; "));
    }
    events.sort_by(|a, b| a.start.cmp(&b.start));
    Ok(events)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewEvent {
    pub account: String,
    pub calendar_id: String,
    pub title: String,
    /// RFC 3339 for timed events, "YYYY-MM-DD" for all-day events.
    pub start: String,
    /// Exclusive end ("YYYY-MM-DD" of the following day for all-day events).
    pub end: String,
    pub all_day: bool,
    pub location: Option<String>,
    pub description: Option<String>,
    /// RRULE lines for a repeating event (weekly classes).
    #[serde(default)]
    pub recurrence: Vec<String>,
    /// IANA time zone; required by Google for repeating timed events.
    #[serde(default)]
    pub time_zone: Option<String>,
}

#[tauri::command]
pub async fn calendar_create_event(state: State<'_, AppState>, input: NewEvent) -> CmdResult<CalEvent> {
    create_event(&state, input).await.map_err(to_err)
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventPatch {
    pub account: String,
    pub calendar_id: String,
    pub event_id: String,
    pub title: Option<String>,
    /// RFC 3339 (timed events only).
    pub start: Option<String>,
    pub end: Option<String>,
    pub description: Option<String>,
}

/// Change some fields of an event (a focus block that grew longer, a title).
#[tauri::command]
pub async fn calendar_patch_event(state: State<'_, AppState>, input: EventPatch) -> CmdResult<()> {
    patch_event(&state, input).await.map_err(to_err)
}

async fn patch_event(state: &AppState, input: EventPatch) -> Result<()> {
    let mut body = json!({});
    if let Some(t) = &input.title {
        body["summary"] = json!(t);
    }
    if let Some(s) = &input.start {
        body["start"] = json!({ "dateTime": s });
    }
    if let Some(e) = &input.end {
        body["end"] = json!({ "dateTime": e });
    }
    if let Some(d) = &input.description {
        body["description"] = json!(d);
    }
    let token = access_token(state, &input.account).await?;
    let url = format!(
        "{CAL_BASE}/calendars/{}/events/{}",
        urlencoding::encode(&input.calendar_id),
        urlencoding::encode(&input.event_id)
    );
    let resp = state.http.patch(&url).bearer_auth(token).json(&body).send().await?;
    let status = resp.status();
    if !status.is_success() {
        let v: Value = resp.json().await.unwrap_or(Value::Null);
        bail!("修改日程失败 {status}: {}", api_error_message(&v));
    }
    Ok(())
}

/// Delete an event (undoing a focus block written a moment ago).
#[tauri::command]
pub async fn calendar_delete_event(state: State<'_, AppState>, account: String, calendar_id: String, event_id: String) -> CmdResult<()> {
    async {
        let token = access_token(&state, &account).await?;
        let url = format!(
            "{CAL_BASE}/calendars/{}/events/{}",
            urlencoding::encode(&calendar_id),
            urlencoding::encode(&event_id)
        );
        let resp = state.http.delete(&url).bearer_auth(token).send().await?;
        let status = resp.status();
        // 410: already gone.
        if !status.is_success() && status.as_u16() != 410 {
            let v: Value = resp.json().await.unwrap_or(Value::Null);
            bail!("删除日程失败 {status}: {}", api_error_message(&v));
        }
        Ok(())
    }
    .await
    .map_err(to_err)
}

/// Make a calendar in an account (Kero's own "focus" calendar); returns its id.
#[tauri::command]
pub async fn calendar_create_calendar(state: State<'_, AppState>, account: String, summary: String, time_zone: Option<String>) -> CmdResult<String> {
    async {
        let token = access_token(&state, &account).await?;
        let mut body = json!({ "summary": summary });
        if let Some(tz) = time_zone.filter(|s| !s.trim().is_empty()) {
            body["timeZone"] = json!(tz);
        }
        let resp = state.http.post(format!("{CAL_BASE}/calendars")).bearer_auth(token).json(&body).send().await?;
        let status = resp.status();
        let v: Value = resp.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            bail!("新建日历失败 {status}: {}", api_error_message(&v));
        }
        v.get("id").and_then(|x| x.as_str()).map(|s| s.to_string()).ok_or_else(|| anyhow!("新建日历失败：没有返回 id"))
    }
    .await
    .map_err(to_err)
}

async fn create_event(state: &AppState, input: NewEvent) -> Result<CalEvent> {
    let time_key = if input.all_day { "date" } else { "dateTime" };
    let mut body = json!({
        "summary": input.title,
        "start": { time_key: input.start },
        "end": { time_key: input.end },
    });
    if let Some(tz) = input.time_zone.as_ref().filter(|s| !s.trim().is_empty() && !input.all_day) {
        body["start"]["timeZone"] = json!(tz);
        body["end"]["timeZone"] = json!(tz);
    }
    if !input.recurrence.is_empty() {
        body["recurrence"] = json!(input.recurrence);
    }
    if let Some(l) = input.location.as_ref().filter(|s| !s.trim().is_empty()) {
        body["location"] = json!(l);
    }
    if let Some(d) = input.description.as_ref().filter(|s| !s.trim().is_empty()) {
        body["description"] = json!(d);
    }
    let token = access_token(state, &input.account).await?;
    let url = format!(
        "{CAL_BASE}/calendars/{}/events",
        urlencoding::encode(&input.calendar_id)
    );
    let resp = state.http.post(&url).bearer_auth(token).json(&body).send().await?;
    let status = resp.status();
    let v: Value = resp.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        bail!("创建日程失败 {status}: {}", api_error_message(&v));
    }
    let cfg = state.config_snapshot();
    let (cals, _) = all_calendars(state).await;
    let cal = cals
        .into_iter()
        .find(|c| c.account == input.account && c.id == input.calendar_id)
        .unwrap_or(CalendarInfo {
            account: input.account.clone(),
            id: input.calendar_id.clone(),
            summary: String::new(),
            color: cfg
                .accounts
                .iter()
                .find(|a| a.email == input.account)
                .map(|a| a.color.clone())
                .unwrap_or_else(|| "#4f7cff".into()),
            primary: false,
            access_role: "owner".into(),
            hidden: false,
            default_reminders: Vec::new(),
        });
    parse_event(&v, &cal).ok_or_else(|| anyhow!("无法解析新建的日程"))
}

#[cfg(test)]
mod tests {
    use super::*;

    const OWN: Option<(&str, &str)> = Some(("own.apps.googleusercontent.com", "own-secret"));
    const BUILTIN: Option<(&str, &str)> = Some(("kero.apps.googleusercontent.com", "kero-secret"));

    fn stored(id: &str) -> Option<String> {
        (id == "school.apps.googleusercontent.com").then(|| "school-secret".to_string())
    }

    fn id_of(c: Option<(String, String)>) -> Option<String> {
        c.map(|(id, _)| id)
    }

    #[test]
    fn new_sign_ins_use_your_own_client_before_the_builtin_one() {
        assert_eq!(id_of(pick_client(None, BUILTIN, "", stored)).as_deref(), Some("kero.apps.googleusercontent.com"));
        assert_eq!(id_of(pick_client(OWN, BUILTIN, "", stored)).as_deref(), Some("own.apps.googleusercontent.com"));
        assert_eq!(id_of(pick_client(OWN, None, "", stored)).as_deref(), Some("own.apps.googleusercontent.com"));
        assert_eq!(pick_client(None, None, "", stored), None);
    }

    #[test]
    fn an_account_keeps_the_client_it_signed_in_with() {
        // Signed in with the built-in client, then you filled in your own: still the built-in one.
        assert_eq!(
            pick_client(OWN, BUILTIN, "kero.apps.googleusercontent.com", stored),
            Some(("kero.apps.googleusercontent.com".to_string(), "kero-secret".to_string()))
        );
        // Signed in with your own client, which is still the default.
        assert_eq!(
            pick_client(OWN, BUILTIN, "own.apps.googleusercontent.com", stored),
            Some(("own.apps.googleusercontent.com".to_string(), "own-secret".to_string()))
        );
        // A client just for this account (or the default you replaced): its secret is in the keychain.
        assert_eq!(
            pick_client(None, BUILTIN, "school.apps.googleusercontent.com", stored),
            Some(("school.apps.googleusercontent.com".to_string(), "school-secret".to_string()))
        );
        // A client Kero no longer knows: sign in again, never another client's secret.
        assert_eq!(pick_client(OWN, BUILTIN, "gone.apps.googleusercontent.com", stored), None);
        // A build without the built-in client doesn't know that ID either.
        assert_eq!(pick_client(OWN, None, "kero.apps.googleusercontent.com", stored), None);
    }
}
