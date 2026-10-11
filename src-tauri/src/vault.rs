//! Layout of the user-chosen data folder (the "vault").
//! Everything here is plain files so a cloud drive can sync it.

use anyhow::{anyhow, Result};
use chrono::{Datelike, NaiveDate, Weekday};
use std::path::{Path, PathBuf};

pub const JOURNAL_DIR: &str = "journal";
pub const WEEKLY_DIR: &str = "weekly";
pub const TEMPLATES_DIR: &str = "templates";
pub const META_DIR: &str = ".kero";

pub const DEFAULT_DAILY_TEMPLATE: &str = "# {{date}} {{weekday}}

## 今日完成
-

## 遇到的问题
-

## 明日计划
- [ ]

## 备注
";

pub const DEFAULT_WEEKLY_TEMPLATE: &str = "# {{week}} 周报（{{start}} ~ {{end}}）

## 本周进展
-

## 问题与思考
-

## 下周计划
- [ ]
";

/// Create the folder skeleton and default templates (never overwrites).
pub fn init(root: &Path) -> Result<()> {
    if !root.is_dir() {
        return Err(anyhow!("数据文件夹不存在：{}", root.display()));
    }
    for d in [JOURNAL_DIR, WEEKLY_DIR, TEMPLATES_DIR, META_DIR] {
        std::fs::create_dir_all(root.join(d))?;
    }
    let daily = root.join(TEMPLATES_DIR).join("daily.md");
    if !daily.exists() {
        crate::fsutil::write_atomic(&daily, DEFAULT_DAILY_TEMPLATE.as_bytes())?;
    }
    let weekly = root.join(TEMPLATES_DIR).join("weekly.md");
    if !weekly.exists() {
        crate::fsutil::write_atomic(&weekly, DEFAULT_WEEKLY_TEMPLATE.as_bytes())?;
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

pub fn weekday_cn(d: NaiveDate) -> &'static str {
    match d.weekday() {
        Weekday::Mon => "星期一",
        Weekday::Tue => "星期二",
        Weekday::Wed => "星期三",
        Weekday::Thu => "星期四",
        Weekday::Fri => "星期五",
        Weekday::Sat => "星期六",
        Weekday::Sun => "星期日",
    }
}

pub fn render(template: &str, vars: &[(&str, String)]) -> String {
    let mut out = template.to_string();
    for (k, v) in vars {
        out = out.replace(&format!("{{{{{k}}}}}"), v);
    }
    out
}

pub fn read_template(root: &Path, name: &str, fallback: &str) -> String {
    std::fs::read_to_string(root.join(TEMPLATES_DIR).join(name)).unwrap_or_else(|_| fallback.to_string())
}

/// What a file inside the vault is, judged from its relative path.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DocKind {
    Journal(String),
    Weekly(String),
    /// A copy created by a sync client for this journal date
    /// (e.g. "2026-10-11 (conflicted copy).md" or "2026-10-11-MacBook.md").
    JournalConflict(String),
}

impl DocKind {
    pub fn kind_str(&self) -> &'static str {
        match self {
            DocKind::Journal(_) => "journal",
            DocKind::Weekly(_) => "weekly",
            DocKind::JournalConflict(_) => "conflict",
        }
    }
    pub fn key(&self) -> &str {
        match self {
            DocKind::Journal(k) | DocKind::Weekly(k) | DocKind::JournalConflict(k) => k,
        }
    }
}

pub fn classify(rel: &str) -> Option<DocKind> {
    let parts: Vec<&str> = rel.split('/').collect();
    let file = *parts.last()?;
    if file.starts_with('.') || !file.to_lowercase().ends_with(".md") {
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
    }

    #[test]
    fn renders_template() {
        let d = parse_date("2026-10-11").unwrap();
        let s = render(
            "# {{date}} {{weekday}}",
            &[("date", "2026-10-11".into()), ("weekday", weekday_cn(d).into())],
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
