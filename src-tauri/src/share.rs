//! Handing a file to other apps. On iPhone that is the system share sheet (AirDrop, Save to
//! Files, Mail, Messages…), put up by the Swift side of the app
//! (gen/apple/Sources/kero/KeroBridge.swift, reached through ios_bridge.rs). On computers a file
//! of the data folder is shown in Finder / Explorer instead, and exports go through the save
//! dialog (`save_text_file`), not through here.

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use anyhow::{bail, Context, Result};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, State};

/// Where a file of the data folder that may be shared is: a file in one of the attachment
/// folders (`workbench::asset_dir`: receipts, note images, course files…), or a paper's PDF
/// (library/<id>/<name>.pdf).
fn shareable(root: &Path, rel: &str) -> Result<PathBuf> {
    let Some((dir, name)) = rel.rsplit_once('/') else { bail!("不允许的文件：{rel}") };
    crate::workbench::plain_name(name)?;
    let parts: Vec<&str> = dir.split('/').collect();
    let folder = match parts.as_slice() {
        ["library", id] if crate::vault::is_paper_id(id) && name.to_ascii_lowercase().ends_with(".pdf") => root.join("library").join(id),
        _ => crate::workbench::asset_dir(root, dir)?,
    };
    Ok(folder.join(name))
}

/// The same, and the file is there and really inside the data folder (no link leading out of it).
fn existing(root: &Path, rel: &str) -> Result<PathBuf> {
    let file = shareable(root, rel)?;
    let real_root = std::fs::canonicalize(root)?;
    let real = std::fs::canonicalize(&file).with_context(|| "文件不存在（可能还没有同步到这台设备）".to_string())?;
    if !real.starts_with(&real_root) || !real.is_file() {
        bail!("不允许的文件：{rel}");
    }
    Ok(file)
}

/// A file name that is safe to create, from the one the page asked for ("报销 2026-12.csv"):
/// no folders, letters, digits and a few signs only, not hidden, not too long.
#[cfg(any(mobile, test))]
fn file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = base.chars().map(|c| if c.is_alphanumeric() || " -_.()".contains(c) { c } else { '-' }).collect();
    let clean = clean.trim().trim_start_matches('.').trim();
    let (stem, ext) = match clean.rsplit_once('.') {
        Some((s, e)) if !s.is_empty() && !e.is_empty() && e.len() <= 10 => (s, format!(".{e}")),
        _ => (clean, String::new()),
    };
    // File names hold 255 bytes; Chinese takes three per character.
    let mut short = String::new();
    for c in stem.chars() {
        if short.len() + c.len_utf8() > 150 {
            break;
        }
        short.push(c);
    }
    let short = short.trim();
    if !short.chars().any(|c| c.is_alphanumeric()) {
        return format!("export{}", if ext.is_empty() { ".txt" } else { ext.as_str() });
    }
    format!("{short}{ext}")
}

/// Largest text handed over by `share_text`.
#[cfg(mobile)]
const MAX_TEXT: usize = 20 * 1024 * 1024;

#[cfg(mobile)]
fn present(_app: &AppHandle, file: &Path) -> Result<()> {
    if !crate::ios_bridge::share_file(&file.to_string_lossy()) {
        bail!("这台设备上没有分享面板");
    }
    Ok(())
}

#[cfg(desktop)]
fn present(app: &AppHandle, file: &Path) -> Result<()> {
    use tauri_plugin_opener::OpenerExt;
    app.opener().reveal_item_in_dir(file)?;
    Ok(())
}

/// Write the text to a file in the app's cache and hand that file over.
#[cfg(mobile)]
fn present_text(app: &AppHandle, name: &str, content: &str) -> Result<()> {
    use tauri::Manager;
    if content.len() > MAX_TEXT {
        bail!("内容太大（超过 20 MB）");
    }
    let dir = app.path().app_cache_dir().map_err(|e| anyhow::anyhow!("{e}"))?.join("share");
    std::fs::create_dir_all(&dir)?;
    // Exports handed over more than an hour ago: whoever took them has its own copy by now.
    if let Ok(rd) = std::fs::read_dir(&dir) {
        for e in rd.flatten() {
            let old = e.metadata().and_then(|m| m.modified()).ok().and_then(|t| t.elapsed().ok()).map(|d| d.as_secs() > 3600).unwrap_or(false);
            if old {
                let _ = std::fs::remove_file(e.path());
            }
        }
    }
    let file = dir.join(file_name(name));
    std::fs::write(&file, content).with_context(|| "无法写入要分享的文件".to_string())?;
    present(app, &file)
}

#[cfg(desktop)]
fn present_text(_app: &AppHandle, _name: &str, _content: &str) -> Result<()> {
    bail!("只有 iPhone 上才有分享面板（电脑上请用「导出」保存文件）")
}

/// Hand a file of the data folder ("expenses/e-1/assets/receipt.jpg", "library/p-1/paper.pdf") to
/// other apps: the share sheet on iPhone; on computers the file is shown in its folder.
#[tauri::command(async)]
pub fn share_file(app: AppHandle, state: State<'_, AppState>, rel: String) -> CmdResult<()> {
    (|| -> Result<()> {
        let file = existing(&state.require_root()?, &rel)?;
        present(&app, &file)
    })()
    .map_err(to_err)
}

/// Hand a text file made on the spot (a CSV export) to other apps through the iPhone's share
/// sheet. `name` is the file name the other app sees.
#[tauri::command(async)]
pub fn share_text(app: AppHandle, name: String, content: String) -> CmdResult<()> {
    present_text(&app, &name, &content).map_err(to_err)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_attachments_and_paper_pdfs() {
        let root = Path::new("/data");
        assert_eq!(shareable(root, "expenses/e-1/assets/receipt.jpg").unwrap(), PathBuf::from("/data/expenses/e-1/assets/receipt.jpg"));
        assert!(shareable(root, "journal/2026/12/assets/photo.png").is_ok());
        assert!(shareable(root, "library/p-1/paper.pdf").is_ok());
        assert!(shareable(root, "library/p-1/Paper.PDF").is_ok());
        assert!(shareable(root, "library/p-1/assets/figure.png").is_ok());
        for bad in [
            "library/p-1/meta.json",
            "library/../paper.pdf",
            "library/p-1/../../x.pdf",
            "library/p-1/.hidden.pdf",
            "journal/2026/12/2026-12-06.md",
            "social/identity.json",
            "config.json",
            "/etc/passwd",
            "expenses/e-1/assets/",
            "expenses/e-1/assets/../../../x.jpg",
            "",
        ] {
            assert!(shareable(root, bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn export_names() {
        assert_eq!(file_name("报销 2026-12.csv"), "报销 2026-12.csv");
        assert_eq!(file_name("../../etc/passwd"), "passwd");
        assert_eq!(file_name("a/b\\c:d*.csv"), "c-d-.csv");
        assert_eq!(file_name(".hidden"), "hidden");
        assert_eq!(file_name(""), "export.txt");
        assert_eq!(file_name("???.csv"), "export.csv");
        let long = format!("{}.csv", "报".repeat(200));
        let n = file_name(&long);
        assert!(n.len() <= 160 && n.ends_with(".csv"), "{n}");
    }
}
