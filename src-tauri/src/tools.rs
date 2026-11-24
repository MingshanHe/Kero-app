//! Tools that let an AI model read (and carefully write) the user's Kero
//! data. Used by the in-app AI assistant.

use crate::fsutil::write_atomic;
use crate::library;
use crate::records::{self, PROJECTS_DIR, SUBMISSIONS_DIR};
use crate::state::AppState;
use crate::vault::{self, DocKind};
use anyhow::{anyhow, bail, Result};
use chrono::{Duration, Local, NaiveDate};
use serde::Serialize;
use serde_json::{json, Map, Value};
use std::path::{Path, PathBuf};

const MAX_RESULT: usize = 24_000;

pub struct ToolCtx<'a> {
    pub root: PathBuf,
    pub lang: String,
    /// Present inside the app: enables calendar and mail tools.
    pub state: Option<&'a AppState>,
    pub allow_google: bool,
}

struct Spec {
    name: &'static str,
    description: &'static str,
    params: Value,
    google: bool,
}

fn specs() -> Vec<Spec> {
    vec![
        Spec {
            name: "search_kero",
            description: "Full-text search across the user's journal entries, weekly reports, papers (metadata, notes, highlights), task cards and submissions. Returns matching items with snippets.",
            params: json!({"type":"object","properties":{"query":{"type":"string","description":"Words to search for"},"limit":{"type":"integer","description":"Max results (default 15)"}},"required":["query"]}),
            google: false,
        },
        Spec {
            name: "get_journal",
            description: "Read the user's daily journal entries between two dates (inclusive, YYYY-MM-DD, at most 31 days).",
            params: json!({"type":"object","properties":{"start":{"type":"string"},"end":{"type":"string"}},"required":["start","end"]}),
            google: false,
        },
        Spec {
            name: "get_weekly_report",
            description: "Read the weekly report for an ISO week such as 2026-W41.",
            params: json!({"type":"object","properties":{"week":{"type":"string"}},"required":["week"]}),
            google: false,
        },
        Spec {
            name: "list_papers",
            description: "List papers in the user's library, optionally filtered by text, reading status (unread/reading/read) or tag.",
            params: json!({"type":"object","properties":{"query":{"type":"string"},"status":{"type":"string","enum":["unread","reading","read"]},"tag":{"type":"string"},"limit":{"type":"integer"}}}),
            google: false,
        },
        Spec {
            name: "get_paper",
            description: "Get one paper's full metadata, abstract, the user's reading notes and highlights/comments.",
            params: json!({"type":"object","properties":{"id":{"type":"string","description":"Paper id from list_papers or search_kero"}},"required":["id"]}),
            google: false,
        },
        Spec {
            name: "list_tasks",
            description: "List task cards on the user's project boards. By default only unfinished tasks. Can filter by project name and due date.",
            params: json!({"type":"object","properties":{"project":{"type":"string"},"due_before":{"type":"string","description":"YYYY-MM-DD"},"include_done":{"type":"boolean"}}}),
            google: false,
        },
        Spec {
            name: "list_submissions",
            description: "List the user's paper submissions with status, venue, deadline and open reviewer comments.",
            params: json!({"type":"object","properties":{"active_only":{"type":"boolean","description":"Default true"}}}),
            google: false,
        },
        Spec {
            name: "create_task",
            description: "Create a task card on a project board (first column). Only do this when the user asks for it.",
            params: json!({"type":"object","properties":{"project":{"type":"string","description":"Project name or id"},"title":{"type":"string"},"due":{"type":"string","description":"YYYY-MM-DD, optional"},"notes":{"type":"string"}},"required":["project","title"]}),
            google: false,
        },
        Spec {
            name: "append_to_journal",
            description: "Append Markdown text to the journal entry of a date (default today). Only do this when the user asks for it.",
            params: json!({"type":"object","properties":{"date":{"type":"string"},"text":{"type":"string"}},"required":["text"]}),
            google: false,
        },
        Spec {
            name: "list_events",
            description: "List Google Calendar events of all the user's accounts between two dates (YYYY-MM-DD, end exclusive).",
            params: json!({"type":"object","properties":{"start":{"type":"string"},"end":{"type":"string"}},"required":["start","end"]}),
            google: true,
        },
        Spec {
            name: "radar_today",
            description: "New papers found by Kero's paper radar for one day (default today): each research direction's daily report and the best papers with scores (0-10), one-line summaries, why they are relevant and tags (code, real = real-world experiments, sim, dataset, benchmark, survey, theory).",
            params: json!({"type":"object","properties":{"date":{"type":"string","description":"YYYY-MM-DD"},"direction":{"type":"string","description":"A direction's name; all directions if empty"},"limit":{"type":"integer"}}}),
            google: false,
        },
        Spec {
            name: "radar_search",
            description: "Search the papers the paper radar found in the last 60 days (titles, authors, abstracts, AI summaries), optionally by direction, minimum score or tag.",
            params: json!({"type":"object","properties":{"query":{"type":"string"},"direction":{"type":"string"},"min_score":{"type":"number"},"tag":{"type":"string"},"limit":{"type":"integer"}}}),
            google: false,
        },
        Spec {
            name: "radar_update",
            description: "Ask the paper radar to check all its sources for new papers now. It runs in the background in Kero; results appear in a few minutes (read them with radar_today). Only when the user asks.",
            params: json!({"type":"object","properties":{}}),
            google: false,
        },
        Spec {
            name: "list_unread_mail",
            description: "List unread inbox email threads (sender, subject, snippet) across the user's Gmail accounts.",
            params: json!({"type":"object","properties":{"limit":{"type":"integer"}}}),
            google: true,
        },
    ]
}

fn enabled(ctx: &ToolCtx, s: &Spec) -> bool {
    !s.google || (ctx.state.is_some() && ctx.allow_google)
}

/// Tool list in OpenAI "tools" format.
pub fn openai_tools(ctx: &ToolCtx) -> Vec<Value> {
    specs()
        .into_iter()
        .filter(|s| enabled(ctx, s))
        .map(
            |s| json!({"type":"function","function":{"name":s.name,"description":s.description,"parameters":s.params}}),
        )
        .collect()
}

fn arg_str<'a>(args: &'a Value, k: &str) -> Option<&'a str> {
    args.get(k)
        .and_then(|v| v.as_str())
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
}

fn truncate(mut s: String) -> String {
    if s.len() > MAX_RESULT {
        let mut cut = MAX_RESULT;
        while !s.is_char_boundary(cut) {
            cut -= 1;
        }
        s.truncate(cut);
        s.push_str("\n…(truncated)");
    }
    s
}

pub async fn call(ctx: &ToolCtx<'_>, name: &str, args: &Value) -> Result<String> {
    let spec = specs()
        .into_iter()
        .find(|s| s.name == name)
        .ok_or_else(|| anyhow!("unknown tool: {name}"))?;
    if !enabled(ctx, &spec) {
        bail!("tool {name} is not available here");
    }
    let out = match name {
        "search_kero" => search(
            &ctx.root,
            arg_str(args, "query").unwrap_or(""),
            args.get("limit").and_then(|v| v.as_u64()).unwrap_or(15) as usize,
        ),
        "get_journal" => get_journal(&ctx.root, arg_str(args, "start"), arg_str(args, "end")),
        "get_weekly_report" => {
            let week = arg_str(args, "week").ok_or_else(|| anyhow!("week is required"))?;
            let (y, w) = vault::parse_week(week)?;
            Ok(std::fs::read_to_string(vault::weekly_path(&ctx.root, y, w))
                .unwrap_or_else(|_| format!("No weekly report for {week}.")))
        }
        "list_papers" => list_papers(&ctx.root, args),
        "get_paper" => get_paper(&ctx.root, arg_str(args, "id").unwrap_or("")),
        "list_tasks" => Ok(format_tasks(
            &tasks(&ctx.root)?,
            arg_str(args, "project"),
            arg_str(args, "due_before"),
            args.get("include_done").and_then(|v| v.as_bool()).unwrap_or(false),
        )),
        "list_submissions" => Ok(format_submissions(
            &submissions(&ctx.root),
            args.get("active_only").and_then(|v| v.as_bool()).unwrap_or(true),
        )),
        "create_task" => create_task(&ctx.root, args),
        "append_to_journal" => append_journal(
            &ctx.root,
            &ctx.lang,
            arg_str(args, "date"),
            arg_str(args, "text").unwrap_or(""),
        ),
        "list_events" => {
            let state = ctx.state.ok_or_else(|| anyhow!("calendar not available"))?;
            let start = parse_day(arg_str(args, "start"))?;
            let end = arg_str(args, "end")
                .map(|s| vault::parse_date(s))
                .transpose()?
                .unwrap_or(start + Duration::days(1));
            let min = local_rfc3339(start);
            let max = local_rfc3339(end);
            let events = crate::google::events_between(state, &min, &max)
                .await
                .map_err(|e| anyhow!(e))?;
            if events.is_empty() {
                Ok("No events.".into())
            } else {
                Ok(events
                    .iter()
                    .map(|e| {
                        format!(
                            "- {} → {}{} | {}{}",
                            e.start,
                            e.end,
                            if e.all_day { " (all day)" } else { "" },
                            e.title,
                            e.location.as_ref().map(|l| format!(" @ {l}")).unwrap_or_default()
                        )
                    })
                    .collect::<Vec<_>>()
                    .join("\n"))
            }
        }
        "list_unread_mail" => {
            let state = ctx.state.ok_or_else(|| anyhow!("mail not available"))?;
            let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(15).min(40) as usize;
            let threads = crate::google::gmail::unread_threads(state, limit).await;
            if threads.is_empty() {
                Ok("No unread mail (or Gmail is not connected).".into())
            } else {
                Ok(threads
                    .iter()
                    .map(|t| {
                        format!(
                            "- [{}] {} <{}>: {} — {}",
                            t.account, t.from, t.from_email, t.subject, t.snippet
                        )
                    })
                    .collect::<Vec<_>>()
                    .join("\n"))
            }
        }
        "radar_today" => crate::radar::tool_today(&ctx.root, arg_str(args, "date"), arg_str(args, "direction"), args.get("limit").and_then(|v| v.as_u64()).unwrap_or(15) as usize),
        "radar_search" => crate::radar::tool_search(
            &ctx.root,
            arg_str(args, "query").unwrap_or(""),
            arg_str(args, "direction"),
            args.get("min_score").and_then(|v| v.as_f64()).unwrap_or(0.0),
            arg_str(args, "tag"),
            args.get("limit").and_then(|v| v.as_u64()).unwrap_or(20) as usize,
        ),
        "radar_update" => crate::radar::tool_request(&ctx.root),
        _ => Err(anyhow!("unknown tool: {name}")),
    }?;
    Ok(truncate(out))
}

fn parse_day(s: Option<&str>) -> Result<NaiveDate> {
    match s {
        Some(s) => vault::parse_date(s),
        None => Ok(Local::now().date_naive()),
    }
}

fn local_rfc3339(d: NaiveDate) -> String {
    d.and_hms_opt(0, 0, 0)
        .and_then(|dt| dt.and_local_timezone(Local).single())
        .map(|dt| dt.to_rfc3339())
        .unwrap_or_else(|| format!("{d}T00:00:00Z"))
}

// ---------------------------------------------------------------- search

fn search(root: &Path, query: &str, limit: usize) -> Result<String> {
    let q = query.trim().to_lowercase();
    if q.is_empty() {
        bail!("query is empty");
    }
    let terms: Vec<&str> = q.split_whitespace().collect();
    let mut hits: Vec<(String, String, String, std::time::SystemTime)> = Vec::new();
    for dir in [
        vault::JOURNAL_DIR,
        vault::WEEKLY_DIR,
        vault::LIBRARY_DIR,
        PROJECTS_DIR,
        SUBMISSIONS_DIR,
    ] {
        let base = root.join(dir);
        for entry in walkdir::WalkDir::new(&base)
            .max_depth(5)
            .into_iter()
            .filter_map(|e| e.ok())
        {
            if !entry.file_type().is_file() {
                continue;
            }
            let Some(rel) = crate::fsutil::rel_string(root, entry.path()) else {
                continue;
            };
            let Some(kind) = vault::classify(&rel) else { continue };
            if matches!(kind, DocKind::JournalConflict(_)) {
                continue;
            }
            let Ok(raw) = std::fs::read_to_string(entry.path()) else {
                continue;
            };
            let (title, body) = crate::index::extract_text(&kind, &raw);
            let lower = body.to_lowercase();
            if !terms.iter().all(|t| lower.contains(t)) {
                continue;
            }
            let pos = lower.find(terms[0]).unwrap_or(0);
            let snippet = snippet_at(&body, pos);
            let mtime = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .unwrap_or(std::time::UNIX_EPOCH);
            hits.push((format!("{} {}", kind.kind_str(), kind.key()), title, snippet, mtime));
        }
    }
    hits.sort_by(|a, b| b.3.cmp(&a.3));
    if hits.is_empty() {
        return Ok(format!("No results for “{query}”."));
    }
    Ok(hits
        .into_iter()
        .take(limit.clamp(1, 50))
        .map(|(id, title, snip, _)| format!("- [{id}] {title}\n  …{snip}…"))
        .collect::<Vec<_>>()
        .join("\n"))
}

fn snippet_at(body: &str, byte_pos: usize) -> String {
    let mut start = byte_pos.saturating_sub(120);
    while !body.is_char_boundary(start) {
        start -= 1;
    }
    let mut end = (byte_pos + 200).min(body.len());
    while !body.is_char_boundary(end) {
        end += 1;
    }
    body[start..end].replace('\n', " ")
}

// ---------------------------------------------------------------- journal

fn get_journal(root: &Path, start: Option<&str>, end: Option<&str>) -> Result<String> {
    let s = parse_day(start)?;
    let e = match end {
        Some(x) => vault::parse_date(x)?,
        None => s,
    };
    if e < s || (e - s).num_days() > 31 {
        bail!("date range must be 0–31 days");
    }
    let mut out = Vec::new();
    let mut d = s;
    while d <= e {
        if let Ok(text) = std::fs::read_to_string(vault::journal_path(root, d)) {
            out.push(format!("=== {d} ===\n{}", text.trim()));
        }
        d += Duration::days(1);
    }
    Ok(if out.is_empty() {
        "No journal entries in this range.".into()
    } else {
        out.join("\n\n")
    })
}

pub(crate) fn append_journal(root: &Path, lang: &str, date: Option<&str>, text: &str) -> Result<String> {
    if text.trim().is_empty() {
        bail!("text is empty");
    }
    let d = parse_day(date)?;
    let path = vault::journal_path(root, d);
    let current = match std::fs::read_to_string(&path) {
        Ok(s) => s,
        Err(_) => vault::render(
            &vault::read_template(root, "daily", lang),
            &[
                ("date", d.format("%Y-%m-%d").to_string()),
                ("weekday", vault::weekday_name(d, lang).to_string()),
            ],
        ),
    };
    write_atomic(&path, format!("{}\n\n{}\n", current.trim_end(), text.trim()).as_bytes())?;
    Ok(format!("Appended to the journal of {d}."))
}

// ---------------------------------------------------------------- papers

fn list_papers(root: &Path, args: &Value) -> Result<String> {
    let all = library::list_all(&root.join(vault::LIBRARY_DIR));
    let q = arg_str(args, "query").map(|s| s.to_lowercase());
    let status = arg_str(args, "status");
    let tag = arg_str(args, "tag").map(|s| s.to_lowercase());
    let limit = args.get("limit").and_then(|v| v.as_u64()).unwrap_or(40) as usize;
    let list: Vec<String> = all
        .iter()
        .filter(|p| {
            status
                .map(|s| {
                    (if p.status.is_empty() {
                        "unread"
                    } else {
                        p.status.as_str()
                    }) == s
                })
                .unwrap_or(true)
        })
        .filter(|p| {
            tag.as_ref()
                .map(|t| p.tags.iter().any(|x| x.to_lowercase() == *t))
                .unwrap_or(true)
        })
        .filter(|p| {
            q.as_ref()
                .map(|q| {
                    format!("{} {} {} {}", p.title, p.authors.join(" "), p.venue, p.tags.join(" "))
                        .to_lowercase()
                        .contains(q)
                })
                .unwrap_or(true)
        })
        .take(limit.clamp(1, 200))
        .map(|p| {
            format!(
                "- [{}] {} — {} ({}{}) status={} tags={}",
                p.id,
                p.title,
                p.authors.iter().take(3).cloned().collect::<Vec<_>>().join(", "),
                p.venue,
                p.year.map(|y| format!(" {y}")).unwrap_or_default(),
                if p.status.is_empty() {
                    "unread"
                } else {
                    p.status.as_str()
                },
                p.tags.join(",")
            )
        })
        .collect();
    Ok(if list.is_empty() {
        "No matching papers.".into()
    } else {
        list.join("\n")
    })
}

fn get_paper(root: &Path, id: &str) -> Result<String> {
    if !vault::is_paper_id(id) {
        bail!("invalid paper id");
    }
    let dir = root.join(vault::LIBRARY_DIR).join(id);
    let p = library::read_meta(&dir).ok_or_else(|| anyhow!("paper not found: {id}"))?;
    let mut out = format!(
        "Title: {}\nAuthors: {}\nYear: {}\nVenue: {}\nDOI: {}\narXiv: {}\nStatus: {}\nTags: {}\n\nAbstract:\n{}\n",
        p.title,
        p.authors.join(", "),
        p.year.map(|y| y.to_string()).unwrap_or_default(),
        p.venue,
        p.doi,
        p.arxiv,
        p.status,
        p.tags.join(", "),
        p.abstract_text
    );
    if let Ok(notes) = std::fs::read_to_string(dir.join("notes.md")) {
        out.push_str(&format!("\nReading notes:\n{}\n", notes.trim()));
    }
    if let Ok(raw) = std::fs::read_to_string(dir.join("annotations.json")) {
        let v: Value = serde_json::from_str(&raw).unwrap_or(Value::Null);
        if let Some(hs) = v.get("highlights").and_then(|h| h.as_array()) {
            if !hs.is_empty() {
                out.push_str("\nHighlights:\n");
                for h in hs {
                    let text = h.get("text").and_then(|x| x.as_str()).unwrap_or("");
                    let note = h.get("note").and_then(|x| x.as_str()).unwrap_or("");
                    let page = h.get("page").and_then(|x| x.as_i64()).unwrap_or(0);
                    out.push_str(&format!(
                        "- p.{page}: “{text}”{}\n",
                        if note.is_empty() {
                            String::new()
                        } else {
                            format!(" — note: {note}")
                        }
                    ));
                }
            }
        }
    }
    Ok(out)
}

// ---------------------------------------------------------------- tasks

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskInfo {
    pub project_id: String,
    pub project: String,
    pub id: String,
    pub title: String,
    pub column: String,
    pub done: bool,
    /// In a middle column (started but not finished).
    pub in_progress: bool,
    pub due: String,
    pub labels: Vec<String>,
    pub updated_at: String,
}

fn str_of(m: &Map<String, Value>, k: &str) -> String {
    m.get(k).and_then(|v| v.as_str()).unwrap_or("").to_string()
}

pub fn tasks(root: &Path) -> Result<Vec<TaskInfo>> {
    let mut out = Vec::new();
    let dir = root.join(PROJECTS_DIR);
    let Ok(rd) = std::fs::read_dir(&dir) else {
        return Ok(out);
    };
    for e in rd.flatten() {
        let pid = e.file_name().to_string_lossy().to_string();
        if !vault::is_paper_id(&pid) {
            continue;
        }
        let Ok(text) = std::fs::read_to_string(e.path().join("project.json")) else {
            continue;
        };
        let project: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
        if project.get("archived").and_then(|v| v.as_bool()).unwrap_or(false) {
            continue;
        }
        let name = project.get("name").and_then(|v| v.as_str()).unwrap_or(&pid).to_string();
        let columns: Vec<(String, String)> = project
            .get("columns")
            .and_then(|c| c.as_array())
            .map(|a| {
                a.iter()
                    .filter_map(|c| Some((c.get("id")?.as_str()?.to_string(), c.get("name")?.as_str()?.to_string())))
                    .collect()
            })
            .unwrap_or_default();
        let done_col = columns.last().map(|c| c.0.clone()).unwrap_or_else(|| "done".into());
        for r in records::list_records(&e.path().join("cards")) {
            let col_id = str_of(&r.meta, "column");
            let col_name = columns
                .iter()
                .find(|c| c.0 == col_id)
                .map(|c| c.1.clone())
                .unwrap_or(col_id.clone());
            let col_pos = columns.iter().position(|c| c.0 == col_id).unwrap_or(0);
            let done = col_id == done_col && columns.len() > 1;
            out.push(TaskInfo {
                project_id: pid.clone(),
                project: name.clone(),
                id: r.id.clone(),
                title: str_of(&r.meta, "title"),
                done,
                in_progress: !done && col_pos > 0,
                column: col_name,
                due: str_of(&r.meta, "due"),
                labels: r
                    .meta
                    .get("labels")
                    .and_then(|v| v.as_array())
                    .map(|a| a.iter().filter_map(|x| x.as_str().map(|s| s.to_string())).collect())
                    .unwrap_or_default(),
                updated_at: str_of(&r.meta, "updatedAt"),
            });
        }
    }
    Ok(out)
}

/// Move a card to the last column of its board (done) or back to the first.
pub(crate) fn set_task_done(root: &Path, project_id: &str, card_id: &str, done: bool) -> Result<()> {
    if !vault::is_paper_id(project_id) || !vault::is_paper_id(card_id) {
        bail!("invalid id");
    }
    let pdir = root.join(PROJECTS_DIR).join(project_id);
    let project: Value = serde_json::from_str(&std::fs::read_to_string(pdir.join("project.json"))?)?;
    let cols: Vec<String> = project
        .get("columns")
        .and_then(|c| c.as_array())
        .map(|a| a.iter().filter_map(|c| c.get("id").and_then(|v| v.as_str()).map(String::from)).collect())
        .unwrap_or_default();
    if cols.len() < 2 {
        bail!("这个看板只有一列，无法标记完成");
    }
    let target = if done { cols[cols.len() - 1].clone() } else { cols[0].clone() };
    let path = pdir.join("cards").join(format!("{card_id}.md"));
    let text = std::fs::read_to_string(&path)?;
    let (mut meta, body) = records::parse(&text);
    let top = records::list_records(&pdir.join("cards"))
        .iter()
        .filter(|r| r.id != card_id && str_of(&r.meta, "column") == target)
        .filter_map(|r| r.meta.get("order").and_then(|v| v.as_f64()))
        .fold(f64::INFINITY, f64::min);
    let order = if top.is_finite() { top - 1000.0 } else { 1000.0 };
    meta.insert("column".into(), json!(target));
    meta.insert("order".into(), json!(order));
    meta.insert("updatedAt".into(), json!(chrono::Utc::now().to_rfc3339()));
    write_atomic(&path, records::serialize(&meta, &body).as_bytes())?;
    Ok(())
}

fn format_tasks(all: &[TaskInfo], project: Option<&str>, due_before: Option<&str>, include_done: bool) -> String {
    let p = project.map(|s| s.to_lowercase());
    let list: Vec<String> = all
        .iter()
        .filter(|t| include_done || !t.done)
        .filter(|t| {
            p.as_ref()
                .map(|p| t.project.to_lowercase().contains(p) || t.project_id == *p)
                .unwrap_or(true)
        })
        .filter(|t| {
            due_before
                .map(|d| !t.due.is_empty() && t.due.as_str() <= d)
                .unwrap_or(true)
        })
        .map(|t| {
            format!(
                "- [{}] {} | column: {}{}{}",
                t.project,
                t.title,
                t.column,
                if t.due.is_empty() {
                    String::new()
                } else {
                    format!(" | due {}", t.due)
                },
                if t.labels.is_empty() {
                    String::new()
                } else {
                    format!(" | {}", t.labels.join(","))
                }
            )
        })
        .collect();
    if list.is_empty() {
        "No matching tasks.".into()
    } else {
        list.join("\n")
    }
}

fn create_task(root: &Path, args: &Value) -> Result<String> {
    let project = arg_str(args, "project").ok_or_else(|| anyhow!("project is required"))?;
    let title = arg_str(args, "title").ok_or_else(|| anyhow!("title is required"))?;
    let dir = root.join(PROJECTS_DIR);
    let mut found: Option<(String, Value)> = None;
    let mut names = Vec::new();
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            let pid = e.file_name().to_string_lossy().to_string();
            let Ok(text) = std::fs::read_to_string(e.path().join("project.json")) else {
                continue;
            };
            let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
            let name = v.get("name").and_then(|x| x.as_str()).unwrap_or("").to_string();
            if pid == project || name.to_lowercase() == project.to_lowercase() {
                found = Some((pid.clone(), v.clone()));
            }
            names.push(name);
        }
    }
    let (pid, proj) =
        found.ok_or_else(|| anyhow!("project “{project}” not found. Existing projects: {}", names.join(", ")))?;
    let column = proj
        .pointer("/columns/0/id")
        .and_then(|v| v.as_str())
        .unwrap_or("todo")
        .to_string();
    let cards_dir = dir.join(&pid).join("cards");
    let max_order = records::list_records(&cards_dir)
        .iter()
        .filter(|r| str_of(&r.meta, "column") == column)
        .filter_map(|r| r.meta.get("order").and_then(|v| v.as_f64()))
        .fold(0.0, f64::max);
    let now = Local::now().to_rfc3339();
    let id = format!("c-{}", Local::now().format("%y%m%d%H%M%S%3f"));
    let mut meta = Map::new();
    meta.insert("title".into(), json!(title));
    meta.insert("column".into(), json!(column));
    meta.insert("order".into(), json!(max_order + 1000.0));
    meta.insert("due".into(), json!(arg_str(args, "due").unwrap_or("")));
    meta.insert("labels".into(), json!([]));
    meta.insert("papers".into(), json!([]));
    meta.insert("createdAt".into(), json!(now));
    meta.insert("updatedAt".into(), json!(now));
    let body = arg_str(args, "notes").unwrap_or("");
    write_atomic(
        &cards_dir.join(format!("{id}.md")),
        records::serialize(&meta, body).as_bytes(),
    )?;
    Ok(format!(
        "Created task “{title}” in project {}.",
        proj.get("name").and_then(|v| v.as_str()).unwrap_or(&pid)
    ))
}

// ---------------------------------------------------------------- submissions

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SubmissionInfo {
    pub id: String,
    pub title: String,
    pub venue: String,
    pub status: String,
    pub deadline: String,
    pub open_reviews: usize,
    pub total_reviews: usize,
}

pub fn submissions(root: &Path) -> Vec<SubmissionInfo> {
    records::list_records(&root.join(SUBMISSIONS_DIR))
        .into_iter()
        .map(|r| {
            let reviews = r
                .meta
                .get("reviews")
                .and_then(|v| v.as_array())
                .cloned()
                .unwrap_or_default();
            SubmissionInfo {
                id: r.id.clone(),
                title: str_of(&r.meta, "title"),
                venue: str_of(&r.meta, "venue"),
                status: str_of(&r.meta, "status"),
                deadline: str_of(&r.meta, "deadline"),
                open_reviews: reviews
                    .iter()
                    .filter(|x| !x.get("done").and_then(|d| d.as_bool()).unwrap_or(false))
                    .count(),
                total_reviews: reviews.len(),
            }
        })
        .collect()
}

pub fn is_active_status(s: &str) -> bool {
    !matches!(s, "accepted" | "rejected" | "withdrawn")
}

fn format_submissions(all: &[SubmissionInfo], active_only: bool) -> String {
    let list: Vec<String> = all
        .iter()
        .filter(|s| !active_only || is_active_status(&s.status))
        .map(|s| {
            format!(
                "- {} | {} | status: {}{}{}",
                s.title,
                s.venue,
                s.status,
                if s.deadline.is_empty() {
                    String::new()
                } else {
                    format!(" | deadline {}", s.deadline)
                },
                if s.total_reviews > 0 {
                    format!(" | reviewer comments open: {}/{}", s.open_reviews, s.total_reviews)
                } else {
                    String::new()
                }
            )
        })
        .collect();
    if list.is_empty() {
        "No submissions.".into()
    } else {
        list.join("\n")
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp_vault(name: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("kero-tools-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        vault::init(&root, "zh").unwrap();
        root
    }

    #[test]
    fn tasks_and_search() {
        let root = tmp_vault("a");
        std::fs::create_dir_all(root.join("projects/pr-1/cards")).unwrap();
        std::fs::write(
            root.join("projects/pr-1/project.json"),
            r#"{"id":"pr-1","name":"Grasp","columns":[{"id":"todo","name":"To do"},{"id":"done","name":"Done"}]}"#,
        )
        .unwrap();
        let ctx = ToolCtx {
            root: root.clone(),
            lang: "zh".into(),
            state: None,
            allow_google: false,
        };
        let r = futures::executor::block_on(call(
            &ctx,
            "create_task",
            &json!({"project":"grasp","title":"Write intro","due":"2026-10-20"}),
        ))
        .unwrap();
        assert!(r.contains("Write intro"));
        let t = tasks(&root).unwrap();
        assert_eq!(t.len(), 1);
        assert_eq!(t[0].column, "To do");
        assert!(!t[0].done);
        set_task_done(&root, &t[0].project_id, &t[0].id, true).unwrap();
        assert!(tasks(&root).unwrap()[0].done);
        set_task_done(&root, &t[0].project_id, &t[0].id, false).unwrap();
        assert!(!tasks(&root).unwrap()[0].done);
        let listed =
            futures::executor::block_on(call(&ctx, "list_tasks", &json!({"due_before":"2026-10-31"}))).unwrap();
        assert!(listed.contains("Write intro"));
        let found = futures::executor::block_on(call(&ctx, "search_kero", &json!({"query":"intro"}))).unwrap();
        assert!(found.contains("Write intro"), "{found}");
        futures::executor::block_on(call(
            &ctx,
            "append_to_journal",
            &json!({"date":"2026-10-11","text":"- 完成 PPO 复现"}),
        ))
        .unwrap();
        let j = futures::executor::block_on(call(
            &ctx,
            "get_journal",
            &json!({"start":"2026-10-11","end":"2026-10-11"}),
        ))
        .unwrap();
        assert!(j.contains("完成 PPO 复现"));
        assert!(j.contains("2026-10-11 星期日"));
        // Google tools are hidden without app state.
        assert!(openai_tools(&ctx)
            .iter()
            .all(|t| t["function"]["name"] != "list_events"));
        assert!(futures::executor::block_on(call(&ctx, "list_events", &json!({"start":"2026-10-11"}))).is_err());
        let _ = std::fs::remove_dir_all(&root);
    }
}
