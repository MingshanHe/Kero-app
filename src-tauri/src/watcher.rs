//! Watches the data folder so edits synced from another computer show up
//! in the UI within a second or two.

use crate::state::AppState;
use anyhow::Result;
use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{new_debouncer, DebounceEventResult, Debouncer};
use std::path::PathBuf;
use std::time::Duration;
use tauri::{AppHandle, Emitter, Manager};

pub type VaultWatcher = Debouncer<RecommendedWatcher>;

pub fn start(app: AppHandle, root: PathBuf) -> Result<VaultWatcher> {
    let handler_app = app.clone();
    let sync_root = root.clone();
    let mut debouncer = new_debouncer(Duration::from_millis(500), move |res: DebounceEventResult| {
        let events = match res {
            Ok(events) => events,
            Err(_) => return,
        };
        // Any real change schedules a GitHub sync.
        if events.iter().any(|ev| {
            crate::fsutil::rel_string(&sync_root, &ev.path)
                .map(|rel| !crate::sync::ignored(&rel, true))
                .unwrap_or(false)
        }) {
            crate::sync::mark_dirty();
        }
        let state = handler_app.state::<AppState>();
        let mut changed: Vec<String> = Vec::new();
        {
            let mut guard = match state.index.lock() {
                Ok(g) => g,
                Err(_) => return,
            };
            let Some(index) = guard.as_mut() else { return };
            for ev in events {
                let path = ev.path;
                let is_md = path
                    .extension()
                    .map(|e| e.eq_ignore_ascii_case("md") || e.eq_ignore_ascii_case("json"))
                    .unwrap_or(false);
                let hidden = path
                    .file_name()
                    .map(|n| n.to_string_lossy().starts_with('.'))
                    .unwrap_or(true);
                if !is_md || hidden {
                    continue;
                }
                let result = if path.exists() {
                    index.index_file(&path).map(|_| ())
                } else {
                    index.remove_path(&path)
                };
                if let Err(e) = result {
                    eprintln!("[kero] index update failed for {}: {e:#}", path.display());
                }
                if let Some(rel) = index.rel(&path) {
                    if !changed.contains(&rel) {
                        changed.push(rel);
                    }
                }
            }
        }
        if !changed.is_empty() {
            let _ = handler_app.emit("vault-changed", changed);
        }
    })?;
    debouncer.watcher().watch(&root, RecursiveMode::Recursive)?;
    Ok(debouncer)
}
