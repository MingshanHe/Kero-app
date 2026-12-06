//! The part of the pet that has nothing to do with its desktop window (pet.rs), so the iPhone app
//! has it too: gathering the research activity that earns the pet its rewards. The pet's life
//! (state, rules, memory) lives in the data folder and the frontend.

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use crate::vault;
use anyhow::Result;
use chrono::{DateTime, Datelike, Local, NaiveDate};
use serde::Serialize;
use tauri::State;

/// Was `stamp` (RFC 3339, any offset) at or after `since`? Unreadable stamps don't count.
fn at_or_after(stamp: &str, since: &DateTime<Local>) -> bool {
    DateTime::parse_from_rfc3339(stamp).map(|t| t >= *since).unwrap_or(false)
}

// ---------------------------------------------------------------- research activity

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Activity {
    pub key: String,
    pub kind: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minutes: Option<u32>,
    pub at: String,
}

/// A journal entry with something written in it (not just the template's headings).
fn journal_written(text: &str) -> bool {
    let n: usize = text
        .lines()
        .map(|l| l.trim())
        .filter(|l| !l.is_empty() && !l.starts_with('#'))
        .map(|l| l.trim_start_matches(['-', '*', ' ']).trim_start_matches("[ ]").trim_start_matches("[x]").trim())
        .map(|l| l.chars().count())
        .sum();
    n >= 20
}

fn activity(root: &std::path::Path, since: DateTime<Local>) -> Vec<Activity> {
    let mut out = vec![];
    let today = Local::now().date_naive();
    // Journal: one per day with real writing.
    let mut d: NaiveDate = since.date_naive();
    while d <= today {
        let p = vault::journal_path(root, d);
        if let Ok(text) = std::fs::read_to_string(&p) {
            if journal_written(&text) {
                out.push(Activity { key: format!("journal:{d}"), kind: "journal".into(), label: d.to_string(), minutes: None, at: d.to_string() });
            }
        }
        d = d.succ_opt().unwrap_or(today + chrono::Duration::days(1));
    }
    // Focus sessions (focus/YYYY/MM.jsonl).
    let sd = since.date_naive();
    let mut month = NaiveDate::from_ymd_opt(sd.year(), sd.month(), 1);
    while let Some(m) = month {
        if m > today {
            break;
        }
        let p = root.join("focus").join(format!("{:04}", m.year())).join(format!("{:02}.jsonl", m.month()));
        if let Ok(text) = std::fs::read_to_string(&p) {
            for line in text.lines() {
                let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else { continue };
                let start = v.get("start").and_then(|x| x.as_str()).unwrap_or("");
                match DateTime::parse_from_rfc3339(start) {
                    Ok(t) if t >= since => {}
                    _ => continue,
                }
                let minutes = v.get("minutes").and_then(|x| x.as_u64()).unwrap_or(0) as u32;
                if minutes < 5 {
                    continue;
                }
                let id = v.get("id").and_then(|x| x.as_str()).unwrap_or(start);
                let label = v.get("label").and_then(|x| x.as_str()).unwrap_or("").to_string();
                out.push(Activity { key: format!("focus:{id}"), kind: "focus".into(), label, minutes: Some(minutes), at: start.to_string() });
            }
        }
        month = if m.month() == 12 { NaiveDate::from_ymd_opt(m.year() + 1, 1, 1) } else { NaiveDate::from_ymd_opt(m.year(), m.month() + 1, 1) };
    }
    // Tasks finished since then.
    if let Ok(tasks) = crate::tools::tasks(root) {
        for t in tasks.into_iter().filter(|t| t.done && at_or_after(&t.updated_at, &since)) {
            out.push(Activity { key: format!("task:{}/{}", t.project_id, t.id), kind: "task".into(), label: t.title, minutes: None, at: t.updated_at });
        }
    }
    // Papers marked read since then.
    for p in crate::library::list_all(&root.join(vault::LIBRARY_DIR)).into_iter().filter(|p| p.status == "read" && at_or_after(&p.updated_at, &since)) {
        out.push(Activity { key: format!("paper:{}", p.id), kind: "paper".into(), label: p.title, minutes: None, at: p.updated_at });
    }
    // Submissions: sent out, and accepted (each once — the pet keeps a list of what it has seen).
    for s in crate::tools::submissions(root) {
        let kind = match s.status.as_str() {
            "submitted" | "under_review" | "major_revision" | "minor_revision" => "submit",
            "accepted" => "accepted",
            _ => continue,
        };
        out.push(Activity { key: format!("{kind}:{}", s.id), kind: kind.into(), label: s.title.clone(), minutes: None, at: Local::now().to_rfc3339() });
        if kind == "accepted" {
            out.push(Activity { key: format!("submit:{}", s.id), kind: "submit".into(), label: s.title, minutes: None, at: Local::now().to_rfc3339() });
        }
    }
    out
}

/// What you did since `since` (RFC 3339; at most two weeks back) that earns the pet something.
#[tauri::command(async)]
pub fn pet_activity(state: State<'_, AppState>, since: String) -> CmdResult<Vec<Activity>> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let floor = Local::now() - chrono::Duration::days(14);
        let since = DateTime::parse_from_rfc3339(&since).map(|t| t.with_timezone(&Local)).unwrap_or(floor).max(floor);
        Ok(activity(&root, since))
    })()
    .map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn times_compare_across_offsets() {
        let since = DateTime::parse_from_rfc3339("2026-11-09T09:00:00+08:00").unwrap().with_timezone(&Local);
        assert!(at_or_after("2026-11-09T02:30:00.000Z", &since));
        assert!(!at_or_after("2026-11-09T00:30:00Z", &since));
        assert!(!at_or_after("not a date", &since));
    }

    #[test]
    fn journal_needs_real_writing() {
        assert!(!journal_written("# 2026-11-09\n\n## 今日完成\n- \n\n## 明日计划\n- [ ] \n"));
        assert!(journal_written("# 2026-11-09\n\n## 今日完成\n- 跑完了 baseline 实验，结果比预期好\n"));
    }
}
