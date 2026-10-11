//! Google accounts (desktop OAuth with loopback redirect + PKCE) and
//! Google Calendar access. Refresh tokens are kept in the OS keychain.

pub mod gmail;
mod oauth;

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::config::GoogleAccount;
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use futures::future::join_all;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Manager, State};

const CAL_BASE: &str = "https://www.googleapis.com/calendar/v3";
const ACCOUNT_COLORS: [&str; 6] = ["#4f7cff", "#e2574c", "#2fa36b", "#f2a33a", "#8e5cf6", "#16a2b8"];

// ---------------------------------------------------------------- tokens

fn client_credentials(state: &AppState) -> Result<(String, String)> {
    let c = state.config_snapshot();
    if c.google_client_id.trim().is_empty() || c.google_client_secret.trim().is_empty() {
        bail!("请先在设置中填写 Google OAuth 客户端 ID 和密钥");
    }
    Ok((c.google_client_id, c.google_client_secret))
}

/// A valid access token for `email`, refreshing it when needed.
async fn access_token(state: &AppState, email: &str) -> Result<String> {
    let cached = { state.tokens.lock().unwrap().get(email).cloned() };
    if let Some((token, expiry)) = cached {
        if expiry > Instant::now() + Duration::from_secs(60) {
            return Ok(token);
        }
    }
    let (client_id, client_secret) = client_credentials(state)?;
    let refresh = oauth::load_refresh_token(email)?;
    let tok = oauth::refresh(&state.http, &client_id, &client_secret, &refresh)
        .await
        .with_context(|| format!("{email} 的登录已失效，请在设置中重新登录"))?;
    let expiry = Instant::now() + Duration::from_secs(tok.expires_in);
    state
        .tokens
        .lock()
        .unwrap()
        .insert(email.to_string(), (tok.access_token.clone(), expiry));
    Ok(tok.access_token)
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

#[tauri::command]
pub async fn google_add_account(app: AppHandle) -> CmdResult<AppInfo> {
    let state = app.state::<AppState>();
    add_account(&app, &state).await.map_err(to_err)
}

async fn add_account(app: &AppHandle, state: &AppState) -> Result<AppInfo> {
    let (client_id, client_secret) = client_credentials(state)?;
    let tok = oauth::authorize(app, &state.http, &client_id, &client_secret).await?;
    let refresh = tok
        .refresh_token
        .clone()
        .ok_or_else(|| anyhow!("Google 没有返回 refresh token，请重试"))?;
    let user = oauth::userinfo(&state.http, &tok.access_token).await?;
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
        });
    })?;
    Ok(AppInfo::from_config(&cfg))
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
        color: cal.color.clone(),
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
        eprintln!("[kero] some calendars failed: {}", errors.join("; "));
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
}

#[tauri::command]
pub async fn calendar_create_event(state: State<'_, AppState>, input: NewEvent) -> CmdResult<CalEvent> {
    create_event(&state, input).await.map_err(to_err)
}

async fn create_event(state: &AppState, input: NewEvent) -> Result<CalEvent> {
    let time_key = if input.all_day { "date" } else { "dateTime" };
    let mut body = json!({
        "summary": input.title,
        "start": { time_key: input.start },
        "end": { time_key: input.end },
    });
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
        });
    parse_event(&v, &cal).ok_or_else(|| anyhow!("无法解析新建的日程"))
}
