//! Layout of the user-chosen data folder (the "vault").
//! Everything here is plain files so a cloud drive can sync it.

use anyhow::{anyhow, Result};
use chrono::{Datelike, NaiveDate, Weekday};
use std::path::{Path, PathBuf};

pub const JOURNAL_DIR: &str = "journal";
pub const WEEKLY_DIR: &str = "weekly";
pub const TEMPLATES_DIR: &str = "templates";
pub const META_DIR: &str = ".kero";
pub const LIBRARY_DIR: &str = "library";

/// Supported UI languages: "zh", "en", "ja", "ko".
pub fn norm_lang(lang: &str) -> &'static str {
    match lang {
        "en" => "en",
        "ja" => "ja",
        "ko" => "ko",
        _ => "zh",
    }
}

pub fn default_template(kind: &str, lang: &str) -> &'static str {
    match (kind, norm_lang(lang)) {
        ("weekly", "en") => "# Weekly report {{week}} ({{start}} – {{end}})\n\n## Progress\n- \n\n## Problems & thoughts\n- \n\n## Plan for next week\n- [ ] \n",
        ("weekly", "ja") => "# {{week}} 週報（{{start}} 〜 {{end}}）\n\n## 今週の進捗\n- \n\n## 課題・考察\n- \n\n## 来週の予定\n- [ ] \n",
        ("weekly", "ko") => "# {{week}} 주간 보고 ({{start}} ~ {{end}})\n\n## 이번 주 진행 상황\n- \n\n## 문제와 생각\n- \n\n## 다음 주 계획\n- [ ] \n",
        ("weekly", _) => "# {{week}} 周报（{{start}} ~ {{end}}）\n\n## 本周进展\n- \n\n## 问题与思考\n- \n\n## 下周计划\n- [ ] \n",
        (_, "en") => "# {{date}} {{weekday}}\n\n## Done today\n- \n\n## Problems\n- \n\n## Plan for tomorrow\n- [ ] \n\n## Notes\n",
        (_, "ja") => "# {{date}} {{weekday}}\n\n## 今日やったこと\n- \n\n## 課題\n- \n\n## 明日の予定\n- [ ] \n\n## メモ\n",
        (_, "ko") => "# {{date}} {{weekday}}\n\n## 오늘 한 일\n- \n\n## 문제\n- \n\n## 내일 계획\n- [ ] \n\n## 메모\n",
        _ => "# {{date}} {{weekday}}\n\n## 今日完成\n- \n\n## 遇到的问题\n- \n\n## 明日计划\n- [ ] \n\n## 备注\n",
    }
}

pub fn template_file(kind: &str) -> &'static str {
    if kind == "weekly" {
        "weekly.md"
    } else {
        "daily.md"
    }
}

/// Create the folder skeleton and default templates (never overwrites).
pub fn init(root: &Path, lang: &str) -> Result<()> {
    if !root.is_dir() {
        return Err(anyhow!("数据文件夹不存在：{}", root.display()));
    }
    for d in [
        JOURNAL_DIR,
        WEEKLY_DIR,
        TEMPLATES_DIR,
        META_DIR,
        LIBRARY_DIR,
        "projects",
        "submissions",
    ] {
        std::fs::create_dir_all(root.join(d))?;
    }
    for kind in ["daily", "weekly"] {
        let path = root.join(TEMPLATES_DIR).join(template_file(kind));
        if !path.exists() {
            crate::fsutil::write_atomic(&path, default_template(kind, lang).as_bytes())?;
        }
    }
    let readme = root.join(META_DIR).join("README.txt");
    if !readme.exists() {
        let _ = std::fs::write(
            &readme,
            "This folder is managed by Kero. Notes are plain Markdown files and can be synced with any cloud drive.\n",
        );
    }
    Ok(())
}

pub fn parse_date(s: &str) -> Result<NaiveDate> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d").map_err(|_| anyhow!("日期格式错误：{s}"))
}

/// "2026-W41" -> (2026, 41), validated.
pub fn parse_week(key: &str) -> Result<(i32, u32)> {
    let (y, w) = key.split_once("-W").ok_or_else(|| anyhow!("周格式错误：{key}"))?;
    let year: i32 = y.parse().map_err(|_| anyhow!("周格式错误：{key}"))?;
    let week: u32 = w.parse().map_err(|_| anyhow!("周格式错误：{key}"))?;
    NaiveDate::from_isoywd_opt(year, week, Weekday::Mon).ok_or_else(|| anyhow!("周不存在：{key}"))?;
    Ok((year, week))
}

pub fn week_bounds(year: i32, week: u32) -> (NaiveDate, NaiveDate) {
    let start = NaiveDate::from_isoywd_opt(year, week, Weekday::Mon).expect("validated week");
    let end = NaiveDate::from_isoywd_opt(year, week, Weekday::Sun).expect("validated week");
    (start, end)
}

pub fn journal_path(root: &Path, date: NaiveDate) -> PathBuf {
    root.join(JOURNAL_DIR)
        .join(format!("{:04}", date.year()))
        .join(format!("{:02}", date.month()))
        .join(format!("{}.md", date.format("%Y-%m-%d")))
}

pub fn journal_rel(date: NaiveDate) -> String {
    format!(
        "{JOURNAL_DIR}/{:04}/{:02}/{}.md",
        date.year(),
        date.month(),
        date.format("%Y-%m-%d")
    )
}

pub fn weekly_path(root: &Path, year: i32, week: u32) -> PathBuf {
    root.join(WEEKLY_DIR)
        .join(format!("{year:04}"))
        .join(format!("{year:04}-W{week:02}.md"))
}

pub fn weekday_name(d: NaiveDate, lang: &str) -> &'static str {
    let i = d.weekday().num_days_from_monday() as usize;
    match norm_lang(lang) {
        "en" => [
            "Monday",
            "Tuesday",
            "Wednesday",
            "Thursday",
            "Friday",
            "Saturday",
            "Sunday",
        ][i],
        "ja" => ["月曜日", "火曜日", "水曜日", "木曜日", "金曜日", "土曜日", "日曜日"][i],
        "ko" => ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"][i],
        _ => ["星期一", "星期二", "星期三", "星期四", "星期五", "星期六", "星期日"][i],
    }
}

pub fn render(template: &str, vars: &[(&str, String)]) -> String {
    let mut out = template.to_string();
    for (k, v) in vars {
        out = out.replace(&format!("{{{{{k}}}}}"), v);
    }
    out
}

pub fn read_template(root: &Path, kind: &str, lang: &str) -> String {
    std::fs::read_to_string(root.join(TEMPLATES_DIR).join(template_file(kind)))
        .unwrap_or_else(|_| default_template(kind, lang).to_string())
}

/// What a file inside the vault is, judged from its relative path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DocKind {
    Journal(String),
    Weekly(String),
    /// A copy created by a sync client for this journal date
    /// (e.g. "2026-10-11 (conflicted copy).md" or "2026-10-11-MacBook.md").
    JournalConflict(String),
    /// library/<id>/meta.json
    PaperMeta(String),
    /// library/<id>/notes.md
    PaperNotes(String),
    /// library/<id>/annotations.json
    PaperAnnotations(String),
    /// projects/<pid>/project.json (key = pid)
    Project(String),
    /// Notebook page (incl. experiments): "pid/pageId"
    Page(String),
    Idea(String),
    Review(String),
    /// projects/<pid>/cards/<cid>.md (key = "pid/cid")
    Card(String),
    /// submissions/<id>.md
    Submission(String),
    /// projects/<pid>/manuscripts/<mid>.md — one of the project's own papers (key = "pid/mid")
    Manuscript(String),
}

impl DocKind {
    pub fn kind_str(&self) -> &'static str {
        match self {
            DocKind::Journal(_) => "journal",
            DocKind::Weekly(_) => "weekly",
            DocKind::JournalConflict(_) => "conflict",
            DocKind::PaperMeta(_) => "paper",
            DocKind::PaperNotes(_) => "paper-notes",
            DocKind::PaperAnnotations(_) => "paper-annotations",
            DocKind::Project(_) => "project",
            DocKind::Page(_) => "page",
            DocKind::Idea(_) => "idea",
            DocKind::Review(_) => "review",
            DocKind::Card(_) => "card",
            DocKind::Submission(_) => "submission",
            DocKind::Manuscript(_) => "manuscript",
        }
    }
    pub fn key(&self) -> &str {
        match self {
            DocKind::Journal(k)
            | DocKind::Weekly(k)
            | DocKind::JournalConflict(k)
            | DocKind::PaperMeta(k)
            | DocKind::PaperNotes(k)
            | DocKind::PaperAnnotations(k)
            | DocKind::Project(k)
            | DocKind::Page(k)
            | DocKind::Idea(k)
            | DocKind::Review(k)
            | DocKind::Card(k)
            | DocKind::Submission(k)
            | DocKind::Manuscript(k) => k,
        }
    }
}

pub fn classify(rel: &str) -> Option<DocKind> {
    let parts: Vec<&str> = rel.split('/').collect();
    let file = *parts.last()?;
    if file.starts_with('.') {
        return None;
    }
    if parts.first().copied() == Some(LIBRARY_DIR) {
        if parts.len() != 3 || !is_paper_id(parts[1]) {
            return None;
        }
        let id = parts[1].to_string();
        return match file {
            "meta.json" => Some(DocKind::PaperMeta(id)),
            "notes.md" => Some(DocKind::PaperNotes(id)),
            "annotations.json" => Some(DocKind::PaperAnnotations(id)),
            _ => None,
        };
    }
    if parts.first().copied() == Some("projects") {
        return match parts.as_slice() {
            ["projects", pid, "project.json"] if is_paper_id(pid) => Some(DocKind::Project(pid.to_string())),
            // The project's research notes / brainstorming notebook.
            ["projects", pid, "notes.md"] if is_paper_id(pid) => Some(DocKind::Project(pid.to_string())),
            ["projects", pid, "pages", f] if is_paper_id(pid) => f
                .strip_suffix(".md")
                .filter(|c| is_paper_id(c))
                .map(|c| DocKind::Page(format!("{pid}/{c}"))),
            ["projects", pid, "cards", f] if is_paper_id(pid) => f
                .strip_suffix(".md")
                .filter(|c| is_paper_id(c))
                .map(|c| DocKind::Card(format!("{pid}/{c}"))),
            ["projects", pid, "manuscripts", f] if is_paper_id(pid) => f
                .strip_suffix(".md")
                .filter(|c| is_paper_id(c))
                .map(|c| DocKind::Manuscript(format!("{pid}/{c}"))),
            _ => None,
        };
    }
    if let ["ideas", f] | ["reviews", f] = parts.as_slice() {
        let id = f.strip_suffix(".md").filter(|c| is_paper_id(c))?.to_string();
        return Some(if parts[0] == "ideas" { DocKind::Idea(id) } else { DocKind::Review(id) });
    }
    if parts.first().copied() == Some("submissions") {
        return match parts.as_slice() {
            ["submissions", f] => f
                .strip_suffix(".md")
                .filter(|c| is_paper_id(c))
                .map(|c| DocKind::Submission(c.to_string())),
            _ => None,
        };
    }
    if !file.to_lowercase().ends_with(".md") {
        return None;
    }
    let stem = &file[..file.len() - 3];
    match parts.first().copied() {
        Some(JOURNAL_DIR) => {
            if stem.len() < 10 || !stem.is_char_boundary(10) {
                return None;
            }
            let date_part = &stem[..10];
            if parse_date(date_part).is_err() {
                return None;
            }
            if stem.len() == 10 {
                Some(DocKind::Journal(date_part.to_string()))
            } else {
                Some(DocKind::JournalConflict(date_part.to_string()))
            }
        }
        Some(WEEKLY_DIR) => parse_week(stem).ok().map(|_| DocKind::Weekly(stem.to_string())),
        _ => None,
    }
}

/// Paper folder names are generated by Kero: ASCII letters, digits and dashes.
pub fn is_paper_id(s: &str) -> bool {
    !s.is_empty() && s.len() <= 64 && s.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn classifies_paths() {
        assert_eq!(
            classify("journal/2026/10/2026-10-11.md"),
            Some(DocKind::Journal("2026-10-11".into()))
        );
        assert_eq!(
            classify("journal/2026/10/2026-10-11 (Mingshan's conflicted copy).md"),
            Some(DocKind::JournalConflict("2026-10-11".into()))
        );
        assert_eq!(
            classify("journal/2026/10/2026-10-11-MacBook-Pro.md"),
            Some(DocKind::JournalConflict("2026-10-11".into()))
        );
        assert_eq!(
            classify("weekly/2026/2026-W41.md"),
            Some(DocKind::Weekly("2026-W41".into()))
        );
        assert_eq!(classify("journal/2026/10/.2026-10-11.md.kero-tmp"), None);
        assert_eq!(classify("templates/daily.md"), None);
        assert_eq!(classify("journal/notes.md"), None);
        assert_eq!(
            classify("library/p-20261011-ab12cd/meta.json"),
            Some(DocKind::PaperMeta("p-20261011-ab12cd".into()))
        );
        assert_eq!(
            classify("library/p-1/notes.md"),
            Some(DocKind::PaperNotes("p-1".into()))
        );
        assert_eq!(classify("library/p-1/paper.pdf"), None);
        assert_eq!(classify("library/collections.json"), None);
        assert_eq!(classify("projects/pr-1/notes.md"), Some(DocKind::Project("pr-1".into())));
        assert_eq!(classify("projects/pr-1/pages/pg-2.md"), Some(DocKind::Page("pr-1/pg-2".into())));
        assert_eq!(classify("ideas/id-3.md"), Some(DocKind::Idea("id-3".into())));
        assert_eq!(classify("reviews/2026-10.md"), Some(DocKind::Review("2026-10".into())));
        assert_eq!(classify("ideas/assets/x.png"), None);
        assert_eq!(
            classify("projects/pr-1/project.json"),
            Some(DocKind::Project("pr-1".into()))
        );
        assert_eq!(
            classify("projects/pr-1/cards/c-9.md"),
            Some(DocKind::Card("pr-1/c-9".into()))
        );
        assert_eq!(classify("submissions/s-1.md"), Some(DocKind::Submission("s-1".into())));
        assert_eq!(classify("projects/pr-1/manuscripts/ms-2.md"), Some(DocKind::Manuscript("pr-1/ms-2".into())));
        assert_eq!(classify("projects/pr-1/manuscripts/ms-2/v1/review.json"), None);
        assert_eq!(classify("submissions/s-1/files/draft.md"), None);
    }

    #[test]
    fn renders_template() {
        let d = parse_date("2026-10-11").unwrap();
        let s = render(
            "# {{date}} {{weekday}}",
            &[("date", "2026-10-11".into()), ("weekday", weekday_name(d, "zh").into())],
        );
        assert_eq!(s, "# 2026-10-11 星期日");
    }

    #[test]
    fn week_parsing() {
        assert_eq!(parse_week("2026-W41").unwrap(), (2026, 41));
        assert!(parse_week("2026-W60").is_err());
        let (s, e) = week_bounds(2026, 41);
        assert_eq!(s.to_string(), "2026-10-05");
        assert_eq!(e.to_string(), "2026-10-11");
    }
}
