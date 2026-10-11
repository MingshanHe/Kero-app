//! AI assistant: OpenAI-compatible chat completions with streaming and a
//! tool loop over the user's Kero data (see tools.rs). The API key is kept
//! in the OS keychain.

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::fsutil::write_atomic;
use crate::state::AppState;
use crate::tools::{self, ToolCtx};
use crate::vault;
use anyhow::{anyhow, bail, Context, Result};
use chrono::{Duration, Local};
use futures::StreamExt;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use tauri::{AppHandle, Emitter, Manager, State};

const KEYRING_SERVICE: &str = "app.kero.desktop.ai";
const MAX_STEPS: usize = 8;

fn key_entry() -> Result<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, "default").map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

fn api_key() -> Result<String> {
    key_entry()?
        .get_password()
        .map_err(|_| anyhow!("还没有设置 AI 的 API Key，请在「设置 → AI 助理」中填写"))
}

fn http() -> Result<reqwest::Client> {
    // No overall timeout: streamed answers can take a while.
    Ok(reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(20))
        .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
        .build()?)
}

fn endpoint(base: &str, path: &str) -> String {
    format!("{}/{}", base.trim_end_matches('/'), path.trim_start_matches('/'))
}

// ---------------------------------------------------------------- settings

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettingsInput {
    pub base_url: String,
    pub model: String,
    pub allow_google: bool,
    pub auto_brief: bool,
    /// None = keep the stored key, "" = delete it.
    pub api_key: Option<String>,
}

#[tauri::command]
pub fn ai_set_config(state: State<'_, AppState>, input: AiSettingsInput) -> CmdResult<AppInfo> {
    (|| -> Result<_> {
        let mut has_key = state.config_snapshot().ai.has_key;
        if let Some(k) = input.api_key.as_deref() {
            let k = k.trim();
            if k.is_empty() {
                let _ = key_entry()?.delete_credential();
                has_key = false;
            } else {
                key_entry()?
                    .set_password(k)
                    .map_err(|e| anyhow!("无法保存 API Key：{e}"))?;
                has_key = true;
            }
        }
        let cfg = state.update_config(|c| {
            c.ai.base_url = if input.base_url.trim().is_empty() {
                "https://api.openai.com/v1".into()
            } else {
                input.base_url.trim().to_string()
            };
            c.ai.model = input.model.trim().to_string();
            c.ai.allow_google = input.allow_google;
            c.ai.auto_brief = input.auto_brief;
            c.ai.has_key = has_key;
        })?;
        Ok(AppInfo::from_config(&cfg))
    })()
    .map_err(to_err)
}

/// Model ids offered by the endpoint (also a connectivity test).
#[tauri::command]
pub async fn ai_models(state: State<'_, AppState>) -> CmdResult<Vec<String>> {
    async {
        let cfg = state.config_snapshot().ai;
        let resp = http()?
            .get(endpoint(&cfg.base_url, "models"))
            .bearer_auth(api_key()?)
            .send()
            .await?;
        let status = resp.status();
        let v: Value = resp.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            bail!("{status}: {}", error_message(&v));
        }
        let mut ids: Vec<String> = v
            .get("data")
            .and_then(|d| d.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|m| m.get("id")?.as_str().map(|s| s.to_string()))
                    .collect()
            })
            .unwrap_or_default();
        ids.sort();
        Ok::<_, anyhow::Error>(ids)
    }
    .await
    .map_err(to_err)
}

fn error_message(v: &Value) -> String {
    v.pointer("/error/message")
        .and_then(|m| m.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| v.to_string())
}

// ---------------------------------------------------------------- chat

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChatInput {
    pub request_id: String,
    pub messages: Vec<ChatMessage>,
    /// Let the model call Kero tools.
    #[serde(default)]
    pub tools: bool,
    /// Extra material for the system prompt (paper text, mail thread…).
    #[serde(default)]
    pub context: Option<String>,
}

fn lang_name(lang: &str) -> &'static str {
    match vault::norm_lang(lang) {
        "en" => "English",
        "ja" => "Japanese",
        _ => "Simplified Chinese",
    }
}

fn system_prompt(lang: &str, with_tools: bool, context: Option<&str>) -> String {
    let today = Local::now().date_naive();
    let mut s = format!(
        "You are Kero, the research assistant built into the user's personal research-management app \
         (journal, papers, mail, calendar, project boards, paper submissions). \
         Today is {} ({}). Reply in {} unless the user writes in another language. \
         Be concise and concrete; use Markdown.",
        today.format("%Y-%m-%d"),
        vault::weekday_name(today, "en"),
        lang_name(lang)
    );
    if with_tools {
        s.push_str(
            " Use the tools to look up the user's own data instead of guessing. \
             Only create tasks or write to the journal when the user explicitly asks.",
        );
    }
    if let Some(c) = context.filter(|c| !c.trim().is_empty()) {
        s.push_str("\n\n--- Context ---\n");
        s.push_str(c);
    }
    s
}

#[derive(Default, Debug)]
struct ToolCallAcc {
    id: String,
    name: String,
    arguments: String,
}

/// One streamed completion. Returns (text, tool calls).
async fn stream_once(
    app: &AppHandle,
    request_id: &str,
    messages: &[Value],
    tools_json: Option<&[Value]>,
) -> Result<(String, Vec<ToolCallAcc>)> {
    let state = app.state::<AppState>();
    let cfg = state.config_snapshot().ai;
    if cfg.model.trim().is_empty() {
        bail!("请先在「设置 → AI 助理」中填写模型名称");
    }
    let mut body = json!({ "model": cfg.model, "messages": messages, "stream": true });
    if let Some(t) = tools_json.filter(|t| !t.is_empty()) {
        body["tools"] = json!(t);
    }
    let resp = http()?
        .post(endpoint(&cfg.base_url, "chat/completions"))
        .bearer_auth(api_key()?)
        .json(&body)
        .send()
        .await
        .context("无法连接 AI 服务")?;
    let status = resp.status();
    if !status.is_success() {
        let v: Value = resp.json().await.unwrap_or(Value::Null);
        bail!("AI 服务返回错误 {status}: {}", error_message(&v));
    }

    let mut text = String::new();
    let mut calls: BTreeMap<u64, ToolCallAcc> = BTreeMap::new();
    // Raw bytes: a network chunk can end in the middle of a multi-byte
    // character (Chinese, Japanese), so only decode complete lines.
    let mut buf: Vec<u8> = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if state.ai_cancelled.lock().unwrap_or_else(|e| e.into_inner()).contains(request_id) {
            break;
        }
        buf.extend_from_slice(&chunk?);
        while let Some(pos) = buf.iter().position(|b| *b == b'\n') {
            let raw: Vec<u8> = buf.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&raw);
            let line = line.trim();
            let Some(data) = line.strip_prefix("data:") else {
                continue;
            };
            let data = data.trim();
            if data == "[DONE]" {
                continue;
            }
            let Ok(v) = serde_json::from_str::<Value>(data) else {
                continue;
            };
            let delta = &v["choices"][0]["delta"];
            if let Some(c) = delta.get("content").and_then(|c| c.as_str()) {
                if !c.is_empty() {
                    text.push_str(c);
                    let _ = app.emit("ai-stream", json!({ "id": request_id, "delta": c }));
                }
            }
            if let Some(tcs) = delta.get("tool_calls").and_then(|t| t.as_array()) {
                for tc in tcs {
                    let idx = tc.get("index").and_then(|i| i.as_u64()).unwrap_or(0);
                    let acc = calls.entry(idx).or_default();
                    if let Some(id) = tc.get("id").and_then(|x| x.as_str()) {
                        acc.id = id.to_string();
                    }
                    if let Some(n) = tc.pointer("/function/name").and_then(|x| x.as_str()) {
                        acc.name.push_str(n);
                    }
                    if let Some(a) = tc.pointer("/function/arguments").and_then(|x| x.as_str()) {
                        acc.arguments.push_str(a);
                    }
                }
            }
        }
    }
    Ok((text, calls.into_values().filter(|c| !c.name.is_empty()).collect()))
}

/// Run a conversation (with tool calls) and return the final answer.
/// Text is streamed to the UI as `ai-stream` events, tool use as `ai-tool`.
#[tauri::command]
pub async fn ai_chat(app: AppHandle, input: ChatInput) -> CmdResult<String> {
    crate::license::require_pro(&app.state::<AppState>()).map_err(to_err)?;
    let started = std::time::Instant::now();
    crate::kinfo!(
        "ai_chat {} start: {} message(s), tools={}",
        input.request_id,
        input.messages.len(),
        input.tools
    );
    let result = run_chat(&app, &input).await;
    match &result {
        Ok(text) => crate::kinfo!("ai_chat {} done in {:.1}s ({} chars)", input.request_id, started.elapsed().as_secs_f32(), text.chars().count()),
        Err(e) => crate::klog!("ai_chat {} failed after {:.1}s: {e:#}", input.request_id, started.elapsed().as_secs_f32()),
    }
    app.state::<AppState>()
        .ai_cancelled
        .lock()
        .unwrap_or_else(|e| e.into_inner())
        .remove(&input.request_id);
    result.map_err(to_err)
}

async fn run_chat(app: &AppHandle, input: &ChatInput) -> Result<String> {
    let state = app.state::<AppState>();
    let cfg = state.config_snapshot();
    let lang = cfg.lang();
    let ctx = ToolCtx {
        root: state.require_root()?,
        lang: lang.clone(),
        state: Some(state.inner()),
        allow_google: cfg.ai.allow_google,
    };
    let tool_list = if input.tools { tools::openai_tools(&ctx) } else { vec![] };
    let mut messages: Vec<Value> = vec![json!({
        "role": "system",
        "content": system_prompt(&lang, input.tools, input.context.as_deref())
    })];
    for m in &input.messages {
        let role = if m.role == "assistant" { "assistant" } else { "user" };
        messages.push(json!({ "role": role, "content": m.content }));
    }
    let mut answer = String::new();
    for _ in 0..MAX_STEPS {
        let (text, calls) = stream_once(app, &input.request_id, &messages, Some(&tool_list)).await?;
        answer.push_str(&text);
        if calls.is_empty() || state.ai_cancelled.lock().unwrap_or_else(|e| e.into_inner()).contains(&input.request_id) {
            return Ok(answer);
        }
        messages.push(json!({
            "role": "assistant",
            "content": if text.is_empty() { Value::Null } else { json!(text) },
            "tool_calls": calls.iter().map(|c| json!({
                "id": c.id, "type": "function",
                "function": { "name": c.name, "arguments": c.arguments }
            })).collect::<Vec<_>>()
        }));
        for c in &calls {
            let args: Value = serde_json::from_str(if c.arguments.trim().is_empty() {
                "{}"
            } else {
                &c.arguments
            })
            .unwrap_or(json!({}));
            let _ = app.emit(
                "ai-tool",
                json!({ "id": input.request_id, "name": c.name, "args": args }),
            );
            let t0 = std::time::Instant::now();
            let result = match tools::call(&ctx, &c.name, &args).await {
                Ok(r) => {
                    crate::kinfo!("ai tool {} ok in {}ms ({} chars)", c.name, t0.elapsed().as_millis(), r.chars().count());
                    r
                }
                Err(e) => {
                    crate::klog!("ai tool {} failed in {}ms: {e:#}", c.name, t0.elapsed().as_millis());
                    format!("Error: {e:#}")
                }
            };
            messages.push(json!({ "role": "tool", "tool_call_id": c.id, "content": result }));
        }
        if !answer.is_empty() {
            answer.push_str("\n\n");
        }
    }
    bail!("助理调用工具的次数过多，已停止")
}

#[tauri::command]
pub fn ai_cancel(state: State<'_, AppState>, request_id: String) {
    state.ai_cancelled.lock().unwrap_or_else(|e| e.into_inner()).insert(request_id);
}

// ---------------------------------------------------------------- today / brief

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BriefData {
    pub date: String,
    pub events: Vec<crate::google::CalEvent>,
    pub events_error: Option<String>,
    pub unread: Vec<crate::google::gmail::ThreadSummary>,
    pub tasks_overdue: Vec<tools::TaskInfo>,
    pub tasks_due: Vec<tools::TaskInfo>,
    pub tasks_doing: Vec<tools::TaskInfo>,
    pub submissions: Vec<tools::SubmissionInfo>,
    pub reading: Vec<crate::library::PaperMeta>,
    pub yesterday_plan: String,
    pub journal_today: bool,
}

/// Everything the Today page shows (and the AI brief summarises).
#[tauri::command]
pub async fn brief_data(state: State<'_, AppState>, date: String) -> CmdResult<BriefData> {
    async {
        let root = state.require_root()?;
        let d = vault::parse_date(&date)?;
        let has_google = !state.config_snapshot().accounts.is_empty();

        let (events, events_error) = if has_google {
            let start = d
                .and_hms_opt(0, 0, 0)
                .and_then(|x| x.and_local_timezone(Local).single());
            let end = start.map(|s| s + Duration::days(1));
            match (start, end) {
                (Some(s), Some(e)) => {
                    match crate::google::events_between(&state, &s.to_rfc3339(), &e.to_rfc3339()).await {
                        Ok(ev) => (ev, None),
                        Err(e) => (vec![], Some(e)),
                    }
                }
                _ => (vec![], None),
            }
        } else {
            (vec![], None)
        };
        let unread = if has_google {
            crate::google::gmail::unread_threads(&state, 8).await
        } else {
            vec![]
        };

        let all_tasks = tools::tasks(&root)?;
        let ds = d.format("%Y-%m-%d").to_string();
        let soon = (d + Duration::days(3)).format("%Y-%m-%d").to_string();
        let open: Vec<&tools::TaskInfo> = all_tasks.iter().filter(|t| !t.done).collect();
        let tasks_overdue = open
            .iter()
            .filter(|t| !t.due.is_empty() && t.due < ds)
            .map(|t| (*t).clone())
            .collect();
        let mut tasks_due: Vec<tools::TaskInfo> = open
            .iter()
            .filter(|t| !t.due.is_empty() && t.due >= ds && t.due <= soon)
            .map(|t| (*t).clone())
            .collect();
        tasks_due.sort_by(|a, b| a.due.cmp(&b.due));
        let tasks_doing = open
            .iter()
            .filter(|t| t.in_progress && !tasks_due_contains(&tasks_due, t))
            .take(8)
            .map(|t| (*t).clone())
            .collect();

        let limit = (d + Duration::days(21)).format("%Y-%m-%d").to_string();
        let mut submissions: Vec<tools::SubmissionInfo> = tools::submissions(&root)
            .into_iter()
            .filter(|s| tools::is_active_status(&s.status))
            .filter(|s| s.deadline.is_empty() || s.deadline.as_str() <= limit.as_str())
            .collect();
        submissions.sort_by(|a, b| match (a.deadline.is_empty(), b.deadline.is_empty()) {
            (false, false) => a.deadline.cmp(&b.deadline),
            (true, false) => std::cmp::Ordering::Greater,
            (false, true) => std::cmp::Ordering::Less,
            _ => a.title.cmp(&b.title),
        });

        let mut reading: Vec<crate::library::PaperMeta> = crate::library::list_all(&root.join(vault::LIBRARY_DIR))
            .into_iter()
            .filter(|p| p.status == "reading")
            .collect();
        reading.sort_by(|a, b| b.updated_at.cmp(&a.updated_at));
        reading.truncate(6);

        let yesterday = std::fs::read_to_string(vault::journal_path(&root, d - Duration::days(1))).unwrap_or_default();
        Ok::<_, anyhow::Error>(BriefData {
            date: ds,
            events,
            events_error,
            unread,
            tasks_overdue,
            tasks_due,
            tasks_doing,
            submissions,
            reading,
            yesterday_plan: plan_section(&yesterday),
            journal_today: vault::journal_path(&root, d).exists(),
        })
    }
    .await
    .map_err(to_err)
}

fn tasks_due_contains(list: &[tools::TaskInfo], t: &tools::TaskInfo) -> bool {
    list.iter().any(|x| x.id == t.id && x.project_id == t.project_id)
}

/// The "plan for tomorrow" part of a journal entry: the last section that
/// contains unchecked tasks.
pub fn plan_section(md: &str) -> String {
    let mut sections: Vec<(String, Vec<String>)> = vec![(String::new(), vec![])];
    for line in md.lines() {
        if line.starts_with("## ") {
            sections.push((line.trim_start_matches('#').trim().to_string(), vec![]));
        } else if let Some(last) = sections.last_mut() {
            last.1.push(line.to_string());
        }
    }
    sections
        .into_iter()
        .rev()
        .find(|(_, lines)| {
            lines
                .iter()
                .any(|l| l.trim_start().starts_with("- [ ]") && l.trim().len() > 5)
        })
        .map(|(title, lines)| {
            let items: Vec<String> = lines
                .into_iter()
                .filter(|l| l.trim_start().starts_with("- [") && l.trim().len() > 5)
                .collect();
            format!("{title}\n{}", items.join("\n")).trim().to_string()
        })
        .unwrap_or_default()
}

fn brief_path(root: &std::path::Path, date: &str) -> Result<std::path::PathBuf> {
    vault::parse_date(date)?;
    Ok(root.join(vault::META_DIR).join("briefs").join(format!("{date}.md")))
}

#[tauri::command]
pub fn brief_read(state: State<'_, AppState>, date: String) -> CmdResult<Option<String>> {
    (|| -> Result<_> {
        let p = brief_path(&state.require_root()?, &date)?;
        Ok(std::fs::read_to_string(p).ok())
    })()
    .map_err(to_err)
}

#[tauri::command]
pub fn brief_write(state: State<'_, AppState>, date: String, content: String) -> CmdResult<()> {
    (|| -> Result<_> {
        let p = brief_path(&state.require_root()?, &date)?;
        write_atomic(&p, content.as_bytes())
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- MCP info

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpInfo {
    pub command: String,
    pub args: Vec<String>,
}

#[tauri::command]
pub fn mcp_info() -> CmdResult<McpInfo> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    Ok(McpInfo {
        command: exe.to_string_lossy().to_string(),
        args: vec!["--mcp".into()],
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_plan_section() {
        let md =
            "# 2026-10-10\n\n## 今日完成\n- a\n\n## 明日计划\n- [ ] 和导师讨论\n- [x] 更新周报\n- [ ] \n\n## 备注\n";
        let p = plan_section(md);
        assert!(p.starts_with("明日计划"));
        assert!(p.contains("和导师讨论"));
        assert!(p.contains("更新周报"));
        assert_eq!(plan_section("# nothing"), "");
    }

    #[test]
    fn prompt_mentions_language_and_context() {
        let s = system_prompt("ja", true, Some("PAPER TEXT"));
        assert!(s.contains("Japanese"));
        assert!(s.contains("PAPER TEXT"));
        assert!(s.contains("tools"));
    }
}
