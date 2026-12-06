//! A project's report (v1.5): projects/<pid>/reports/ holds report.json (the editions),
//! report.html (the newest report, complete) and one dated copy per edition
//! (report-2026-12-06.html). The page writes them (src/lib/report.ts); they sync with the rest
//! of the data folder.

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use anyhow::{bail, Result};
use std::path::{Path, PathBuf};
use tauri::State;

/// Largest report file (the page builds it from short texts; a real one is far smaller).
const MAX_BYTES: usize = 8 * 1024 * 1024;

/// "report.json", "report.html", or a dated copy: "report-2026-12-06.html" ("…-06-2.html" for
/// a second report on the same day).
fn is_report_file(name: &str) -> bool {
    let Some((stem, ext)) = name.rsplit_once('.') else {
        return false;
    };
    if stem == "report" {
        return ext == "json" || ext == "html";
    }
    let Some(date) = stem.strip_prefix("report-") else {
        return false;
    };
    ext == "html"
        && (10..=14).contains(&date.len())
        && date.chars().all(|c| c.is_ascii_digit() || c == '-')
        && date.starts_with(|c: char| c.is_ascii_digit())
        && date.ends_with(|c: char| c.is_ascii_digit())
}

/// Where a report file of a project is. The project must exist: a report never creates one.
fn report_file(root: &Path, pid: &str, name: &str) -> Result<PathBuf> {
    if !crate::vault::is_paper_id(pid) || !is_report_file(name) {
        bail!("不允许的文件：{name}");
    }
    let project = root.join("projects").join(pid);
    if !project.is_dir() {
        bail!("找不到这个项目：{pid}");
    }
    Ok(project.join("reports").join(name))
}

/// A report file's text ("" when it does not exist yet).
#[tauri::command(async)]
pub fn report_read(state: State<'_, AppState>, pid: String, name: String) -> CmdResult<String> {
    (|| -> Result<String> {
        let file = report_file(&state.require_root()?, &pid, &name)?;
        Ok(std::fs::read_to_string(file).unwrap_or_default())
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn report_write(state: State<'_, AppState>, pid: String, name: String, content: String) -> CmdResult<()> {
    (|| -> Result<()> {
        if content.len() > MAX_BYTES {
            bail!("报告太大（超过 8 MB）");
        }
        let file = report_file(&state.require_root()?, &pid, &name)?;
        crate::fsutil::write_atomic(&file, content.as_bytes())
    })()
    .map_err(to_err)
}

/// Move a report file to `.kero/trash/` (the dated copy of a deleted edition).
#[tauri::command(async)]
pub fn report_delete(state: State<'_, AppState>, pid: String, name: String) -> CmdResult<()> {
    (|| -> Result<()> {
        let root = state.require_root()?;
        let file = report_file(&root, &pid, &name)?;
        if file.is_file() {
            crate::records::trash(&root, &file, &format!("{pid}-{name}"))?;
        }
        Ok(())
    })()
    .map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_report_files() {
        for ok in ["report.json", "report.html", "report-2026-12-06.html", "report-2026-12-06-2.html"] {
            assert!(is_report_file(ok), "{ok}");
        }
        for bad in [
            "",
            "report",
            "report.md",
            "notes.json",
            "report-2026-12-06.json",
            "report-.html",
            "report--2026-12-06.html",
            "report-2026-12-06-.html",
            "report-2026-12-06-123456.html",
            "report-../x.html",
            "../report.html",
            ".report.html",
            "report.html.",
        ] {
            assert!(!is_report_file(bad), "{bad}");
        }
    }

    #[test]
    fn only_inside_a_project() {
        let root = Path::new("/kero-no-such-data-folder");
        assert!(report_file(root, "..", "report.json").is_err());
        assert!(report_file(root, "pr-1/x", "report.json").is_err());
        // The project folder is not there.
        assert!(report_file(root, "pr-1", "report.json").is_err());
    }
}
