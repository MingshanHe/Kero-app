//! Talking to the language model, for the assistant and the desktop pet: either an
//! OpenAI-compatible endpoint (`/chat/completions`: OpenAI, DeepSeek, Qwen, Kimi, Gemini,
//! OpenRouter…) or Claude's own Messages API (`/v1/messages`). Both are streamed, take tool
//! calls and images, and report why they stopped. Claude's prompt caching is used for the part
//! of the system prompt that stays the same between calls.

use anyhow::{anyhow, bail, Context, Result};
use futures::StreamExt;
use serde_json::{json, Value};
use std::collections::BTreeMap;

pub const ANTHROPIC_VERSION: &str = "2023-06-01";
pub const DEFAULT_ANTHROPIC_URL: &str = "https://api.anthropic.com";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Provider {
    OpenAi,
    Anthropic,
}

impl Provider {
    /// "anthropic" / "openai"; "" (older settings) = Claude when the address is Anthropic's.
    pub fn from_config(provider: &str, base_url: &str) -> Self {
        match provider {
            "anthropic" => Provider::Anthropic,
            "openai" => Provider::OpenAi,
            _ if base_url.contains("anthropic.com") => Provider::Anthropic,
            _ => Provider::OpenAi,
        }
    }
}

#[derive(Debug, Clone)]
pub struct Endpoint {
    pub provider: Provider,
    pub base_url: String,
    pub key: String,
}

impl Endpoint {
    fn url(&self, path: &str) -> String {
        let base = self.base_url.trim().trim_end_matches('/');
        match self.provider {
            Provider::OpenAi => format!("{base}/{path}"),
            Provider::Anthropic => {
                let base = if base.is_empty() { DEFAULT_ANTHROPIC_URL } else { base };
                // "https://api.anthropic.com" and ".../v1" both work.
                let base = base.strip_suffix("/v1").unwrap_or(base);
                format!("{base}/v1/{path}")
            }
        }
    }

    fn request(&self, client: &reqwest::Client, method: reqwest::Method, path: &str) -> reqwest::RequestBuilder {
        let r = client.request(method, self.url(path));
        match self.provider {
            Provider::OpenAi => r.bearer_auth(self.key.trim()),
            Provider::Anthropic => r
                .header("x-api-key", self.key.trim())
                .header("anthropic-version", ANTHROPIC_VERSION),
        }
    }
}

pub fn http() -> Result<reqwest::Client> {
    // No overall timeout: streamed answers can take a while.
    Ok(reqwest::Client::builder()
        .connect_timeout(std::time::Duration::from_secs(20))
        .user_agent(concat!("Kero/", env!("CARGO_PKG_VERSION")))
        .build()?)
}

// ---------------------------------------------------------------- messages

#[derive(Debug, Clone)]
pub struct Image {
    /// "image/png", "image/jpeg", "image/webp", "image/gif".
    pub media_type: String,
    /// Base64, without the "data:" prefix.
    pub data: String,
}

#[derive(Debug, Clone, Default)]
pub struct ToolCall {
    pub id: String,
    pub name: String,
    /// JSON text.
    pub arguments: String,
}

#[derive(Debug, Clone)]
pub enum Msg {
    User { text: String, images: Vec<Image> },
    Assistant {
        text: String,
        calls: Vec<ToolCall>,
        /// Claude's content blocks as they came (thinking blocks must be sent back with tool results).
        raw: Option<Value>,
    },
    ToolResults(Vec<(String, String)>),
}

impl Msg {
    pub fn user(text: impl Into<String>) -> Self {
        Msg::User { text: text.into(), images: vec![] }
    }
    pub fn assistant(text: impl Into<String>) -> Self {
        Msg::Assistant { text: text.into(), calls: vec![], raw: None }
    }
}

/// Drops empty messages (a reply stopped before its first word), joins two user or two plain
/// assistant messages in a row, and starts with the user: Claude refuses all three otherwise.
pub fn clean_history(msgs: Vec<Msg>) -> Vec<Msg> {
    let mut out: Vec<Msg> = Vec::with_capacity(msgs.len());
    for m in msgs {
        match m {
            Msg::User { text, images } if text.trim().is_empty() && images.is_empty() => continue,
            Msg::Assistant { text, calls, .. } if text.trim().is_empty() && calls.is_empty() => continue,
            Msg::User { text, images } => {
                if let Some(Msg::User { text: t, images: i }) = out.last_mut() {
                    if !text.trim().is_empty() {
                        if !t.is_empty() {
                            t.push_str("\n\n");
                        }
                        t.push_str(&text);
                    }
                    i.extend(images);
                } else {
                    out.push(Msg::User { text, images });
                }
            }
            Msg::Assistant { text, calls, raw } => {
                let joinable = calls.is_empty() && matches!(out.last(), Some(Msg::Assistant { calls: c, .. }) if c.is_empty());
                if joinable {
                    if let Some(Msg::Assistant { text: t, raw: r, .. }) = out.last_mut() {
                        t.push_str("\n\n");
                        t.push_str(&text);
                        *r = None;
                    }
                } else {
                    out.push(Msg::Assistant { text, calls, raw });
                }
            }
            other => out.push(other),
        }
    }
    while matches!(out.first(), Some(Msg::Assistant { .. }) | Some(Msg::ToolResults(_))) {
        out.remove(0);
    }
    out
}

#[derive(Debug, Clone)]
pub struct ToolDef {
    pub name: String,
    pub description: String,
    pub params: Value,
}

pub struct Request<'a> {
    pub model: &'a str,
    /// The part of the system prompt that is the same from call to call (Claude caches it).
    pub system_stable: &'a str,
    /// The part that changes (today's date, the current state…).
    pub system_dynamic: &'a str,
    pub messages: &'a [Msg],
    pub tools: &'a [ToolDef],
    pub max_tokens: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Stop {
    End,
    /// The answer hit the length limit.
    Length,
    Tools,
    Cancelled,
}

impl Stop {
    pub fn as_str(&self) -> &'static str {
        match self {
            Stop::End => "end",
            Stop::Length => "length",
            Stop::Tools => "tools",
            Stop::Cancelled => "cancelled",
        }
    }
}

#[derive(Debug, Clone, Copy, Default)]
pub struct Usage {
    pub input: u64,
    pub output: u64,
    /// Input tokens read from Claude's prompt cache (charged at a fraction).
    pub cache_read: u64,
}

impl Usage {
    pub fn add(&mut self, o: Usage) {
        self.input += o.input;
        self.output += o.output;
        self.cache_read += o.cache_read;
    }
}

#[derive(Debug, Clone)]
pub struct Reply {
    pub text: String,
    pub calls: Vec<ToolCall>,
    pub raw: Option<Value>,
    pub stop: Stop,
    pub usage: Usage,
}

impl Reply {
    /// The assistant turn to put back into the conversation (for the tool loop).
    pub fn as_msg(&self) -> Msg {
        Msg::Assistant { text: self.text.clone(), calls: self.calls.clone(), raw: self.raw.clone() }
    }
}

fn error_message(v: &Value) -> String {
    v.pointer("/error/message")
        .and_then(|m| m.as_str())
        .map(|s| s.to_string())
        .unwrap_or_else(|| v.to_string())
}

/// A short hint for the usual failures, after the service's own words.
fn error_hint(status: u16, msg: &str) -> &'static str {
    let m = msg.to_ascii_lowercase();
    match status {
        401 => "（API Key 不对，或者不是这个服务的 Key）",
        402 => "（账户余额不足）",
        403 if m.contains("credit") || m.contains("billing") || m.contains("balance") => "（账户余额不足）",
        403 => "（这个 Key 没有权限使用这个模型或接口）",
        404 if m.contains("model") => "（找不到这个模型：检查「模型」的名称）",
        404 => "（地址不对：检查「接口地址」）",
        429 => "（请求太频繁或额度用完了，稍后再试）",
        500..=599 => "（服务暂时出问题，稍后再试）",
        400 if m.contains("credit") || m.contains("balance") => "（账户余额不足）",
        _ => "",
    }
}

// ---------------------------------------------------------------- models

/// Model ids offered by the endpoint (also a connection test).
pub async fn models(ep: &Endpoint) -> Result<Vec<String>> {
    let client = http()?;
    let path = match ep.provider {
        Provider::OpenAi => "models",
        Provider::Anthropic => "models?limit=1000",
    };
    let resp = ep.request(&client, reqwest::Method::GET, path).send().await.context("无法连接 AI 服务")?;
    let status = resp.status();
    let v: Value = resp.json().await.unwrap_or(Value::Null);
    if !status.is_success() {
        let msg = error_message(&v);
        bail!("{status}: {msg}{}", error_hint(status.as_u16(), &msg));
    }
    let mut ids: Vec<String> = v
        .get("data")
        .and_then(|d| d.as_array())
        .map(|a| a.iter().filter_map(|m| m.get("id")?.as_str().map(|s| s.to_string())).collect())
        .unwrap_or_default();
    ids.sort();
    ids.dedup();
    Ok(ids)
}

// ---------------------------------------------------------------- request bodies

fn openai_body(req: &Request, max_tokens: Option<u32>) -> Value {
    let mut system = req.system_stable.to_string();
    if !req.system_dynamic.trim().is_empty() {
        if !system.is_empty() {
            system.push_str("\n\n");
        }
        system.push_str(req.system_dynamic);
    }
    let mut messages = vec![json!({ "role": "system", "content": system })];
    for m in req.messages {
        match m {
            Msg::User { text, images } if images.is_empty() => messages.push(json!({ "role": "user", "content": text })),
            Msg::User { text, images } => {
                let mut parts: Vec<Value> = images
                    .iter()
                    .map(|i| json!({ "type": "image_url", "image_url": { "url": format!("data:{};base64,{}", i.media_type, i.data) } }))
                    .collect();
                if !text.is_empty() {
                    parts.push(json!({ "type": "text", "text": text }));
                }
                messages.push(json!({ "role": "user", "content": parts }));
            }
            Msg::Assistant { text, calls, .. } if calls.is_empty() => messages.push(json!({ "role": "assistant", "content": text })),
            Msg::Assistant { text, calls, .. } => messages.push(json!({
                "role": "assistant",
                "content": if text.is_empty() { Value::Null } else { json!(text) },
                "tool_calls": calls.iter().map(|c| json!({
                    "id": c.id, "type": "function",
                    "function": { "name": c.name, "arguments": if c.arguments.trim().is_empty() { "{}" } else { c.arguments.as_str() } }
                })).collect::<Vec<_>>()
            })),
            Msg::ToolResults(results) => {
                for (id, content) in results {
                    messages.push(json!({ "role": "tool", "tool_call_id": id, "content": content }));
                }
            }
        }
    }
    let mut body = json!({ "model": req.model, "messages": messages, "stream": true });
    if !req.tools.is_empty() {
        body["tools"] = json!(req
            .tools
            .iter()
            .map(|t| json!({ "type": "function", "function": { "name": t.name, "description": t.description, "parameters": t.params } }))
            .collect::<Vec<_>>());
    }
    // Only when asked: some OpenAI models refuse max_tokens and some other services the newer name.
    if let Some(n) = max_tokens {
        body["max_tokens"] = json!(n);
    }
    body
}

fn anthropic_content(m: &Msg) -> (&'static str, Vec<Value>) {
    match m {
        Msg::User { text, images } => {
            let mut blocks: Vec<Value> = images
                .iter()
                .map(|i| json!({ "type": "image", "source": { "type": "base64", "media_type": i.media_type, "data": i.data } }))
                .collect();
            if !text.trim().is_empty() {
                blocks.push(json!({ "type": "text", "text": text }));
            }
            ("user", blocks)
        }
        Msg::Assistant { raw: Some(Value::Array(blocks)), .. } if !blocks.is_empty() => ("assistant", blocks.clone()),
        Msg::Assistant { text, calls, .. } => {
            let mut blocks = vec![];
            if !text.trim().is_empty() {
                blocks.push(json!({ "type": "text", "text": text }));
            }
            for c in calls {
                let input: Value = serde_json::from_str(&c.arguments).unwrap_or_else(|_| json!({}));
                blocks.push(json!({ "type": "tool_use", "id": c.id, "name": c.name, "input": input }));
            }
            ("assistant", blocks)
        }
        Msg::ToolResults(results) => (
            "user",
            results
                .iter()
                .map(|(id, content)| json!({ "type": "tool_result", "tool_use_id": id, "content": content }))
                .collect(),
        ),
    }
}

fn anthropic_body(req: &Request, max_tokens: u32) -> Value {
    let mut system = vec![];
    if !req.system_stable.trim().is_empty() {
        system.push(json!({ "type": "text", "text": req.system_stable, "cache_control": { "type": "ephemeral" } }));
    }
    if !req.system_dynamic.trim().is_empty() {
        system.push(json!({ "type": "text", "text": req.system_dynamic }));
    }
    // Tool results and the next question are both "user": one message.
    let mut messages: Vec<Value> = vec![];
    for m in req.messages {
        let (role, blocks) = anthropic_content(m);
        if blocks.is_empty() {
            continue;
        }
        let same_role = messages.last().map(|l| l["role"].as_str() == Some(role)).unwrap_or(false);
        if same_role {
            if let Some(arr) = messages.last_mut().and_then(|l| l["content"].as_array_mut()) {
                arr.extend(blocks);
            }
        } else {
            messages.push(json!({ "role": role, "content": blocks }));
        }
    }
    let mut body = json!({ "model": req.model, "max_tokens": max_tokens, "messages": messages, "stream": true });
    if !system.is_empty() {
        body["system"] = json!(system);
    }
    if !req.tools.is_empty() {
        let n = req.tools.len();
        body["tools"] = json!(req
            .tools
            .iter()
            .enumerate()
            .map(|(i, t)| {
                let mut v = json!({ "name": t.name, "description": t.description, "input_schema": t.params });
                // The tool list rarely changes: cache it with the system prompt.
                if i + 1 == n {
                    v["cache_control"] = json!({ "type": "ephemeral" });
                }
                v
            })
            .collect::<Vec<_>>());
    }
    body
}

// ---------------------------------------------------------------- streaming

/// Splits a byte stream into SSE "data:" payloads. Network chunks can end in the middle of a
/// multi-byte character (Chinese, Japanese), so only complete lines are decoded.
struct SseLines {
    buf: Vec<u8>,
}

impl SseLines {
    fn push(&mut self, chunk: &[u8]) -> Vec<String> {
        self.buf.extend_from_slice(chunk);
        let mut out = vec![];
        while let Some(pos) = self.buf.iter().position(|b| *b == b'\n') {
            let raw: Vec<u8> = self.buf.drain(..=pos).collect();
            let line = String::from_utf8_lossy(&raw);
            if let Some(data) = line.trim().strip_prefix("data:") {
                let d = data.trim();
                if !d.is_empty() && d != "[DONE]" {
                    out.push(d.to_string());
                }
            }
        }
        out
    }
}

/// Text vectors (`/embeddings`, OpenAI-compatible services only: OpenAI, Gemini, Ollama, …), in
/// the order of `texts`. Claude has no embeddings API.
pub async fn embed(ep: &Endpoint, model: &str, texts: &[String]) -> Result<Vec<Vec<f32>>> {
    if ep.provider == Provider::Anthropic {
        bail!("Claude 没有向量（embedding）接口：请选一个 OpenAI 兼容的服务，或者不填向量模型");
    }
    if model.trim().is_empty() {
        bail!("还没有填写向量模型");
    }
    let client = http()?;
    let mut out = Vec::with_capacity(texts.len());
    for part in texts.chunks(64) {
        let resp = ep
            .request(&client, reqwest::Method::POST, "embeddings")
            .timeout(std::time::Duration::from_secs(90))
            .json(&json!({ "model": model.trim(), "input": part }))
            .send()
            .await
            .context("无法连接 AI 服务")?;
        let status = resp.status();
        let v: Value = resp.json().await.unwrap_or(Value::Null);
        if !status.is_success() {
            let msg = error_message(&v);
            bail!("{status}: {msg}{}", error_hint(status.as_u16(), &msg));
        }
        let mut rows: Vec<(usize, Vec<f32>)> = v
            .get("data")
            .and_then(|d| d.as_array())
            .map(|a| {
                a.iter()
                    .enumerate()
                    .filter_map(|(k, d)| {
                        let idx = d.get("index").and_then(|i| i.as_u64()).map(|i| i as usize).unwrap_or(k);
                        let e = d.get("embedding")?.as_array()?;
                        Some((idx, e.iter().filter_map(|x| x.as_f64()).map(|x| x as f32).collect()))
                    })
                    .collect()
            })
            .unwrap_or_default();
        if rows.len() != part.len() {
            bail!("向量接口返回的数量不对（{} / {}）", rows.len(), part.len());
        }
        rows.sort_by_key(|r| r.0);
        out.extend(rows.into_iter().map(|r| r.1));
    }
    Ok(out)
}


/// One streamed reply. `on_text` gets each piece of text as it arrives; `cancelled` is checked
/// between pieces.
pub async fn stream(
    ep: &Endpoint,
    req: &Request<'_>,
    mut on_text: impl FnMut(&str),
    cancelled: impl Fn() -> bool,
) -> Result<Reply> {
    if req.model.trim().is_empty() {
        bail!("请先在「设置 → AI 助理」中填写模型名称");
    }
    let client = http()?;
    // Claude needs a length limit; not every model allows the same one, so step down if refused.
    let limits: Vec<Option<u32>> = match ep.provider {
        Provider::Anthropic => {
            let mut l = vec![Some(req.max_tokens)];
            for n in [8192, 4096] {
                if n < req.max_tokens {
                    l.push(Some(n));
                }
            }
            l
        }
        Provider::OpenAi => vec![None],
    };
    let mut last_err = None;
    for limit in limits {
        let body = match ep.provider {
            Provider::OpenAi => openai_body(req, limit),
            Provider::Anthropic => anthropic_body(req, limit.unwrap_or(req.max_tokens)),
        };
        let path = match ep.provider {
            Provider::OpenAi => "chat/completions",
            Provider::Anthropic => "messages",
        };
        let resp = ep
            .request(&client, reqwest::Method::POST, path)
            .json(&body)
            .send()
            .await
            .context("无法连接 AI 服务")?;
        let status = resp.status();
        if !status.is_success() {
            let v: Value = resp.json().await.unwrap_or(Value::Null);
            let msg = error_message(&v);
            if status.as_u16() == 400 && msg.contains("max_tokens") && ep.provider == Provider::Anthropic {
                last_err = Some(anyhow!("AI 服务返回错误 {status}: {msg}"));
                continue;
            }
            bail!("AI 服务返回错误 {status}: {msg}{}", error_hint(status.as_u16(), &msg));
        }
        return match ep.provider {
            Provider::OpenAi => read_openai(resp, &mut on_text, &cancelled).await,
            Provider::Anthropic => read_anthropic(resp, &mut on_text, &cancelled).await,
        };
    }
    Err(last_err.unwrap_or_else(|| anyhow!("AI 服务没有回应")))
}

async fn read_openai(resp: reqwest::Response, on_text: &mut impl FnMut(&str), cancelled: &impl Fn() -> bool) -> Result<Reply> {
    let mut text = String::new();
    let mut calls: BTreeMap<u64, ToolCall> = BTreeMap::new();
    let mut finish = String::new();
    let mut usage = Usage::default();
    let mut sse = SseLines { buf: vec![] };
    let mut stream = resp.bytes_stream();
    let mut stop = None;
    while let Some(chunk) = stream.next().await {
        if cancelled() {
            stop = Some(Stop::Cancelled);
            break;
        }
        for data in sse.push(&chunk?) {
            let Ok(v) = serde_json::from_str::<Value>(&data) else {
                continue;
            };
            if let Some(e) = v.get("error") {
                let msg = e.get("message").and_then(|m| m.as_str()).map(|m| m.to_string()).unwrap_or_else(|| e.to_string());
                bail!("AI 服务返回错误：{msg}");
            }
            if let Some(u) = v.get("usage").filter(|u| u.is_object()) {
                usage.input = u.get("prompt_tokens").and_then(|x| x.as_u64()).unwrap_or(usage.input);
                usage.output = u.get("completion_tokens").and_then(|x| x.as_u64()).unwrap_or(usage.output);
            }
            let choice = &v["choices"][0];
            if let Some(f) = choice.get("finish_reason").and_then(|f| f.as_str()) {
                finish = f.to_string();
            }
            let delta = &choice["delta"];
            if let Some(c) = delta.get("content").and_then(|c| c.as_str()) {
                if !c.is_empty() {
                    text.push_str(c);
                    on_text(c);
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
    let calls: Vec<ToolCall> = calls
        .into_values()
        .filter(|c| !c.name.is_empty())
        .enumerate()
        .map(|(i, mut c)| {
            if c.id.is_empty() {
                c.id = format!("call_{i}");
            }
            c
        })
        .collect();
    let stop = stop.unwrap_or(match finish.as_str() {
        "length" => Stop::Length,
        _ if !calls.is_empty() => Stop::Tools,
        _ => Stop::End,
    });
    if usage.output == 0 {
        usage.output = estimate_tokens(&text);
    }
    Ok(Reply { text, calls, raw: None, stop, usage })
}

#[derive(Default)]
struct Block {
    kind: String,
    text: String,
    id: String,
    name: String,
    json: String,
    signature: String,
    data: String,
}

async fn read_anthropic(resp: reqwest::Response, on_text: &mut impl FnMut(&str), cancelled: &impl Fn() -> bool) -> Result<Reply> {
    let mut blocks: BTreeMap<u64, Block> = BTreeMap::new();
    let mut text = String::new();
    let mut stop_reason = String::new();
    let mut usage = Usage::default();
    let mut sse = SseLines { buf: vec![] };
    let mut stream = resp.bytes_stream();
    let mut stop = None;
    while let Some(chunk) = stream.next().await {
        if cancelled() {
            stop = Some(Stop::Cancelled);
            break;
        }
        for data in sse.push(&chunk?) {
            let Ok(v) = serde_json::from_str::<Value>(&data) else {
                continue;
            };
            let idx = v.get("index").and_then(|i| i.as_u64()).unwrap_or(0);
            match v.get("type").and_then(|t| t.as_str()).unwrap_or("") {
                "message_start" => {
                    let u = &v["message"]["usage"];
                    usage.input = u.get("input_tokens").and_then(|x| x.as_u64()).unwrap_or(0)
                        + u.get("cache_creation_input_tokens").and_then(|x| x.as_u64()).unwrap_or(0);
                    usage.cache_read = u.get("cache_read_input_tokens").and_then(|x| x.as_u64()).unwrap_or(0);
                }
                "content_block_start" => {
                    let cb = &v["content_block"];
                    let s = |k: &str| cb.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string();
                    let b = Block { kind: s("type"), text: s("text"), id: s("id"), name: s("name"), data: s("data"), ..Default::default() };
                    if b.kind == "text" && !b.text.is_empty() {
                        text.push_str(&b.text);
                        on_text(&b.text);
                    }
                    blocks.insert(idx, b);
                }
                "content_block_delta" => {
                    let d = &v["delta"];
                    let b = blocks.entry(idx).or_default();
                    let s = |k: &str| d.get(k).and_then(|x| x.as_str()).unwrap_or("");
                    match s("type") {
                        "text_delta" => {
                            let t = s("text");
                            b.text.push_str(t);
                            if !t.is_empty() {
                                text.push_str(t);
                                on_text(t);
                            }
                        }
                        "input_json_delta" => b.json.push_str(s("partial_json")),
                        "thinking_delta" => b.text.push_str(s("thinking")),
                        "signature_delta" => b.signature.push_str(s("signature")),
                        _ => {}
                    }
                }
                "message_delta" => {
                    if let Some(r) = v.pointer("/delta/stop_reason").and_then(|x| x.as_str()) {
                        stop_reason = r.to_string();
                    }
                    if let Some(o) = v.pointer("/usage/output_tokens").and_then(|x| x.as_u64()) {
                        usage.output = o;
                    }
                }
                "error" => bail!("AI 服务返回错误：{}", error_message(&v)),
                _ => {}
            }
        }
    }
    let mut calls = vec![];
    let mut raw = vec![];
    for b in blocks.into_values() {
        match b.kind.as_str() {
            "text" => {
                if !b.text.is_empty() {
                    raw.push(json!({ "type": "text", "text": b.text }));
                }
            }
            "thinking" => raw.push(json!({ "type": "thinking", "thinking": b.text, "signature": b.signature })),
            "redacted_thinking" => raw.push(json!({ "type": "redacted_thinking", "data": b.data })),
            "tool_use" => {
                let args = if b.json.trim().is_empty() { "{}".to_string() } else { b.json };
                let input: Value = serde_json::from_str(&args).unwrap_or_else(|_| json!({}));
                raw.push(json!({ "type": "tool_use", "id": b.id, "name": b.name, "input": input }));
                calls.push(ToolCall { id: b.id, name: b.name, arguments: args });
            }
            _ => {}
        }
    }
    let stop = stop.unwrap_or(match stop_reason.as_str() {
        "max_tokens" => Stop::Length,
        "tool_use" => Stop::Tools,
        _ if !calls.is_empty() => Stop::Tools,
        _ => Stop::End,
    });
    if usage.output == 0 {
        usage.output = estimate_tokens(&text);
    }
    Ok(Reply { text, calls, raw: Some(Value::Array(raw)), stop, usage })
}

/// Rough count for services that don't report usage (CJK ≈ 1 token per character).
pub fn estimate_tokens(s: &str) -> u64 {
    let mut n = 0f64;
    for c in s.chars() {
        n += if c.is_ascii() { 0.27 } else { 1.0 };
    }
    n.ceil() as u64
}

/// "data:image/png;base64,AAAA" or plain base64 with a file name → Image.
pub fn image_from(data: &str, name_or_type: &str) -> Option<Image> {
    let (media_type, b64) = if let Some(rest) = data.strip_prefix("data:") {
        let (head, b64) = rest.split_once(',')?;
        (head.trim_end_matches(";base64").to_string(), b64.to_string())
    } else {
        let lower = name_or_type.to_ascii_lowercase();
        let t = if lower.starts_with("image/") {
            lower
        } else if lower.ends_with(".png") {
            "image/png".into()
        } else if lower.ends_with(".webp") {
            "image/webp".into()
        } else if lower.ends_with(".gif") {
            "image/gif".into()
        } else {
            "image/jpeg".into()
        };
        (t, data.to_string())
    };
    if !["image/png", "image/jpeg", "image/webp", "image/gif"].contains(&media_type.as_str()) || b64.is_empty() {
        return None;
    }
    Some(Image { media_type, data: b64 })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_and_urls() {
        assert_eq!(Provider::from_config("", "https://api.anthropic.com/v1"), Provider::Anthropic);
        assert_eq!(Provider::from_config("", "https://api.openai.com/v1"), Provider::OpenAi);
        assert_eq!(Provider::from_config("openai", "https://api.anthropic.com/v1"), Provider::OpenAi);
        let a = Endpoint { provider: Provider::Anthropic, base_url: "https://api.anthropic.com/v1/".into(), key: "k".into() };
        assert_eq!(a.url("messages"), "https://api.anthropic.com/v1/messages");
        let a = Endpoint { provider: Provider::Anthropic, base_url: "".into(), key: "k".into() };
        assert_eq!(a.url("models"), "https://api.anthropic.com/v1/models");
        let o = Endpoint { provider: Provider::OpenAi, base_url: "https://api.deepseek.com/v1/".into(), key: "k".into() };
        assert_eq!(o.url("chat/completions"), "https://api.deepseek.com/v1/chat/completions");
    }

    #[test]
    fn history_is_cleaned() {
        let h = clean_history(vec![
            Msg::assistant("hello, I'm Kero"),
            Msg::user("q1"),
            Msg::assistant(""),
            Msg::user("q2"),
            Msg::assistant("a2"),
            Msg::user("   "),
            Msg::user("q3"),
        ]);
        assert_eq!(h.len(), 3);
        match &h[0] {
            Msg::User { text, .. } => assert_eq!(text, "q1\n\nq2"),
            _ => panic!(),
        }
        match &h[2] {
            Msg::User { text, .. } => assert_eq!(text, "q3"),
            _ => panic!(),
        }
    }

    #[test]
    fn anthropic_merges_tool_results_with_the_next_question() {
        let msgs = vec![
            Msg::user("what's today?"),
            Msg::Assistant { text: String::new(), calls: vec![ToolCall { id: "t1".into(), name: "get_today".into(), arguments: "{}".into() }], raw: None },
            Msg::ToolResults(vec![("t1".into(), "Monday".into())]),
            Msg::user("and tomorrow?"),
        ];
        let req = Request { model: "m", system_stable: "S", system_dynamic: "D", messages: &msgs, tools: &[], max_tokens: 1000 };
        let b = anthropic_body(&req, 1000);
        let m = b["messages"].as_array().unwrap();
        assert_eq!(m.len(), 3);
        assert_eq!(m[2]["role"], "user");
        assert_eq!(m[2]["content"][0]["type"], "tool_result");
        assert_eq!(m[2]["content"][1]["text"], "and tomorrow?");
        assert_eq!(b["system"][0]["cache_control"]["type"], "ephemeral");
        assert_eq!(b["system"][1]["text"], "D");
    }

    #[test]
    fn openai_body_has_images_and_tool_results() {
        let msgs = vec![
            Msg::User { text: "draw this".into(), images: vec![Image { media_type: "image/png".into(), data: "AAA".into() }] },
            Msg::Assistant { text: String::new(), calls: vec![ToolCall { id: "c1".into(), name: "x".into(), arguments: String::new() }], raw: None },
            Msg::ToolResults(vec![("c1".into(), "ok".into())]),
        ];
        let req = Request { model: "m", system_stable: "S", system_dynamic: "", messages: &msgs, tools: &[], max_tokens: 1000 };
        let b = openai_body(&req, None);
        let m = b["messages"].as_array().unwrap();
        assert_eq!(m[0]["role"], "system");
        assert_eq!(m[1]["content"][0]["image_url"]["url"], "data:image/png;base64,AAA");
        assert_eq!(m[2]["tool_calls"][0]["function"]["arguments"], "{}");
        assert_eq!(m[3]["role"], "tool");
        assert!(b.get("max_tokens").is_none());
    }

    #[test]
    fn sse_lines_split_across_chunks() {
        let mut s = SseLines { buf: vec![] };
        let text = "data: {\"a\":\"中文\"}\n\ndata: [DONE]\n";
        let bytes = text.as_bytes();
        let (x, y) = bytes.split_at(13); // inside "中"
        assert!(s.push(x).is_empty());
        assert_eq!(s.push(y), vec!["{\"a\":\"中文\"}".to_string()]);
    }

    #[test]
    fn images_from_data_urls() {
        let i = image_from("data:image/png;base64,QUJD", "").unwrap();
        assert_eq!(i.media_type, "image/png");
        assert_eq!(i.data, "QUJD");
        assert!(image_from("data:text/plain;base64,QUJD", "").is_none());
        assert_eq!(image_from("QUJD", "cat.JPG").unwrap().media_type, "image/jpeg");
    }
}
