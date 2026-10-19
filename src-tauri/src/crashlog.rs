//! Crash tracking and a small log file, so problems can be reported.
//!
//! - `kero.log` in the app's log folder: key events and errors (no note,
//!   mail or chat contents), rotated at 1 MB.
//! - A panic hook writes `crash-<id>.txt` with the message, location and a
//!   backtrace.
//! - A `running` marker detects sessions that ended without a clean exit
//!   (killed, aborted, web view crash…). The next start reports it once, with
//!   a short tracking id the user can quote in a bug report.

use serde::{Deserialize, Serialize};
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::{AppHandle, Manager};

static DIR: OnceLock<PathBuf> = OnceLock::new();
static PENDING: Mutex<Option<CrashReport>> = Mutex::new(None);
static WRITE: Mutex<()> = Mutex::new(());
const MAX_LOG: u64 = 1024 * 1024;

#[macro_export]
macro_rules! klog {
    ($($t:tt)*) => { $crate::crashlog::write("WARN", &format!($($t)*)) };
}

#[macro_export]
macro_rules! kinfo {
    ($($t:tt)*) => { $crate::crashlog::write("INFO", &format!($($t)*)) };
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct CrashReport {
    /// Short tracking id, e.g. "K-20261011-2215-3fa9".
    pub id: String,
    /// "panic" (Kero hit an internal error) | "exit" (ended unexpectedly)
    pub kind: String,
    pub at: String,
    pub version: String,
    /// One line for the notice.
    pub summary: String,
    /// Full text (crash file contents).
    pub details: String,
}

#[derive(Serialize, Deserialize)]
struct Marker {
    pid: u32,
    started: String,
    version: String,
}

pub fn dir() -> Option<&'static Path> {
    DIR.get().map(PathBuf::as_path)
}

fn now() -> String {
    chrono::Local::now().to_rfc3339_opts(chrono::SecondsFormat::Secs, false)
}

fn new_id() -> String {
    let r: u16 = rand::random();
    format!("K-{}-{r:04x}", chrono::Local::now().format("%Y%m%d-%H%M"))
}

fn version() -> String {
    format!(
        "{}{}",
        crate::update::current_version(),
        if crate::license::beta_mode() { " (beta)" } else { "" }
    )
}

/// Append a line to kero.log (safe to call from any thread, never panics).
pub fn write(level: &str, msg: &str) {
    let Some(dir) = dir() else {
        eprintln!("[kero] {level} {msg}");
        return;
    };
    let _g = WRITE.lock().unwrap_or_else(|e| e.into_inner());
    let path = dir.join("kero.log");
    if fs::metadata(&path).map(|m| m.len() > MAX_LOG).unwrap_or(false) {
        let _ = fs::rename(&path, dir.join("kero.1.log"));
    }
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(&path) {
        let one_line = msg.replace('\n', " ⏎ ");
        let _ = writeln!(f, "{} [{level}] {one_line}", now());
    }
}

fn header() -> String {
    format!(
        "Kero {}\nOS: {} {}\nTime: {}\n",
        version(),
        std::env::consts::OS,
        std::env::consts::ARCH,
        now()
    )
}

/// Call first thing in `setup`.
pub fn init(app: &AppHandle) {
    let _ = STARTED.get_or_init(std::time::Instant::now);
    let dir = app
        .path()
        .app_log_dir()
        .unwrap_or_else(|_| std::env::temp_dir().join("Kero"));
    let _ = fs::create_dir_all(&dir);
    let _ = DIR.set(dir.clone());

    // Did the last session end without a clean exit?
    let marker = dir.join("running.json");
    if let Ok(text) = fs::read_to_string(&marker) {
        let started = serde_json::from_str::<Marker>(&text).ok();
        let since = started
            .as_ref()
            .and_then(|m| chrono::DateTime::parse_from_rfc3339(&m.started).ok())
            .map(|d| d.timestamp())
            .unwrap_or(0);
        // A crash file written during that session explains it.
        let newest = latest_crash_file(&dir).filter(|(_, t)| *t >= since);
        let report = match newest {
            Some((path, _)) => {
                let details = fs::read_to_string(&path).unwrap_or_default();
                let id = path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .map(|s| s.trim_start_matches("crash-").to_string())
                    .unwrap_or_else(new_id);
                let summary = details
                    .lines()
                    .find(|l| l.starts_with("Message: "))
                    .map(|l| l.trim_start_matches("Message: ").to_string())
                    .unwrap_or_default();
                CrashReport { id, kind: "panic".into(), at: now(), version: version(), summary, details }
            }
            None => {
                let id = new_id();
                let details = format!(
                    "{}Kind: unexpected exit (no internal error was recorded)\nSession started: {}\nPrevious version: {}\n",
                    header(),
                    started.as_ref().map(|m| m.started.as_str()).unwrap_or("?"),
                    started.as_ref().map(|m| m.version.as_str()).unwrap_or("?"),
                );
                let _ = fs::write(dir.join(format!("crash-{id}.txt")), &details);
                CrashReport { id, kind: "exit".into(), at: now(), version: version(), summary: String::new(), details }
            }
        };
        write("ERROR", &format!("previous session ended unexpectedly ({}, {})", report.kind, report.id));
        *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = Some(report);
    }
    let m = Marker { pid: std::process::id(), started: now(), version: version() };
    let _ = fs::write(&marker, serde_json::to_string(&m).unwrap_or_default());
    prune(&dir);
    install_panic_hook();
    write("INFO", &format!("Kero {} started on {} {}", version(), std::env::consts::OS, std::env::consts::ARCH));
}

/// Call on a clean exit.
pub fn clean_exit() {
    if let Some(dir) = dir() {
        write("INFO", "Kero exited normally");
        let _ = fs::remove_file(dir.join("running.json"));
    }
}

fn latest_crash_file(dir: &Path) -> Option<(PathBuf, i64)> {
    fs::read_dir(dir)
        .ok()?
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with("crash-"))
        .filter_map(|e| {
            let t = e.metadata().ok()?.modified().ok()?;
            let secs = t.duration_since(std::time::UNIX_EPOCH).ok()?.as_secs() as i64;
            Some((e.path(), secs))
        })
        .max_by_key(|(_, t)| *t)
}

/// Keep the 20 newest crash files.
fn prune(dir: &Path) {
    let Ok(rd) = fs::read_dir(dir) else { return };
    let mut files: Vec<_> = rd
        .flatten()
        .filter(|e| e.file_name().to_string_lossy().starts_with("crash-"))
        .filter_map(|e| Some((e.metadata().ok()?.modified().ok()?, e.path())))
        .collect();
    files.sort_by(|a, b| b.0.cmp(&a.0));
    for (_, p) in files.into_iter().skip(20) {
        let _ = fs::remove_file(p);
    }
}

fn install_panic_hook() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(Box::new(move |info| {
        let msg = if let Some(s) = info.payload().downcast_ref::<&str>() {
            s.to_string()
        } else if let Some(s) = info.payload().downcast_ref::<String>() {
            s.clone()
        } else {
            "unknown panic".to_string()
        };
        let location = info
            .location()
            .map(|l| format!("{}:{}", l.file(), l.line()))
            .unwrap_or_default();
        let thread = std::thread::current().name().unwrap_or("unnamed").to_string();
        let id = new_id();
        let text = format!(
            "{}Kind: internal error (panic)\nMessage: {msg}\nLocation: {location}\nThread: {thread}\n\nBacktrace:\n{}\n",
            header(),
            std::backtrace::Backtrace::force_capture()
        );
        if let Some(dir) = dir() {
            let _ = fs::write(dir.join(format!("crash-{id}.txt")), &text);
        }
        write("PANIC", &format!("{id} {msg} at {location} (thread {thread})"));
        previous(info);
    }));
}

/// Last lines of kero.log.
fn log_tail(lines: usize) -> String {
    let Some(dir) = dir() else { return String::new() };
    let text = fs::read_to_string(dir.join("kero.log")).unwrap_or_default();
    let all: Vec<&str> = text.lines().collect();
    all[all.len().saturating_sub(lines)..].join("\n")
}

// ---------------------------------------------------------------- commands

/// A crash from the previous session that hasn't been shown yet.
#[tauri::command]
pub fn diag_pending_crash() -> Option<CrashReport> {
    PENDING.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

#[tauri::command]
pub fn diag_ack_crash() {
    *PENDING.lock().unwrap_or_else(|e| e.into_inner()) = None;
}

/// Text for a bug report: environment, the crash (if any) and recent log lines.
#[tauri::command(async)]
pub fn diag_report(crash_id: Option<String>) -> String {
    let mut out = header();
    if let (Some(id), Some(dir)) = (crash_id.as_deref(), dir()) {
        if let Ok(text) = fs::read_to_string(dir.join(format!("crash-{id}.txt"))) {
            out.push_str(&format!("\n--- crash {id} ---\n"));
            // Keep reports readable: the top of the backtrace is what matters.
            out.push_str(&text.lines().take(60).collect::<Vec<_>>().join("\n"));
            out.push('\n');
        }
    }
    out.push_str("\n--- recent log ---\n");
    out.push_str(&log_tail(80));
    out
}

#[tauri::command]
pub fn diag_log_dir() -> String {
    dir().map(|d| d.display().to_string()).unwrap_or_default()
}

static STARTED: std::sync::OnceLock<std::time::Instant> = std::sync::OnceLock::new();

/// Milliseconds since Kero started. A main page that loads long after start-up was reloaded,
/// usually because the system ended the web view's process (out of memory); the page logs that.
#[tauri::command]
pub fn diag_uptime() -> u64 {
    STARTED.get_or_init(std::time::Instant::now).elapsed().as_millis() as u64
}

/// Errors from the web views (JS exceptions, failed renders).
#[tauri::command]
pub fn diag_log(level: String, message: String) {
    let level = match level.as_str() {
        "error" => "JS-ERROR",
        "warn" => "JS-WARN",
        _ => "JS",
    };
    let msg: String = message.chars().take(2000).collect();
    write(level, &msg);
}
