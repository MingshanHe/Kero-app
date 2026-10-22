//! Knowledge graph (v0.9): which notes, papers, ideas, journal days and
//! projects are connected. The search index stores, for every document, the
//! graph node it belongs to and the links it contains (kero:// links in the
//! text plus structural ones such as a page's parent or a card's papers), so
//! the whole graph comes out of one SQLite query.

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use crate::vault::{classify, DocKind};
use anyhow::{bail, Result};
use serde::Serialize;
use serde_json::{json, Map, Value};
use tauri::{Manager, State};

/// What one document contributes to the graph.
pub struct DocGraph {
    /// Node id ("paper:<id>", "page:<pid>/<pageId>", "journal:2026-10-13", …).
    pub node: String,
    /// Node details when this document defines the node (title, dates, tags…);
    /// None for documents that only add links (paper notes, highlights).
    pub info: Option<Value>,
    /// (target node id, link kind)
    pub links: Vec<(String, &'static str)>,
}

pub fn node_id(kind: &DocKind) -> Option<String> {
    Some(match kind {
        DocKind::Journal(d) => format!("journal:{d}"),
        DocKind::Weekly(k) => format!("weekly:{k}"),
        DocKind::PaperMeta(id) | DocKind::PaperNotes(id) | DocKind::PaperAnnotations(id) => format!("paper:{id}"),
        DocKind::Project(id) => format!("project:{id}"),
        DocKind::Page(k) => format!("page:{k}"),
        DocKind::Idea(k) => format!("idea:{k}"),
        DocKind::Review(k) => format!("review:{k}"),
        DocKind::Card(k) => format!("card:{k}"),
        DocKind::Submission(k) => format!("submission:{k}"),
        // The project's own papers aren't graph nodes (yet); they are searchable.
        DocKind::JournalConflict(_) | DocKind::Manuscript(_) => return None,
    })
}

const LINK_KINDS: [&str; 8] = ["paper", "page", "journal", "weekly", "card", "idea", "project", "review"];

/// Node ids of all kero:// links in a text.
pub fn kero_links(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut rest = text;
    while let Some(i) = rest.find("kero://") {
        rest = &rest[i + 7..];
        let Some(slash) = rest.find('/') else { break };
        let kind = &rest[..slash];
        if !LINK_KINDS.contains(&kind) {
            continue;
        }
        let after = &rest[slash + 1..];
        let end = after
            .find(|c: char| c.is_whitespace() || matches!(c, ')' | '#' | '?' | '"' | '\'' | '>' | ']' | '<' | ',' | '\\'))
            .unwrap_or(after.len());
        let key = after[..end].trim_end_matches('/');
        if !key.is_empty() && key.len() <= 140 {
            let id = format!("{kind}:{key}");
            if !out.contains(&id) {
                out.push(id);
            }
        }
    }
    out
}

fn s(m: &Map<String, Value>, k: &str) -> String {
    m.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}

fn strs(m: &Map<String, Value>, k: &str) -> Vec<String> {
    m.get(k)
        .and_then(|x| x.as_array())
        .map(|a| a.iter().filter_map(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from).collect())
        .unwrap_or_default()
}

fn first_heading(body: &str) -> String {
    body.lines()
        .map(|l| l.trim_start_matches('#').trim())
        .find(|l| !l.is_empty())
        .unwrap_or("")
        .chars()
        .take(80)
        .collect()
}

/// Graph information of one document. `rel` tells project.json from notes.md.
pub fn analyze(kind: &DocKind, rel: &str, raw: &str) -> Option<DocGraph> {
    let node = node_id(kind)?;
    let mut links: Vec<(String, &'static str)> = Vec::new();
    let push = |links: &mut Vec<(String, &'static str)>, id: String, k: &'static str| {
        if !links.iter().any(|(x, _)| *x == id) {
            links.push((id, k));
        }
    };
    let info: Option<Value> = match kind {
        DocKind::PaperMeta(id) => {
            let v: Value = serde_json::from_str(raw).unwrap_or(Value::Null);
            let m = v.as_object().cloned().unwrap_or_default();
            let title = Some(s(&m, "title")).filter(|t| !t.is_empty()).unwrap_or_else(|| id.clone());
            Some(json!({
                "title": title,
                "created": s(&m, "addedAt"),
                "tags": strs(&m, "tags"),
                "authors": strs(&m, "authors"),
                "collections": strs(&m, "collections"),
                "status": s(&m, "status"),
                "year": m.get("year").cloned().unwrap_or(Value::Null),
            }))
        }
        DocKind::PaperNotes(_) | DocKind::PaperAnnotations(_) => {
            for id in kero_links(raw) {
                push(&mut links, id, "link");
            }
            None
        }
        DocKind::Project(pid) => {
            if rel.ends_with("project.json") {
                let v: Value = serde_json::from_str(raw).unwrap_or(Value::Null);
                let m = v.as_object().cloned().unwrap_or_default();
                for p in strs(&m, "papers") {
                    push(&mut links, format!("paper:{p}"), "paper");
                }
                let name = Some(s(&m, "name")).filter(|t| !t.is_empty()).unwrap_or_else(|| pid.clone());
                Some(json!({
                    "title": name,
                    "created": s(&m, "createdAt"),
                    "tags": strs(&m, "keywords"),
                    "group": pid,
                    "color": s(&m, "color"),
                    "archived": m.get("archived").and_then(|x| x.as_bool()).unwrap_or(false),
                }))
            } else {
                for id in kero_links(raw) {
                    push(&mut links, id, "link");
                }
                None
            }
        }
        DocKind::Journal(date) => {
            for id in kero_links(raw) {
                push(&mut links, id, "link");
            }
            Some(json!({ "title": date, "created": date }))
        }
        DocKind::Weekly(key) => {
            for id in kero_links(raw) {
                push(&mut links, id, "link");
            }
            let created = crate::vault::parse_week(key)
                .map(|(y, w)| crate::vault::week_bounds(y, w).0.format("%Y-%m-%d").to_string())
                .unwrap_or_default();
            Some(json!({ "title": key, "created": created }))
        }
        DocKind::Page(key) | DocKind::Idea(key) | DocKind::Review(key) | DocKind::Card(key) | DocKind::Submission(key) => {
            let (meta, body) = crate::records::parse(raw);
            for id in kero_links(&body) {
                push(&mut links, id, "link");
            }
            let pid = key.split('/').next().unwrap_or("").to_string();
            let mut info = json!({
                "title": Some(s(&meta, "title")).filter(|t| !t.is_empty()).unwrap_or_else(|| {
                    let h = first_heading(&body);
                    if h.is_empty() { key.clone() } else { h }
                }),
                "created": s(&meta, "createdAt"),
                "tags": strs(&meta, "tags"),
            });
            match kind {
                DocKind::Page(_) => {
                    let parent = s(&meta, "parent");
                    if parent.is_empty() {
                        push(&mut links, format!("project:{pid}"), "project");
                    } else {
                        push(&mut links, format!("page:{pid}/{parent}"), "parent");
                    }
                    info["group"] = json!(pid);
                    info["status"] = json!(s(&meta, "status"));
                    info["sub"] = json!(s(&meta, "type"));
                    info["icon"] = json!(s(&meta, "icon"));
                }
                DocKind::Card(_) => {
                    push(&mut links, format!("project:{pid}"), "project");
                    for p in strs(&meta, "papers") {
                        push(&mut links, format!("paper:{p}"), "paper");
                    }
                    info["group"] = json!(pid);
                    info["status"] = json!(s(&meta, "column"));
                }
                DocKind::Idea(_) => {
                    for p in strs(&meta, "papers") {
                        push(&mut links, format!("paper:{p}"), "paper");
                    }
                    let promoted = s(&meta, "promotedTo");
                    if !promoted.is_empty() {
                        push(&mut links, format!("page:{promoted}"), "promoted");
                    }
                    info["status"] = json!(s(&meta, "status"));
                }
                DocKind::Review(k) => {
                    let created = if k.len() == 7 { format!("{k}-01") } else { format!("{k}-01-01") };
                    info["created"] = json!(created);
                }
                DocKind::Submission(_) => {
                    info["status"] = json!(s(&meta, "status"));
                    if info["created"].as_str().unwrap_or("").is_empty() {
                        info["created"] = json!(s(&meta, "updatedAt"));
                    }
                }
                _ => {}
            }
            Some(info)
        }
        DocKind::JournalConflict(_) | DocKind::Manuscript(_) => None,
    };
    links.retain(|(id, _)| *id != node);
    Some(DocGraph { node, info, links })
}

// ---------------------------------------------------------------- commands

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphNode {
    pub id: String,
    pub kind: String,
    pub info: Value,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphEdge {
    pub s: String,
    pub t: String,
    pub kind: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GraphData {
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Mention {
    /// Data-folder relative path of the note that mentions it.
    pub path: String,
    /// Node id of that note.
    pub node: String,
    pub kind: String,
    pub title: String,
    /// The text that was found.
    pub phrase: String,
    pub snippet: String,
}

#[tauri::command]
pub async fn graph_data(app: tauri::AppHandle) -> CmdResult<GraphData> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let guard = state.index.lock().unwrap_or_else(|e| e.into_inner());
        match guard.as_ref() {
            Some(index) => index.graph().map_err(to_err),
            None => Ok(GraphData { nodes: vec![], edges: vec![] }),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Texts worth looking for when finding unlinked mentions of a node.
fn phrases_for(kind: &str, title: &str) -> Vec<String> {
    let title = title.trim();
    let chars = title.chars().count();
    let mut out = Vec::new();
    match kind {
        "paper" => {
            if chars >= 12 {
                out.push(title.to_string());
            }
            // "BERT: Pre-training of …" → "BERT"
            if let Some((short, _)) = title.split_once([':', '：']) {
                let short = short.trim();
                let n = short.chars().count();
                if (3..=40).contains(&n) && short != title {
                    out.push(short.to_string());
                }
            }
        }
        _ => {
            // CJK titles carry more per character.
            let cjk = title.chars().any(|c| c as u32 >= 0x2E80);
            if (cjk && chars >= 4) || chars >= 6 {
                out.push(title.to_string());
            }
        }
    }
    out
}

/// Notes that mention a node's title in plain text without linking to it.
#[tauri::command]
pub async fn graph_mentions(app: tauri::AppHandle, id: String) -> CmdResult<Vec<Mention>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let guard = state.index.lock().unwrap_or_else(|e| e.into_inner());
        let Some(index) = guard.as_ref() else { return Ok(vec![]) };
        (|| -> Result<Vec<Mention>> {
            let Some((kind, title)) = index.node_title(&id)? else { return Ok(vec![]) };
            let phrases = phrases_for(&kind, &title);
            if phrases.is_empty() {
                return Ok(vec![]);
            }
            index.mentions(&id, &phrases, 30)
        })()
        .map_err(to_err)
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Turn the first plain-text occurrence of `phrase` in a note into a link.
#[tauri::command(async)]
pub fn graph_link_mention(state: State<'_, AppState>, path: String, phrase: String, href: String) -> CmdResult<bool> {
    (|| -> Result<bool> {
        let root = state.require_root()?;
        let kind = classify(&path).ok_or_else(|| anyhow::anyhow!("不支持的文件：{path}"))?;
        let markdown = matches!(
            kind,
            DocKind::Journal(_) | DocKind::Weekly(_) | DocKind::Page(_) | DocKind::Idea(_) | DocKind::Card(_) | DocKind::Review(_) | DocKind::PaperNotes(_)
        );
        if !markdown || path.split('/').any(|p| p == ".." || p.is_empty()) {
            bail!("不支持的文件：{path}");
        }
        if !href.starts_with("kero://") || phrase.trim().is_empty() {
            bail!("链接无效");
        }
        let file = crate::fsutil::safe_join(&root, &path)?;
        let text = std::fs::read_to_string(&file)?;
        let Some(next) = link_first(&text, &phrase, &href) else { return Ok(false) };
        crate::fsutil::write_atomic(&file, next.as_bytes())?;
        Ok(true)
    })()
    .map_err(to_err)
}

/// Replace the first occurrence of `phrase` (ASCII case-insensitive) that is
/// not already part of a Markdown link with "[original](href)".
pub fn link_first(text: &str, phrase: &str, href: &str) -> Option<String> {
    let hay = text.to_ascii_lowercase();
    let needle = phrase.to_ascii_lowercase();
    if needle.is_empty() {
        return None;
    }
    let mut from = 0;
    while let Some(i) = hay[from..].find(&needle) {
        let start = from + i;
        let end = start + needle.len();
        from = end;
        if !text.is_char_boundary(start) || !text.is_char_boundary(end) {
            continue;
        }
        // Inside link text "[…](…)" or a URL: skip.
        let before = &text[..start];
        let open = before.rfind('[');
        let close = before.rfind(']');
        let in_brackets = matches!((open, close), (Some(o), c) if c.map_or(true, |c| c < o));
        let paren = before.rfind("](");
        let in_url = paren.is_some_and(|p| !text[p..start].contains(')'));
        let line_start = before.rfind('\n').map(|x| x + 1).unwrap_or(0);
        let in_front_matter = text.starts_with("---\n") && text[4..].find("\n---").is_some_and(|e| start < e + 4);
        if in_brackets || in_url || in_front_matter || text[line_start..start].trim_start().starts_with("```") {
            continue;
        }
        let original = &text[start..end];
        return Some(format!("{}[{}]({}){}", &text[..start], original, href, &text[end..]));
    }
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_links() {
        let t = "see [A](kero://paper/abc123#page=3&h=x) and [[B]](kero://page/p1/pg-2) kero://bogus/x kero://journal/2026-10-13)";
        assert_eq!(kero_links(t), vec!["paper:abc123", "page:p1/pg-2", "journal:2026-10-13"]);
    }

    #[test]
    fn links_first_plain_mention() {
        let t = "We used [BERT](kero://paper/a) before. Later BERT again.";
        let out = link_first(t, "bert", "kero://paper/b").unwrap();
        assert_eq!(out, "We used [BERT](kero://paper/a) before. Later [BERT](kero://paper/b) again.");
        assert!(link_first("nothing here", "bert", "kero://paper/b").is_none());
    }
}
