//! `kero --mcp`: a Model Context Protocol server over stdio, so tools like
//! Claude Desktop or Codex can read the user's Kero data (journal, papers,
//! tasks, submissions) and add tasks / journal notes. Calendar and mail are
//! not exposed here. Runs without opening the app window.

use crate::config::Config;
use crate::tools::{self, ToolCtx};
use serde_json::{json, Value};
use std::io::{BufRead, Write};
use std::path::PathBuf;

const IDENTIFIER: &str = "app.kero.desktop";
const PROTOCOL: &str = "2025-06-18";

fn config_path() -> Option<PathBuf> {
    // Same location Tauri uses for app_config_dir().
    Some(dirs::config_dir()?.join(IDENTIFIER).join("config.json"))
}

fn reply(out: &mut impl Write, id: &Value, result: Value) {
    let msg = json!({ "jsonrpc": "2.0", "id": id, "result": result });
    let _ = writeln!(out, "{msg}");
    let _ = out.flush();
}

fn reply_error(out: &mut impl Write, id: &Value, code: i64, message: &str) {
    let msg = json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } });
    let _ = writeln!(out, "{msg}");
    let _ = out.flush();
}

/// Handle one JSON-RPC message; returns the response (None for notifications).
pub fn handle(ctx: Option<&ToolCtx>, msg: &Value) -> Option<Result<Value, (i64, String)>> {
    let id = msg.get("id")?;
    if id.is_null() {
        return None;
    }
    let method = msg.get("method").and_then(|m| m.as_str()).unwrap_or("");
    let params = msg.get("params").cloned().unwrap_or(Value::Null);
    Some(match method {
        "initialize" => {
            let requested = params
                .get("protocolVersion")
                .and_then(|v| v.as_str())
                .unwrap_or(PROTOCOL);
            Ok(json!({
                "protocolVersion": requested,
                "capabilities": { "tools": { "listChanged": false } },
                "serverInfo": { "name": "kero", "title": "Kero", "version": env!("CARGO_PKG_VERSION") },
                "instructions": "Tools for the user's Kero research app: journal, weekly reports, papers, notes, task boards and paper submissions."
            }))
        }
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": ctx.map(tools::mcp_tools).unwrap_or_default() })),
        "tools/call" => {
            let Some(ctx) = ctx else {
                return Some(Ok(json!({
                    "content": [{ "type": "text", "text": "Kero has no data folder configured yet. Open the Kero app and choose a data folder first." }],
                    "isError": true
                })));
            };
            let name = params.get("name").and_then(|n| n.as_str()).unwrap_or("");
            let args = params.get("arguments").cloned().unwrap_or(json!({}));
            let (text, is_error) = match tauri::async_runtime::block_on(tools::call(ctx, name, &args)) {
                Ok(t) => (t, false),
                Err(e) => (format!("{e:#}"), true),
            };
            Ok(json!({ "content": [{ "type": "text", "text": text }], "isError": is_error }))
        }
        "resources/list" => Ok(json!({ "resources": [] })),
        "prompts/list" => Ok(json!({ "prompts": [] })),
        _ => Err((-32601, format!("Method not found: {method}"))),
    })
}

pub fn serve_stdio() {
    let cfg = config_path().map(|p| Config::load(&p)).unwrap_or_default();
    let ctx = cfg.data_dir.as_ref().map(|d| ToolCtx {
        root: PathBuf::from(d),
        lang: cfg.lang(),
        state: None,
        allow_google: false,
    });
    let stdin = std::io::stdin();
    let mut out = std::io::stdout();
    for line in stdin.lock().lines() {
        let Ok(line) = line else { break };
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let msg: Value = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(_) => {
                reply_error(&mut out, &Value::Null, -32700, "Parse error");
                continue;
            }
        };
        let batch = if let Some(a) = msg.as_array() {
            a.clone()
        } else {
            vec![msg]
        };
        for m in batch {
            let id = m.get("id").cloned().unwrap_or(Value::Null);
            match handle(ctx.as_ref(), &m) {
                Some(Ok(result)) => reply(&mut out, &id, result),
                Some(Err((code, message))) => reply_error(&mut out, &id, code, &message),
                None => {}
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn protocol_basics() {
        let init = handle(
            None,
            &json!({"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-03-26"}}),
        )
        .unwrap()
        .unwrap();
        assert_eq!(init["protocolVersion"], "2025-03-26");
        assert!(handle(None, &json!({"jsonrpc":"2.0","method":"notifications/initialized"})).is_none());
        let unknown = handle(None, &json!({"jsonrpc":"2.0","id":2,"method":"nope"})).unwrap();
        assert!(unknown.is_err());

        let root = std::env::temp_dir().join(format!("kero-mcp-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        crate::vault::init(&root, "en").unwrap();
        let ctx = ToolCtx {
            root: root.clone(),
            lang: "en".into(),
            state: None,
            allow_google: false,
        };
        let list = handle(Some(&ctx), &json!({"jsonrpc":"2.0","id":3,"method":"tools/list"}))
            .unwrap()
            .unwrap();
        let names: Vec<&str> = list["tools"]
            .as_array()
            .unwrap()
            .iter()
            .map(|t| t["name"].as_str().unwrap())
            .collect();
        assert!(names.contains(&"search_kero"));
        assert!(!names.contains(&"list_unread_mail"));
        let call = handle(
            Some(&ctx),
            &json!({"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"append_to_journal","arguments":{"date":"2026-10-11","text":"hello from mcp"}}}),
        )
        .unwrap()
        .unwrap();
        assert_eq!(call["isError"], false);
        let read = handle(
            Some(&ctx),
            &json!({"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"get_journal","arguments":{"start":"2026-10-11","end":"2026-10-11"}}}),
        )
        .unwrap()
        .unwrap();
        assert!(read["content"][0]["text"].as_str().unwrap().contains("hello from mcp"));
        let _ = std::fs::remove_dir_all(&root);
    }
}
