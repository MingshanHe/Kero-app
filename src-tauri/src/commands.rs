use crate::config::{Config, GoogleAccount};
use crate::fsutil::{safe_join, write_atomic};
use crate::index::{Index, SearchHit};
use crate::state::AppState;
use crate::vault::{self, DocKind};
use anyhow::{anyhow, Result};
use chrono::Duration;
use serde::Serialize;
use std::path::PathBuf;
use tauri::{AppHandle, Emitter, Manager, State};

pub type CmdResult<T> = Result<T, String>;

pub fn to_err(e: anyhow::Error) -> String {
    format!("{e:#}")
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub data_dir: Option<String>,
    /// Signing in to Google is possible: your own OAuth client or the one built into this build.
    pub has_google_client: bool,
    /// This build has Kero's own Google sign-in (no OAuth client to fill in).
    pub google_builtin: bool,
    /// You filled in your own OAuth client under Settings (new sign-ins use it).
    pub google_own_client: bool,
    pub google_client_id: String,
    pub accounts: Vec<GoogleAccount>,
    pub hidden_calendars: Vec<String>,
    pub ui: serde_json::Value,
    pub ai: crate::config::AiConfig,
    pub radar: crate::config::RadarAiConfig,
    pub github: crate::config::GithubConfig,
    /// GitHub sign-in built into this build: "web" (one tap), "device" (a code to type) or "".
    pub github_builtin: String,
    pub cloud: crate::config::CloudConfig,
    /// Whether this build has its own Dropbox / OneDrive app registration.
    pub cloud_builtin: crate::cloud::BuiltinApps,
    pub widget: crate::config::WidgetConfig,
    pub pet: crate::config::PetConfig,
    pub license: crate::license::LicenseStatus,
    pub update: crate::config::UpdateConfig,
    pub mail: crate::config::MailConfig,
    pub feedback: crate::feedback::FeedbackInfo,
    pub platform: String,
    pub version: String,
}

impl AppInfo {
    pub fn from_config(c: &Config) -> Self {
        Self {
            data_dir: c.data_dir.clone(),
            has_google_client: !crate::google::default_client_id(c).is_empty(),
            google_builtin: crate::google::builtin_client().is_some(),
            google_own_client: crate::google::own_client(c).is_some(),
            google_client_id: c.google_client_id.clone(),
            accounts: c.accounts.clone(),
            hidden_calendars: c.hidden_calendars.clone(),
            ui: c.ui.clone(),
            ai: c.ai.clone(),
            radar: c.radar.clone(),
            github: c.github.clone(),
            github_builtin: crate::github::builtin_login().to_string(),
            cloud: c.cloud.clone(),
            cloud_builtin: crate::cloud::builtin_apps(),
            widget: c.widget.clone(),
            pet: c.pet.clone(),
            license: crate::license::status_of(c),
            update: c.update.clone(),
            mail: c.mail.clone(),
            feedback: crate::feedback::info(),
            platform: std::env::consts::OS.to_string(),
            version: crate::update::current_version().to_string(),
        }
    }
}

/// (Re)open the configured data folder: create the skeleton, rebuild the
/// local index and start watching for synced changes.
pub fn activate_vault(app: &AppHandle) -> Result<()> {
    let st = app.state::<AppState>();
    let _guard = st.activation.lock().unwrap();

    // Stop the old watcher first, without holding any other lock.
    let old = st.watcher.lock().unwrap().take();
    drop(old);

    let Some(root) = st.data_dir() else {
        *st.index.lock().unwrap_or_else(|e| e.into_inner()) = None;
        return Ok(());
    };
    vault::init(&root, &st.config_snapshot().lang())?;
    crate::workbench::allow_folder(app, &root);
    let mut index = Index::open(&st.index_path, &root)?;
    index.full_scan()?;
    *st.index.lock().unwrap_or_else(|e| e.into_inner()) = Some(index);

    let watcher = crate::watcher::start(app.clone(), root)?;
    *st.watcher.lock().unwrap() = Some(watcher);
    let _ = app.emit("vault-ready", ());
    Ok(())
}

// ---------------------------------------------------------------- settings

#[tauri::command]
pub fn get_app_info(state: State<'_, AppState>) -> AppInfo {
    AppInfo::from_config(&state.config_snapshot())
}

#[tauri::command]
pub async fn set_data_dir(app: AppHandle, path: String) -> CmdResult<AppInfo> {
    let dir = PathBuf::from(&path);
    if !dir.is_dir() {
        return Err(format!("文件夹不存在：{path}"));
    }
    let cfg = {
        let st = app.state::<AppState>();
        st.update_config(|c| c.data_dir = Some(path.clone())).map_err(to_err)?
    };
    let app2 = app.clone();
    tauri::async_runtime::spawn_blocking(move || activate_vault(&app2))
        .await
        .map_err(|e| e.to_string())?
        .map_err(to_err)?;
    Ok(AppInfo::from_config(&cfg))
}

#[tauri::command(async)]
pub fn set_google_client(state: State<'_, AppState>, client_id: String, client_secret: String) -> CmdResult<AppInfo> {
    // Accounts keep working with the client they signed in with: remember the
    // old default client (and its secret) for them before replacing it.
    let old = state.config_snapshot();
    let (old_id, old_secret) = (old.google_client_id.trim().to_string(), old.google_client_secret.trim().to_string());
    let new_id = client_id.trim().to_string();
    let keep_old = !old_id.is_empty() && !old_secret.is_empty() && old_id != new_id;
    if keep_old {
        crate::google::remember_client_secret(&old_id, &old_secret).map_err(to_err)?;
    }
    let cfg = state
        .update_config(|c| {
            if keep_old {
                for a in c.accounts.iter_mut().filter(|a| a.client_id.is_empty() || a.client_id == old_id) {
                    a.client_id = old_id.clone();
                }
            }
            c.google_client_id = new_id.clone();
            // An empty secret field means "keep the current secret" for the same client.
            if !client_secret.trim().is_empty() || old_id != new_id {
                c.google_client_secret = client_secret.trim().to_string();
            }
        })
        .map_err(to_err)?;
    state.tokens.lock().unwrap().clear();
    Ok(AppInfo::from_config(&cfg))
}

#[tauri::command(async)]
pub fn set_ui_prefs(app: AppHandle, state: State<'_, AppState>, prefs: serde_json::Value) -> CmdResult<AppInfo> {
    let cfg = state.update_config(|c| c.ui = prefs).map_err(to_err)?;
    // The desktop overview follows the app's theme and language.
    let _ = app.emit_to("widget", "widget-config", ());
    // The pet module may have been turned on or off.
    #[cfg(desktop)]
    crate::pet::apply_module(&app);
    Ok(AppInfo::from_config(&cfg))
}

#[tauri::command(async)]
pub fn set_calendar_hidden(state: State<'_, AppState>, key: String, hidden: bool) -> CmdResult<AppInfo> {
    let cfg = state
        .update_config(|c| {
            c.hidden_calendars.retain(|k| k != &key);
            if hidden {
                c.hidden_calendars.push(key.clone());
            }
        })
        .map_err(to_err)?;
    Ok(AppInfo::from_config(&cfg))
}

// ---------------------------------------------------------------- journal

fn read_opt(path: &std::path::Path) -> Result<Option<String>> {
    match std::fs::read_to_string(path) {
        Ok(s) => Ok(Some(s)),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(e) => Err(anyhow!("读取失败 {}: {e}", path.display())),
    }
}

#[tauri::command(async)]
pub fn journal_read(state: State<'_, AppState>, date: String) -> CmdResult<Option<String>> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let d = vault::parse_date(&date)?;
        read_opt(&vault::journal_path(&root, d))
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn journal_write(state: State<'_, AppState>, date: String, content: String) -> CmdResult<()> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let d = vault::parse_date(&date)?;
        write_atomic(&vault::journal_path(&root, d), content.as_bytes())
    })()
    .map_err(to_err)
}

/// Dates ("YYYY-MM-DD") in the given month ("YYYY-MM") that have a journal file.
#[tauri::command(async)]
pub fn journal_month(state: State<'_, AppState>, month: String) -> CmdResult<Vec<String>> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let (y, m) = month.split_once('-').ok_or_else(|| anyhow!("月份格式错误：{month}"))?;
        let dir = root.join(vault::JOURNAL_DIR).join(y).join(m);
        let mut out = Vec::new();
        if let Ok(rd) = std::fs::read_dir(&dir) {
            for entry in rd.flatten() {
                let name = entry.file_name().to_string_lossy().to_string();
                if let Some(stem) = name.strip_suffix(".md") {
                    if stem.len() == 10 && stem.starts_with(&month) && vault::parse_date(stem).is_ok() {
                        out.push(stem.to_string());
                    }
                }
            }
        }
        out.sort();
        Ok(out)
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn journal_template(state: State<'_, AppState>, date: String, lang: Option<String>) -> CmdResult<String> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let lang = lang.unwrap_or_else(|| state.config_snapshot().lang());
        let d = vault::parse_date(&date)?;
        let tpl = vault::read_template(&root, "daily", &lang);
        Ok(vault::render(
            &tpl,
            &[
                ("date", d.format("%Y-%m-%d").to_string()),
                ("weekday", vault::weekday_name(d, &lang).to_string()),
            ],
        ))
    })()
    .map_err(to_err)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DayDoc {
    pub date: String,
    pub content: String,
}

/// All existing journal entries between start and end (inclusive, max 62 days).
#[tauri::command(async)]
pub fn journal_range(state: State<'_, AppState>, start: String, end: String) -> CmdResult<Vec<DayDoc>> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let s = vault::parse_date(&start)?;
        let e = vault::parse_date(&end)?;
        if e < s || (e - s).num_days() > 62 {
            return Err(anyhow!("日期范围无效"));
        }
        let mut out = Vec::new();
        let mut d = s;
        while d <= e {
            if let Some(content) = read_opt(&vault::journal_path(&root, d))? {
                out.push(DayDoc {
                    date: d.format("%Y-%m-%d").to_string(),
                    content,
                });
            }
            d += Duration::days(1);
        }
        Ok(out)
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn weekly_read(state: State<'_, AppState>, key: String) -> CmdResult<Option<String>> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let (y, w) = vault::parse_week(&key)?;
        read_opt(&vault::weekly_path(&root, y, w))
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn weekly_write(state: State<'_, AppState>, key: String, content: String) -> CmdResult<()> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let (y, w) = vault::parse_week(&key)?;
        write_atomic(&vault::weekly_path(&root, y, w), content.as_bytes())
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn weekly_template(state: State<'_, AppState>, key: String, lang: Option<String>) -> CmdResult<String> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let lang = lang.unwrap_or_else(|| state.config_snapshot().lang());
        let (y, w) = vault::parse_week(&key)?;
        let (s, e) = vault::week_bounds(y, w);
        let tpl = vault::read_template(&root, "weekly", &lang);
        Ok(vault::render(
            &tpl,
            &[
                ("week", key.clone()),
                ("start", s.format("%Y-%m-%d").to_string()),
                ("end", e.format("%Y-%m-%d").to_string()),
            ],
        ))
    })()
    .map_err(to_err)
}

// ---------------------------------------------------------------- templates

fn check_kind(kind: &str) -> Result<()> {
    if kind == "daily" || kind == "weekly" {
        Ok(())
    } else {
        Err(anyhow!("未知模板：{kind}"))
    }
}

/// Raw template text (with {{placeholders}}) for "daily" or "weekly".
#[tauri::command(async)]
pub fn template_read(state: State<'_, AppState>, kind: String) -> CmdResult<String> {
    (|| -> Result<_> {
        check_kind(&kind)?;
        let root = state.require_root()?;
        Ok(vault::read_template(&root, &kind, &state.config_snapshot().lang()))
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn template_write(state: State<'_, AppState>, kind: String, content: String) -> CmdResult<()> {
    (|| -> Result<_> {
        check_kind(&kind)?;
        let root = state.require_root()?;
        write_atomic(
            &root.join(vault::TEMPLATES_DIR).join(vault::template_file(&kind)),
            content.as_bytes(),
        )
    })()
    .map_err(to_err)
}

#[tauri::command(async)]
pub fn template_default(kind: String, lang: String) -> CmdResult<String> {
    check_kind(&kind).map_err(to_err)?;
    Ok(vault::default_template(&kind, &lang).to_string())
}

/// Write a text file to a path the user picked in a save dialog.
#[tauri::command(async)]
pub fn save_text_file(path: String, content: String) -> CmdResult<()> {
    std::fs::write(&path, content).map_err(|e| format!("保存失败：{e}"))
}

/// Save an image made in the web view (a pet photo) where the user chose; `data` is base64.
#[tauri::command(async)]
pub fn save_base64_file(path: String, data: String) -> CmdResult<()> {
    use base64::Engine;
    let bytes = base64::engine::general_purpose::STANDARD.decode(data.trim()).map_err(|e| format!("保存失败：{e}"))?;
    std::fs::write(&path, bytes).map_err(|e| format!("保存失败：{e}"))
}

// ---------------------------------------------------------------- search

/// Searches wait for the index on a blocking thread, not on one of the few async workers (while
/// the watcher re-indexes a big batch, waiting there used to stall every other command).
#[tauri::command]
pub async fn search(app: AppHandle, query: String) -> CmdResult<Vec<SearchHit>> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let guard = state.index.lock().unwrap_or_else(|e| e.into_inner());
        match guard.as_ref() {
            Some(index) => index.search(&query, 40).map_err(to_err),
            None => Ok(vec![]),
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

// ---------------------------------------------------------------- sync conflicts

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ConflictFile {
    pub rel: String,
    pub date: String,
}

#[tauri::command(async)]
pub fn list_conflicts(state: State<'_, AppState>) -> CmdResult<Vec<ConflictFile>> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let base = root.join(vault::JOURNAL_DIR);
        let mut out = Vec::new();
        for entry in walkdir::WalkDir::new(&base).into_iter().filter_map(|e| e.ok()) {
            if !entry.file_type().is_file() {
                continue;
            }
            if let Some(rel) = crate::fsutil::rel_string(&root, entry.path()) {
                if let Some(DocKind::JournalConflict(date)) = vault::classify(&rel) {
                    out.push(ConflictFile { rel, date });
                }
            }
        }
        out.sort_by(|a, b| a.rel.cmp(&b.rel));
        Ok(out)
    })()
    .map_err(to_err)
}

fn conflict_path(root: &std::path::Path, rel: &str) -> Result<(PathBuf, String)> {
    match vault::classify(rel) {
        Some(DocKind::JournalConflict(date)) => Ok((safe_join(root, rel)?, date)),
        _ => Err(anyhow!("不是冲突副本：{rel}")),
    }
}

#[tauri::command(async)]
pub fn read_conflict(state: State<'_, AppState>, rel: String) -> CmdResult<String> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let (path, _) = conflict_path(&root, &rel)?;
        Ok(std::fs::read_to_string(path)?)
    })()
    .map_err(to_err)
}

/// action = "append": append the copy's content to the main entry, then remove the copy.
/// action = "discard": just remove the copy.
#[tauri::command(async)]
pub fn resolve_conflict(state: State<'_, AppState>, rel: String, action: String) -> CmdResult<()> {
    (|| -> Result<_> {
        let root = state.require_root()?;
        let (path, date) = conflict_path(&root, &rel)?;
        if action == "append" {
            let extra = std::fs::read_to_string(&path)?;
            let main_path = vault::journal_path(&root, vault::parse_date(&date)?);
            let current = read_opt(&main_path)?.unwrap_or_default();
            let file_name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            let merged = format!(
                "{}\n\n---\n\n> 以下内容来自同步冲突副本：{}\n\n{}",
                current.trim_end(),
                file_name,
                extra.trim()
            );
            write_atomic(&main_path, merged.as_bytes())?;
        } else if action != "discard" {
            return Err(anyhow!("未知操作：{action}"));
        }
        std::fs::remove_file(&path)?;
        Ok(())
    })()
    .map_err(to_err)
}

/// Open the system print dialog for this window. Needed on macOS, where WKWebView ignores
/// `window.print()`; the dialog's "Save as PDF" writes the exported report.
#[cfg(desktop)]
#[tauri::command]
pub fn print_page(window: tauri::WebviewWindow) -> CmdResult<()> {
    window.print().map_err(|e| e.to_string())
}
