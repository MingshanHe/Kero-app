//! Built-in modules (journal, library, mail, …) can be turned off or have their data deleted.
//!
//! Off: the frontend copies the "off" list of the (synced) sidebar layout into the config's
//! `ui.modulesOff`, and background work reads it here (mail checks, the desktop pet).
//! Deleting a module's data moves its folders to `.kero/trash/module-<id>-<time>/`, which is
//! not synced; it is kept for 30 days and can be put back.
#![cfg_attr(mobile, allow(dead_code))]

use crate::commands::{to_err, CmdResult};
use crate::config::Config;
use crate::state::AppState;
use anyhow::{anyhow, bail, Context, Result};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter, Manager, State};

/// How long deleted module data stays in the trash.
const KEEP_DAYS: i64 = 30;
const PREFIX: &str = "module-";

/// Each module's top-level folders in the data folder.
pub const MODULE_DIRS: &[(&str, &[&str])] = &[
    ("journal", &["journal", "weekly", "reviews"]),
    ("calendar", &["calendar"]),
    ("library", &["library", "feeds", "scholar"]),
    ("mail", &["mail"]),
    ("projects", &["projects"]),
    ("courses", &["courses"]),
    ("ideas", &["ideas"]),
    ("submissions", &["submissions"]),
    ("jobs", &["jobs"]),
    ("expenses", &["expenses"]),
    ("pet", &["pet"]),
];

/// The module is turned off (in the sidebar settings).
pub fn is_off(cfg: &Config, id: &str) -> bool {
    cfg.ui
        .get("modulesOff")
        .and_then(|v| v.as_array())
        .map(|a| a.iter().any(|x| x.as_str() == Some(id)))
        .unwrap_or(false)
}

fn dirs_of(module: &str) -> Result<&'static [&'static str]> {
    MODULE_DIRS
        .iter()
        .find(|(m, _)| *m == module)
        .map(|(_, d)| *d)
        .ok_or_else(|| anyhow!("没有这个模块：{module}"))
}

#[derive(Debug, Serialize, Default, Clone, Copy)]
#[serde(rename_all = "camelCase")]
pub struct DataSize {
    pub files: u64,
    pub bytes: u64,
}

fn measure(paths: &[PathBuf]) -> DataSize {
    let mut s = DataSize::default();
    for p in paths {
        for e in walkdir::WalkDir::new(p).into_iter().filter_map(|e| e.ok()) {
            if e.file_type().is_file() {
                s.files += 1;
                s.bytes += e.metadata().map(|m| m.len()).unwrap_or(0);
            }
        }
    }
    s
}

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct TrashedModule {
    pub id: String,
    pub module: String,
    /// When it was deleted (RFC 3339, local time).
    pub at: String,
    pub files: u64,
    pub bytes: u64,
    pub dirs: Vec<String>,
}

fn trash_root(root: &Path) -> PathBuf {
    root.join(crate::vault::META_DIR).join("trash")
}

/// Move folders; if one fails, put the ones already moved back.
fn move_all(pairs: &[(PathBuf, PathBuf)]) -> Result<()> {
    for (i, (from, to)) in pairs.iter().enumerate() {
        if let Some(parent) = to.parent() {
            std::fs::create_dir_all(parent)?;
        }
        if let Err(e) = std::fs::rename(from, to) {
            for (f, t) in pairs[..i].iter().rev() {
                let _ = std::fs::rename(t, f);
            }
            return Err(anyhow!("无法移动 {}：{e}（可能有文件正在被其他程序使用）", from.display()));
        }
    }
    Ok(())
}

/// After folders moved: refresh the search index and tell the windows.
fn changed(app: &AppHandle, dirs: &[String]) {
    crate::sync::mark_dirty();
    let _ = app.emit("vault-changed", dirs.iter().map(|d| format!("{d}/")).collect::<Vec<_>>());
    let app = app.clone();
    std::thread::spawn(move || {
        let state = app.state::<AppState>();
        let mut guard = state.index.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(index) = guard.as_mut() {
            if let Err(e) = index.full_scan() {
                crate::klog!("index rescan failed: {e:#}");
            }
        }
    });
}

fn delete_data(root: &Path, module: &str, now: chrono::DateTime<chrono::Local>) -> Result<TrashedModule> {
    let dirs: Vec<String> = dirs_of(module)?.iter().filter(|d| root.join(d).exists()).map(|d| d.to_string()).collect();
    if dirs.is_empty() {
        bail!("这个模块还没有数据");
    }
    let size = measure(&dirs.iter().map(|d| root.join(d)).collect::<Vec<_>>());
    let id = format!("{PREFIX}{module}-{}", now.format("%Y%m%d%H%M%S"));
    let dest = trash_root(root).join(&id);
    if dest.exists() {
        bail!("刚刚已经删除过，请稍后再试");
    }
    std::fs::create_dir_all(&dest)?;
    let pairs: Vec<(PathBuf, PathBuf)> = dirs.iter().map(|d| (root.join(d), dest.join(d))).collect();
    if let Err(e) = move_all(&pairs) {
        let _ = std::fs::remove_dir_all(&dest);
        return Err(e);
    }
    let item = TrashedModule { id, module: module.to_string(), at: now.to_rfc3339(), files: size.files, bytes: size.bytes, dirs };
    crate::fsutil::write_atomic(&dest.join("meta.json"), serde_json::to_string_pretty(&item)?.as_bytes())?;
    Ok(item)
}

fn plain_id(id: &str) -> Result<()> {
    let ok = id.starts_with(PREFIX) && id.len() <= 80 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
    if !ok {
        bail!("不正确的备份：{id}");
    }
    Ok(())
}

fn read_meta(dir: &Path) -> Option<TrashedModule> {
    serde_json::from_str(&std::fs::read_to_string(dir.join("meta.json")).ok()?).ok()
}

/// Deleted module data still in the trash (newest first); older than 30 days is removed.
fn list_trash(root: &Path, now: chrono::DateTime<chrono::Local>) -> Vec<TrashedModule> {
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(trash_root(root)) else { return out };
    for e in entries.filter_map(|e| e.ok()) {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.starts_with(PREFIX) || !e.path().is_dir() {
            continue;
        }
        let Some(meta) = read_meta(&e.path()) else { continue };
        let old = chrono::DateTime::parse_from_rfc3339(&meta.at)
            .map(|at| now.signed_duration_since(at).num_days() >= KEEP_DAYS)
            .unwrap_or(false);
        if old {
            let _ = std::fs::remove_dir_all(e.path());
            continue;
        }
        out.push(TrashedModule { id: name, ..meta });
    }
    out.sort_by(|a, b| b.at.cmp(&a.at));
    out
}

/// Any file under a folder (empty folders don't count).
fn has_files(dir: &Path) -> bool {
    walkdir::WalkDir::new(dir).into_iter().filter_map(|e| e.ok()).any(|e| e.file_type().is_file())
}

fn restore(root: &Path, id: &str) -> Result<TrashedModule> {
    plain_id(id)?;
    let src = trash_root(root).join(id);
    let meta = read_meta(&src).with_context(|| format!("找不到备份：{id}"))?;
    let allowed = dirs_of(&meta.module)?;
    let mut pairs = Vec::new();
    for d in &meta.dirs {
        if !allowed.contains(&d.as_str()) {
            bail!("不正确的备份：{id}");
        }
        let dest = root.join(d);
        if dest.exists() {
            // Kero recreates its empty folders at start: those don't count as new data.
            if has_files(&dest) {
                bail!("「{d}」里已经有新的数据，不能直接恢复。先把它移走再试。");
            }
            std::fs::remove_dir_all(&dest)?;
        }
        pairs.push((src.join(d), root.join(d)));
    }
    move_all(&pairs)?;
    let _ = std::fs::remove_dir_all(&src);
    Ok(meta)
}

// ---------------------------------------------------------------- commands

/// How much data a module has (shown before deleting it).
#[tauri::command(async)]
pub fn module_data_size(state: State<'_, AppState>, module: String) -> CmdResult<DataSize> {
    (|| -> Result<DataSize> {
        let root = state.require_root()?;
        Ok(measure(&dirs_of(&module)?.iter().map(|d| root.join(d)).collect::<Vec<_>>()))
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn module_delete_data(app: AppHandle, state: State<'_, AppState>, module: String) -> CmdResult<TrashedModule> {
    let item = (|| delete_data(&state.require_root()?, &module, chrono::Local::now()))().map_err(to_err)?;
    changed(&app, &item.dirs);
    Ok(item)
}

#[tauri::command(async)]
pub fn module_trash_list(state: State<'_, AppState>) -> CmdResult<Vec<TrashedModule>> {
    (|| -> Result<_> { Ok(list_trash(&state.require_root()?, chrono::Local::now())) })().map_err(to_err)
}

#[tauri::command(async)]
pub fn module_restore(app: AppHandle, state: State<'_, AppState>, id: String) -> CmdResult<TrashedModule> {
    let item = (|| restore(&state.require_root()?, &id))().map_err(to_err)?;
    changed(&app, &item.dirs);
    Ok(item)
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::{Duration, Local};

    fn tmp() -> PathBuf {
        let d = std::env::temp_dir().join(format!("kero-mod-{}-{}", std::process::id(), rand_suffix()));
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    fn rand_suffix() -> u128 {
        std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()
    }

    #[test]
    fn off_list_is_read_from_ui_prefs() {
        let mut cfg = Config::default();
        assert!(!is_off(&cfg, "mail"));
        cfg.ui = serde_json::json!({ "modulesOff": ["mail", "pet"] });
        assert!(is_off(&cfg, "mail"));
        assert!(is_off(&cfg, "pet"));
        assert!(!is_off(&cfg, "journal"));
    }

    #[test]
    fn delete_then_restore_journal() {
        let root = tmp();
        std::fs::create_dir_all(root.join("journal/2026")).unwrap();
        std::fs::write(root.join("journal/2026/2026-11-18.md"), "hello").unwrap();
        std::fs::create_dir_all(root.join("weekly")).unwrap();
        std::fs::write(root.join("weekly/2026-W47.md"), "week").unwrap();
        std::fs::create_dir_all(root.join("projects")).unwrap();

        let item = delete_data(&root, "journal", Local::now()).unwrap();
        assert_eq!(item.dirs, vec!["journal".to_string(), "weekly".to_string()]);
        assert_eq!(item.files, 2);
        assert!(!root.join("journal").exists());
        assert!(root.join("projects").exists(), "other modules are untouched");
        assert_eq!(list_trash(&root, Local::now()).len(), 1);

        // Kero recreates its empty folders at the next start; that isn't new data.
        std::fs::create_dir_all(root.join("journal")).unwrap();
        std::fs::create_dir_all(root.join("weekly/empty")).unwrap();
        let back = restore(&root, &item.id).unwrap();
        assert_eq!(back.module, "journal");
        assert_eq!(std::fs::read_to_string(root.join("journal/2026/2026-11-18.md")).unwrap(), "hello");
        assert!(list_trash(&root, Local::now()).is_empty());
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn restore_refuses_to_overwrite_new_data() {
        let root = tmp();
        std::fs::create_dir_all(root.join("ideas")).unwrap();
        std::fs::write(root.join("ideas/a.md"), "old").unwrap();
        let item = delete_data(&root, "ideas", Local::now()).unwrap();
        std::fs::create_dir_all(root.join("ideas")).unwrap();
        std::fs::write(root.join("ideas/b.md"), "new").unwrap();
        assert!(restore(&root, &item.id).is_err());
        assert_eq!(std::fs::read_to_string(root.join("ideas/b.md")).unwrap(), "new");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn old_backups_are_removed_and_bad_ids_rejected() {
        let root = tmp();
        std::fs::create_dir_all(root.join("jobs")).unwrap();
        std::fs::write(root.join("jobs/x.md"), "x").unwrap();
        delete_data(&root, "jobs", Local::now() - Duration::days(31)).unwrap();
        assert!(list_trash(&root, Local::now()).is_empty());
        assert!(restore(&root, "../projects").is_err());
        assert!(restore(&root, "module-jobs/../../x").is_err());
        assert!(delete_data(&root, "settings", Local::now()).is_err());
        assert!(delete_data(&root, "mail", Local::now()).is_err(), "no data yet");
        let _ = std::fs::remove_dir_all(&root);
    }
}
