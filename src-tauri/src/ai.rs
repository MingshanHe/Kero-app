//! AI assistant: streaming chat with a tool loop over the user's Kero data (see tools.rs), through
//! an OpenAI-compatible endpoint or Claude's own API (see llm.rs). The API key is kept in the OS
//! keychain. The desktop pet uses the same settings (its own model, if chosen).

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::config::AiConfig;
use crate::fsutil::write_atomic;
use crate::llm::{self, Msg, Provider};
use crate::state::AppState;
use crate::tools::{self, ToolCtx};
use crate::vault;
use anyhow::{anyhow, bail, Result};
use chrono::{Duration, Local};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, Manager, State};

const KEYRING_SERVICE: &str = "app.kero.desktop.ai";
const MAX_STEPS: usize = 8;
/// Length limit for an answer (Claude needs one; stepped down if a model allows less).
pub const MAX_TOKENS: u32 = 16000;

fn key_entry() -> Result<keyring::Entry> {
    keyring::Entry::new(KEYRING_SERVICE, "default").map_err(|e| anyhow!("无法访问系统钥匙串：{e}"))
}

fn api_key() -> Result<String> {
    key_entry()?
        .get_password()
        .map_err(|_| anyhow!("还没有设置 AI 的 API Key，请在「设置 → AI 助理」中填写"))
}

/// The service in the settings, with the key from the keychain.
pub(crate) fn endpoint(cfg: &AiConfig) -> Result<llm::Endpoint> {
    Ok(llm::Endpoint {
        provider: Provider::from_config(&cfg.provider, &cfg.base_url),
        base_url: cfg.base_url.clone(),
        key: api_key()?,
    })
}

/// The model for a use: "assistant" (default), "pet" (chat with the pet) or "avatar" (drawing the
/// pet). An empty pet / avatar model means the assistant's.
pub(crate) fn model_for(cfg: &AiConfig, purpose: &str) -> String {
    let pick = match purpose {
        "pet" => cfg.pet_model.trim(),
        "avatar" => cfg.avatar_model.trim(),
        _ => "",
    };
    if pick.is_empty() { cfg.model.trim().to_string() } else { pick.to_string() }
}

// ---------------------------------------------------------------- settings

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiSettingsInput {
    /// "openai" (OpenAI-compatible) or "anthropic" (Claude).
    #[serde(default)]
    pub provider: Option<String>,
    pub base_url: String,
    pub model: String,
    #[serde(default)]
    pub pet_model: Option<String>,
    #[serde(default)]
    pub avatar_model: Option<String>,
    pub allow_google: bool,
    pub auto_brief: bool,
    /// None = keep the stored key, "" = delete it.
    pub api_key: Option<String>,
}

#[tauri::command(async)]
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
            if let Some(p) = input.provider.as_deref() {
                c.ai.provider = if p == "anthropic" { "anthropic".into() } else { "openai".into() };
            }
            let anthropic = Provider::from_config(&c.ai.provider, input.base_url.trim()) == Provider::Anthropic;
            c.ai.base_url = if input.base_url.trim().is_empty() {
                if anthropic { llm::DEFAULT_ANTHROPIC_URL.into() } else { "https://api.openai.com/v1".into() }
            } else {
                input.base_url.trim().to_string()
            };
            c.ai.model = input.model.trim().to_string();
            if let Some(m) = input.pet_model.as_deref() {
                c.ai.pet_model = m.trim().to_string();
            }
            if let Some(m) = input.avatar_model.as_deref() {
                c.ai.avatar_model = m.trim().to_string();
            }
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
        llm::models(&endpoint(&cfg)?).await
    }
    .await
    .map_err(to_err)
}

// ---------------------------------------------------------------- chat

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct ImageInput {
    /// A data URL ("data:image/png;base64,…") or plain base64.
    pub data: String,
    /// File name or media type, when `data` is plain base64.
    #[serde(default)]
    pub name: String,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct ChatMessage {
    pub role: String,
    pub content: String,
    #[serde(default)]
    pub images: Vec<ImageInput>,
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
    /// "assistant" (default), "pet" or "avatar": which model to use.
    #[serde(default)]
    pub purpose: Option<String>,
    /// Instead of Kero's assistant prompt (the pet window, drawing an avatar).
    #[serde(default)]
    pub system: Option<String>,
}

fn lang_name(lang: &str) -> &'static str {
    match vault::norm_lang(lang) {
        "en" => "English",
        "ja" => "Japanese",
        "ko" => "Korean",
        _ => "Simplified Chinese",
    }
}

pub(crate) fn lang_label(lang: &str) -> &'static str {
    lang_name(lang)
}

/// (stable part, changing part) of the assistant's system prompt. The stable part, with the
/// context (a paper, a mail thread), is what Claude caches between questions.
fn system_prompt(lang: &str, with_tools: bool, context: Option<&str>) -> (String, String) {
    let today = Local::now().date_naive();
    let mut s = format!(
        "You are Kero, the research assistant built into the user's personal research-management app \
         (journal, papers, mail, calendar, project boards, paper submissions). \
         Reply in {} unless the user writes in another language. \
         Be concise and concrete; use Markdown.",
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
    let dynamic = format!("Today is {} ({}).", today.format("%Y-%m-%d"), vault::weekday_name(today, "en"));
    (s, dynamic)
}

/// Kero's tools in the neutral form llm.rs sends to either service.
pub(crate) fn tool_defs(ctx: &ToolCtx) -> Vec<llm::ToolDef> {
    tools::openai_tools(ctx)
        .into_iter()
        .filter_map(|v| {
            let f = v.get("function")?;
            Some(llm::ToolDef {
                name: f.get("name")?.as_str()?.to_string(),
                description: f.get("description").and_then(|d| d.as_str()).unwrap_or("").to_string(),
                params: f.get("parameters").cloned().unwrap_or_else(|| json!({ "type": "object", "properties": {} })),
            })
        })
        .collect()
}

/// The chat's messages as llm.rs takes them (images decoded, empty turns dropped).
pub(crate) fn to_msgs(messages: &[ChatMessage]) -> Vec<Msg> {
    let msgs = messages
        .iter()
        .map(|m| {
            if m.role == "assistant" {
                Msg::assistant(m.content.clone())
            } else {
                Msg::User {
                    text: m.content.clone(),
                    images: m.images.iter().filter_map(|i| llm::image_from(&i.data, &i.name)).collect(),
                }
            }
        })
        .collect();
    llm::clean_history(msgs)
}

/// Run a conversation (with tool calls) and return the final answer.
/// Text is streamed to the UI as `ai-stream` events, tool use as `ai-tool`, and a reply cut off by
/// the length limit ends with an `ai-stop` event.
#[tauri::command]
pub async fn ai_chat(app: AppHandle, input: ChatInput) -> CmdResult<String> {
    crate::license::require_pro(&app.state::<AppState>()).map_err(to_err)?;
    let started = std::time::Instant::now();
    crate::kinfo!(
        "ai_chat {} start: {} message(s), tools={}, purpose={}",
        input.request_id,
        input.messages.len(),
        input.tools,
        input.purpose.as_deref().unwrap_or("assistant")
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

/// What a tool loop produced.
pub(crate) struct LoopResult {
    pub text: String,
    pub stop: llm::Stop,
    pub usage: llm::Usage,
}

/// The tool loop shared by the assistant and the pet: ask, run the tools the model calls, ask
/// again, up to MAX_STEPS times. `on_text` gets the streamed text; `on_tool` each tool call.
pub(crate) async fn tool_loop(
    app: &AppHandle,
    request_id: &str,
    ep: &llm::Endpoint,
    model: &str,
    system: (&str, &str),
    mut messages: Vec<Msg>,
    tool_list: &[llm::ToolDef],
    ctx: &ToolCtx<'_>,
    mut extra_tool: impl FnMut(&str, &Value) -> Option<String>,
    mut on_text: impl FnMut(&str),
    mut on_tool: impl FnMut(&str, &Value),
) -> Result<LoopResult> {
    let state = app.state::<AppState>();
    let cancelled = || state.ai_cancelled.lock().unwrap_or_else(|e| e.into_inner()).contains(request_id);
    let mut answer = String::new();
    let mut usage = llm::Usage::default();
    for _ in 0..MAX_STEPS {
        let req = llm::Request {
            model,
            system_stable: system.0,
            system_dynamic: system.1,
            messages: &messages,
            tools: tool_list,
            max_tokens: MAX_TOKENS,
        };
        let reply = llm::stream(ep, &req, &mut on_text, &cancelled).await?;
        usage.add(reply.usage);
        answer.push_str(&reply.text);
        if reply.calls.is_empty() || reply.stop == llm::Stop::Cancelled || cancelled() {
            return Ok(LoopResult { text: answer, stop: reply.stop, usage });
        }
        messages.push(reply.as_msg());
        let mut results = vec![];
        for c in &reply.calls {
            let args: Value = serde_json::from_str(if c.arguments.trim().is_empty() { "{}" } else { &c.arguments }).unwrap_or(json!({}));
            on_tool(&c.name, &args);
            let t0 = std::time::Instant::now();
            let result = match extra_tool(&c.name, &args) {
                Some(r) => r,
                None => match tools::call(ctx, &c.name, &args).await {
                    Ok(r) => {
                        crate::kinfo!("ai tool {} ok in {}ms ({} chars)", c.name, t0.elapsed().as_millis(), r.chars().count());
                        r
                    }
                    Err(e) => {
                        crate::klog!("ai tool {} failed in {}ms: {e:#}", c.name, t0.elapsed().as_millis());
                        format!("Error: {e:#}")
                    }
                },
            };
            results.push((c.id.clone(), crate::index::strip_color_tags(&result)));
        }
        messages.push(Msg::ToolResults(results));
        if !answer.is_empty() {
            answer.push_str("\n\n");
        }
    }
    bail!("助理调用工具的次数过多，已停止")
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
    let tool_list = if input.tools { tool_defs(&ctx) } else { vec![] };
    let (stable, dynamic) = match input.system.as_deref().filter(|s| !s.trim().is_empty()) {
        Some(sys) => {
            let today = Local::now().date_naive();
            let mut st = sys.to_string();
            if let Some(c) = input.context.as_deref().filter(|c| !c.trim().is_empty()) {
                st.push_str("\n\n--- Context ---\n");
                st.push_str(c);
            }
            (st, format!("Today is {} ({}).", today.format("%Y-%m-%d"), vault::weekday_name(today, "en")))
        }
        None => system_prompt(&lang, input.tools, input.context.as_deref()),
    };
    let ep = endpoint(&cfg.ai)?;
    let model = model_for(&cfg.ai, input.purpose.as_deref().unwrap_or("assistant"));
    let id = input.request_id.clone();
    let out = tool_loop(
        app,
        &input.request_id,
        &ep,
        &model,
        (&stable, &dynamic),
        to_msgs(&input.messages),
        &tool_list,
        &ctx,
        |_, _| None,
        |t| {
            let _ = app.emit("ai-stream", json!({ "id": id, "delta": t }));
        },
        |name, args| {
            let _ = app.emit("ai-tool", json!({ "id": id, "name": name, "args": args }));
        },
    )
    .await?;
    if out.stop == llm::Stop::Length {
        let _ = app.emit("ai-stop", json!({ "id": input.request_id, "reason": "length" }));
    }
    crate::kinfo!("ai_chat {} usage: in {} (cached {}), out {}", input.request_id, out.usage.input, out.usage.cache_read, out.usage.output);
    Ok(out.text)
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

#[tauri::command(async)]
pub fn brief_read(state: State<'_, AppState>, date: String) -> CmdResult<Option<String>> {
    (|| -> Result<_> {
        let p = brief_path(&state.require_root()?, &date)?;
        Ok(std::fs::read_to_string(p).ok())
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn brief_write(state: State<'_, AppState>, date: String, content: String) -> CmdResult<()> {
    (|| -> Result<_> {
        let p = brief_path(&state.require_root()?, &date)?;
        write_atomic(&p, content.as_bytes())
    })()
    .map_err(to_err)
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
        let (s, d) = system_prompt("ja", true, Some("PAPER TEXT"));
        assert!(s.contains("Japanese"));
        assert!(s.contains("PAPER TEXT"));
        assert!(s.contains("tools"));
        assert!(d.starts_with("Today is"));
    }

    #[test]
    fn models_per_purpose() {
        let mut c = AiConfig::default();
        c.model = "big".into();
        assert_eq!(model_for(&c, "pet"), "big");
        c.pet_model = "small".into();
        assert_eq!(model_for(&c, "pet"), "small");
        assert_eq!(model_for(&c, "avatar"), "big");
        assert_eq!(model_for(&c, "assistant"), "big");
    }
}
