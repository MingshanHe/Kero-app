//! The desktop pet's window: small, transparent, frameless and on top, standing on the desktop.
//! Only the pet itself (and its menus and bubbles) take the mouse; everywhere else clicks go
//! through to the windows below. The pet's life (state, rules, memory) lives in the data folder
//! and the frontend; this module also gathers the research activity that earns it rewards.

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::state::AppState;
use crate::vault;
use anyhow::Result;
use chrono::{DateTime, Datelike, Local, NaiveDate};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, State, WebviewUrl, WebviewWindowBuilder};

pub const LABEL: &str = "pet";
/// Logical size of the window: room for the pet, a bubble and its menu or chat.
const WIN_W: f64 = 380.0;
const WIN_H: f64 = 460.0;

/// Areas (logical px inside the window) where the mouse belongs to the pet.
#[derive(Debug, Clone, Copy, Deserialize, Default)]
pub struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

static HIT: Mutex<Vec<Rect>> = Mutex::new(Vec::new());
static POLLING: AtomicBool = AtomicBool::new(false);
/// "Hide for a while" until this time (Unix seconds); 0 = not hidden by the user.
static HIDE_UNTIL: AtomicU64 = AtomicU64::new(0);

fn now_secs() -> u64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

// ---------------------------------------------------------------- window

fn default_position(app: &AppHandle) -> Option<(f64, f64)> {
    let m = app.primary_monitor().ok().flatten()?;
    let s = m.scale_factor();
    let pos = m.position().to_logical::<f64>(s);
    let size = m.size().to_logical::<f64>(s);
    // Bottom right, above the taskbar / Dock.
    Some((pos.x + size.width - WIN_W - 24.0, pos.y + size.height - WIN_H - 64.0))
}

fn on_screen(app: &AppHandle, x: f64, y: f64) -> bool {
    let Ok(monitors) = app.available_monitors() else { return true };
    monitors.iter().any(|m| {
        let s = m.scale_factor();
        let p = m.position().to_logical::<f64>(s);
        let z = m.size().to_logical::<f64>(s);
        // The pet stands near the bottom middle of the window: that point must be on a screen.
        let (px, py) = (x + WIN_W * 0.6, y + WIN_H - 60.0);
        px >= p.x && py >= p.y && px < p.x + z.width && py < p.y + z.height
    })
}

pub fn open(app: &AppHandle) -> Result<()> {
    // The pet module is turned off (sidebar settings): no window until it's back on.
    if crate::modules::is_off(&app.state::<AppState>().config_snapshot(), "pet") {
        close(app);
        return Ok(());
    }
    let cfg = app.state::<AppState>().config_snapshot().pet;
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        let _ = w.set_always_on_top(cfg.top);
        return Ok(());
    }
    let mut b = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("pet.html".into()))
        .title("Kero")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .resizable(false)
        .focused(false)
        .always_on_top(cfg.top)
        .visible_on_all_workspaces(true)
        .inner_size(WIN_W, WIN_H);
    let pos = match (cfg.x, cfg.y) {
        (Some(x), Some(y)) if on_screen(app, x, y) => Some((x, y)),
        _ => default_position(app),
    };
    if let Some((x, y)) = pos {
        b = b.position(x, y);
    }
    let w = b.build()?;
    let _ = w.set_ignore_cursor_events(true);
    start_polling(app.clone());
    Ok(())
}

pub fn close(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.destroy();
    }
}

/// The pet module was turned on or off: close the window, or bring it back if the pet is on.
pub fn apply_module(app: &AppHandle) {
    let cfg = app.state::<AppState>().config_snapshot();
    if crate::modules::is_off(&cfg, "pet") {
        close(app);
    } else if cfg.pet.enabled && crate::license::status_of(&cfg).pro && app.get_webview_window(LABEL).is_none() {
        if let Err(e) = open(app) {
            crate::klog!("cannot open the pet: {e:#}");
        }
    }
}

pub fn init(app: &AppHandle) {
    let cfg = app.state::<AppState>().config_snapshot();
    if cfg.pet.enabled && crate::license::status_of(&cfg).pro {
        if let Err(e) = open(app) {
            crate::klog!("cannot open the pet: {e:#}");
        }
    }
}

/// While the pet window exists: let the mouse through everywhere but on the pet (checked ~25×/s).
fn start_polling(app: AppHandle) {
    if POLLING.swap(true, Ordering::SeqCst) {
        return;
    }
    std::thread::spawn(move || {
        let mut ignoring = true;
        let mut busy = false;
        let mut hidden = false;
        let mut tick: u32 = 0;
        loop {
            std::thread::sleep(std::time::Duration::from_millis(40));
            let Some(w) = app.get_webview_window(LABEL) else {
                POLLING.store(false, Ordering::SeqCst);
                return;
            };
            tick = tick.wrapping_add(1);
            // Every 2 s: step aside while a full-screen app or a presentation runs (Windows),
            // and stay hidden while "hide for a while" lasts (whichever ends last).
            if tick % 50 == 0 {
                busy = fullscreen_busy();
            }
            if tick % 25 == 0 {
                let want = busy || now_secs() < HIDE_UNTIL.load(Ordering::Relaxed);
                if want != hidden {
                    hidden = want;
                    let _ = if want { w.hide() } else { w.show() };
                }
            }
            let (Ok(cursor), Ok(pos), Ok(scale)) = (w.cursor_position(), w.outer_position(), w.scale_factor()) else {
                continue;
            };
            let lx = (cursor.x - pos.x as f64) / scale;
            let ly = (cursor.y - pos.y as f64) / scale;
            let over = HIT.lock().map(|r| r.iter().any(|r| lx >= r.x && ly >= r.y && lx <= r.x + r.w && ly <= r.y + r.h)).unwrap_or(false);
            if over == ignoring {
                ignoring = !over;
                let _ = w.set_ignore_cursor_events(ignoring);
            }
        }
    });
}

/// A full-screen game, video or presentation is in front (Windows; elsewhere false — on macOS a
/// full-screen app has its own Space, where the pet doesn't appear).
fn fullscreen_busy() -> bool {
    #[cfg(target_os = "windows")]
    {
        use windows_sys::Win32::UI::Shell::{SHQueryUserNotificationState, QUNS_BUSY, QUNS_PRESENTATION_MODE, QUNS_RUNNING_D3D_FULL_SCREEN};
        let mut st = 0;
        let hr = unsafe { SHQueryUserNotificationState(&mut st) };
        hr == 0 && (st == QUNS_BUSY || st == QUNS_RUNNING_D3D_FULL_SCREEN || st == QUNS_PRESENTATION_MODE)
    }
    #[cfg(not(target_os = "windows"))]
    {
        false
    }
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub fn pet_hit_rects(rects: Vec<Rect>) {
    if let Ok(mut h) = HIT.lock() {
        *h = rects;
    }
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PetConfigInput {
    pub enabled: Option<bool>,
    pub top: Option<bool>,
    pub size: Option<f64>,
    pub sticker: Option<bool>,
    pub walk: Option<bool>,
    pub reminders: Option<bool>,
}

#[tauri::command]
pub async fn pet_configure(app: AppHandle, input: PetConfigInput) -> CmdResult<AppInfo> {
    if input.enabled == Some(true) {
        crate::license::require_pro(&app.state::<AppState>()).map_err(to_err)?;
    }
    let cfg = app
        .state::<AppState>()
        .update_config(|c| {
            if let Some(v) = input.enabled {
                c.pet.enabled = v;
            }
            if let Some(v) = input.top {
                c.pet.top = v;
            }
            if let Some(v) = input.size {
                c.pet.size = v.clamp(0.6, 1.6);
            }
            if let Some(v) = input.sticker {
                c.pet.sticker = v;
            }
            if let Some(v) = input.walk {
                c.pet.walk = v;
            }
            if let Some(v) = input.reminders {
                c.pet.reminders = v;
            }
        })
        .map_err(to_err)?;
    if let Some(on) = input.enabled {
        if on {
            open(&app).map_err(to_err)?;
        } else {
            close(&app);
        }
    } else if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.set_always_on_top(cfg.pet.top);
    }
    let _ = tauri::Emitter::emit(&app, "pet-config", ());
    Ok(AppInfo::from_config(&cfg))
}

/// Where the pet window was dragged to (logical px), kept for next time.
#[tauri::command]
pub fn pet_save_position(state: State<'_, AppState>, x: f64, y: f64) -> CmdResult<()> {
    state
        .update_config(|c| {
            c.pet.x = Some(x);
            c.pet.y = Some(y);
        })
        .map(|_| ())
        .map_err(to_err)
}

/// Hide the pet for a while (the window's poller brings it back, unless a full-screen app is on).
#[tauri::command]
pub fn pet_hide_for(app: AppHandle, minutes: u64) {
    HIDE_UNTIL.store(now_secs() + minutes.clamp(1, 24 * 60) * 60, Ordering::Relaxed);
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.hide();
    }
}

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
