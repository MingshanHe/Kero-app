//! MCP over Streamable HTTP on 127.0.0.1, for clients that only accept
//! remote servers (ChatGPT developer-mode connectors, and through them
//! OpenAI dots). The user puts an HTTPS tunnel (Tailscale Funnel,
//! Cloudflare Tunnel, ngrok…) in front of it. The URL path carries a long
//! random token; requests without it get a 404.

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::mcp;
use crate::state::AppState;
use crate::tools::{self, ToolCtx};
use anyhow::{anyhow, Result};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::Read;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, State};

struct Running {
    port: u16,
    server: Arc<tiny_http::Server>,
}

static RUNNING: Mutex<Option<Running>> = Mutex::new(None);
static LAST_CALL: Mutex<Option<String>> = Mutex::new(None);
static LAST_ERROR: Mutex<Option<String>> = Mutex::new(None);
static CALLS: AtomicU64 = AtomicU64::new(0);

const MAX_BODY: u64 = 4 * 1024 * 1024;

fn new_token() -> String {
    let bytes: [u8; 24] = rand::random();
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

fn same(a: &str, b: &str) -> bool {
    a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

fn stop() {
    if let Some(r) = RUNNING.lock().unwrap().take() {
        r.server.unblock();
    }
}

fn start(app: AppHandle, port: u16) -> Result<()> {
    stop();
    let server = tiny_http::Server::http(("127.0.0.1", port))
        .map_err(|e| anyhow!("无法监听端口 {port}（可能被其他程序占用）：{e}"))?;
    let server = Arc::new(server);
    let s2 = server.clone();
    std::thread::spawn(move || {
        for req in s2.incoming_requests() {
            let app = app.clone();
            std::thread::spawn(move || handle_request(&app, req));
        }
    });
    *RUNNING.lock().unwrap() = Some(Running { port, server });
    *LAST_ERROR.lock().unwrap() = None;
    Ok(())
}

/// Called at app start.
pub fn start_from_config(app: &AppHandle) {
    let cfg = app.state::<AppState>().config_snapshot();
    if cfg.mcp_remote.enabled && !cfg.mcp_remote.token.is_empty() {
        if let Err(e) = start(app.clone(), cfg.mcp_remote.port) {
            *LAST_ERROR.lock().unwrap() = Some(format!("{e:#}"));
        }
    }
}

fn header(name: &str, value: &str) -> tiny_http::Header {
    tiny_http::Header::from_bytes(name.as_bytes(), value.as_bytes()).expect("valid header")
}

fn respond_json(req: tiny_http::Request, status: u16, body: &Value) {
    let resp = tiny_http::Response::from_string(body.to_string())
        .with_status_code(status)
        .with_header(header("Content-Type", "application/json"));
    let _ = req.respond(resp);
}

fn respond_plain(req: tiny_http::Request, status: u16, text: &str) {
    let mut resp = tiny_http::Response::from_string(text.to_string()).with_status_code(status);
    if status == 405 {
        resp = resp.with_header(header("Allow", "POST"));
    }
    let _ = req.respond(resp);
}

fn handle_request(app: &AppHandle, mut req: tiny_http::Request) {
    let st = app.state::<AppState>();
    let cfg = st.config_snapshot();
    let mc = cfg.mcp_remote.clone();
    let url = req.url().to_string();
    let path = url.split('?').next().unwrap_or("").trim_end_matches('/');
    let expected = format!("/mcp/{}", mc.token);
    if !mc.enabled || mc.token.len() < 32 || !same(path, &expected) || !crate::license::status_of(&cfg).pro {
        respond_plain(req, 404, "Not found");
        return;
    }
    match req.method() {
        tiny_http::Method::Post => {}
        tiny_http::Method::Options => {
            respond_plain(req, 204, "");
            return;
        }
        _ => {
            // No server-initiated stream: plain request/response only.
            respond_plain(req, 405, "Method not allowed");
            return;
        }
    }
    let mut body = String::new();
    if req.as_reader().take(MAX_BODY).read_to_string(&mut body).is_err() {
        respond_plain(req, 400, "Bad request");
        return;
    }
    let msg: Value = match serde_json::from_str(&body) {
        Ok(v) => v,
        Err(_) => {
            respond_json(
                req,
                400,
                &json!({"jsonrpc":"2.0","id":null,"error":{"code":-32700,"message":"Parse error"}}),
            );
            return;
        }
    };
    CALLS.fetch_add(1, Ordering::Relaxed);
    *LAST_CALL.lock().unwrap() = Some(chrono::Local::now().to_rfc3339());

    let ctx = cfg.data_dir.as_ref().map(|d| ToolCtx {
        root: PathBuf::from(d),
        lang: cfg.lang(),
        state: Some(st.inner()),
        allow_google: mc.allow_google,
    });
    let batch = msg.is_array();
    let msgs: Vec<Value> = match msg {
        Value::Array(a) => a,
        other => vec![other],
    };
    let mut out: Vec<Value> = Vec::new();
    for m in msgs {
        let id = m.get("id").cloned().unwrap_or(Value::Null);
        let method = m.get("method").and_then(|v| v.as_str()).unwrap_or("").to_string();
        if method == "tools/call" && !mc.allow_write {
            let name = m["params"]["name"].as_str().unwrap_or("");
            if tools::is_write_tool(name) && !id.is_null() {
                out.push(json!({"jsonrpc":"2.0","id":id,"result":{
                    "content":[{"type":"text","text":"Write access is turned off for remote clients. The user can enable it in Kero → Settings → MCP."}],
                    "isError": true
                }}));
                continue;
            }
        }
        match mcp::handle(ctx.as_ref(), &m) {
            Some(Ok(mut result)) => {
                if method == "tools/list" && !mc.allow_write {
                    if let Some(list) = result.get_mut("tools").and_then(|t| t.as_array_mut()) {
                        list.retain(|t| !tools::is_write_tool(t["name"].as_str().unwrap_or("")));
                    }
                }
                out.push(json!({"jsonrpc":"2.0","id":id,"result":result}));
            }
            Some(Err((code, message))) => {
                out.push(json!({"jsonrpc":"2.0","id":id,"error":{"code":code,"message":message}}));
            }
            None => {}
        }
    }
    if out.is_empty() {
        respond_plain(req, 202, "");
    } else if batch {
        respond_json(req, 200, &Value::Array(out));
    } else {
        respond_json(req, 200, &out.remove(0));
    }
}

// ---------------------------------------------------------------- commands

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct McpRemoteInput {
    pub enabled: bool,
    pub port: u16,
    pub allow_write: bool,
    pub allow_google: bool,
    pub public_url: String,
    pub regenerate_token: bool,
}

#[tauri::command]
pub fn mcp_remote_configure(app: AppHandle, state: State<'_, AppState>, input: McpRemoteInput) -> CmdResult<AppInfo> {
    if input.enabled {
        crate::license::require_pro(&state).map_err(to_err)?;
    }
    let before = state.config_snapshot().mcp_remote;
    let cfg = state
        .update_config(|c| {
            let m = &mut c.mcp_remote;
            m.enabled = input.enabled;
            m.port = if input.port < 1024 { 47821 } else { input.port };
            m.allow_write = input.allow_write;
            m.allow_google = input.allow_google;
            m.public_url = input.public_url.trim().trim_end_matches('/').to_string();
            if m.token.is_empty() || input.regenerate_token {
                m.token = new_token();
            }
        })
        .map_err(to_err)?;
    let m = &cfg.mcp_remote;
    let running_port = RUNNING.lock().unwrap().as_ref().map(|r| r.port);
    if m.enabled {
        if running_port != Some(m.port) || !before.enabled {
            if let Err(e) = start(app.clone(), m.port) {
                let _ = state.update_config(|c| c.mcp_remote.enabled = false);
                return Err(to_err(e));
            }
        }
    } else {
        stop();
    }
    Ok(AppInfo::from_config(&cfg))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct McpRemoteStatus {
    pub running: bool,
    pub port: Option<u16>,
    pub calls: u64,
    pub last_call: Option<String>,
    pub error: Option<String>,
}

#[tauri::command]
pub fn mcp_remote_status() -> McpRemoteStatus {
    McpRemoteStatus {
        running: RUNNING.lock().unwrap().is_some(),
        port: RUNNING.lock().unwrap().as_ref().map(|r| r.port),
        calls: CALLS.load(Ordering::Relaxed),
        last_call: LAST_CALL.lock().unwrap().clone(),
        error: LAST_ERROR.lock().unwrap().clone(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn token_and_compare() {
        let t = new_token();
        assert_eq!(t.len(), 48);
        assert!(same(&t, &t.clone()));
        assert!(!same(&t, &new_token()));
        assert!(!same("abc", "abcd"));
    }
}
