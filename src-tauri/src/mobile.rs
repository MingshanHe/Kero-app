//! iPhone only: the data folder inside the app, local notifications for reminders,
//! the snapshot the home-screen widgets read, and what was tapped on them.

use crate::commands::{to_err, CmdResult};
use crate::state::AppState;
use anyhow::{Context, Result};
use serde::{Deserialize, Serialize};
use tauri::plugin::PermissionState;
use tauri::{AppHandle, Manager};
use tauri_plugin_notification::{NotificationExt, Schedule, ScheduleInterval};

/// iOS can keep this many pending notifications per app; later ones are dropped.
pub const MAX_PENDING: usize = 64;

/// The data folder is always "Documents/Kero Data" in the app's own container.
/// The container path changes when the app is reinstalled or updated, so it is
/// set again at every launch (before the folder is opened).
pub fn init(app: &AppHandle) {
    if let Err(e) = set_default_data_dir(app) {
        crate::klog!("iPhone data folder: {e:#}");
    }
}

fn set_default_data_dir(app: &AppHandle) -> Result<()> {
    let docs = app.path().document_dir().context("no Documents folder")?;
    let dir = docs.join("Kero Data");
    std::fs::create_dir_all(&dir)?;
    let path = dir.display().to_string();
    let st = app.state::<AppState>();
    if st.config_snapshot().data_dir.as_deref() != Some(path.as_str()) {
        st.update_config(|c| c.data_dir = Some(path.clone()))?;
    }
    Ok(())
}

// ---------------------------------------------------------------- reminders

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Weekly {
    /// 1 = Sunday … 7 = Saturday (Apple's calendar numbering).
    pub weekday: u8,
    pub hour: u8,
    pub minute: u8,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    pub id: i32,
    pub title: String,
    pub body: String,
    /// Fire once at this time (Unix milliseconds) …
    pub at_ms: Option<i64>,
    /// … or every week at this weekday / time.
    pub weekly: Option<Weekly>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScheduleReport {
    pub scheduled: usize,
    pub permission: String,
}

fn permission_name(p: PermissionState) -> String {
    match p {
        PermissionState::Granted => "granted",
        PermissionState::Denied => "denied",
        _ => "prompt",
    }
    .to_string()
}

/// Notification permission: "granted", "denied" or "prompt" (not asked yet).
/// With `request`, ask the user when it hasn't been decided.
#[tauri::command(async)]
pub fn mobile_notify_permission(app: AppHandle, request: bool) -> CmdResult<String> {
    let n = app.notification();
    let state = n.permission_state().map_err(|e| e.to_string())?;
    if request && !matches!(state, PermissionState::Granted | PermissionState::Denied) {
        return n.request_permission().map(permission_name).map_err(|e| e.to_string());
    }
    Ok(permission_name(state))
}

/// Replace every pending Kero notification with `items` (already sorted, soonest
/// first; the app works out what to remind about). Returns how many were set.
#[tauri::command(async)]
pub fn mobile_schedule(app: AppHandle, items: Vec<Reminder>) -> CmdResult<ScheduleReport> {
    let n = app.notification();
    let permission = n.permission_state().map(permission_name).unwrap_or_else(|_| "prompt".into());
    if permission != "granted" {
        return Ok(ScheduleReport { scheduled: 0, permission });
    }
    let _ = n.cancel_all();
    let now = time::OffsetDateTime::now_utc();
    let mut scheduled = 0;
    for r in items {
        if scheduled >= MAX_PENDING {
            break;
        }
        let schedule = if let Some(w) = &r.weekly {
            Schedule::Interval {
                interval: ScheduleInterval {
                    year: None,
                    month: None,
                    day: None,
                    weekday: Some(w.weekday),
                    hour: Some(w.hour),
                    minute: Some(w.minute),
                    second: Some(0),
                },
                allow_while_idle: true,
            }
        } else if let Some(ms) = r.at_ms {
            let Ok(at) = time::OffsetDateTime::from_unix_timestamp(ms.div_euclid(1000)) else { continue };
            if at <= now {
                continue;
            }
            Schedule::At { date: at, repeating: false, allow_while_idle: true }
        } else {
            continue;
        };
        match n.builder().id(r.id).title(&r.title).body(&r.body).schedule(schedule).show() {
            Ok(()) => scheduled += 1,
            Err(e) => crate::klog!("reminder {}: {e}", r.id),
        }
    }
    Ok(ScheduleReport { scheduled, permission })
}

/// When this install expires (Unix ms; 0 = no limit known). Apps installed from
/// Xcode with a free Apple ID stop opening after 7 days and must be reinstalled.
#[tauri::command]
pub fn mobile_install_expiry() -> f64 {
    crate::ios_bridge::profile_expiry() * 1000.0
}

/// Started with KERO_SAMPLE_DATA=1 (CI screenshots in the simulator): show the sample data.
#[tauri::command]
pub fn mobile_launch_sample() -> bool {
    std::env::var("KERO_SAMPLE_DATA").map(|v| v == "1").unwrap_or(false)
}

// ---------------------------------------------------------------- widget

/// Save what the home-screen widget shows (JSON from the app). The widget
/// extension reads it from the shared App Group folder.
#[tauri::command(async)]
pub fn mobile_widget(app: AppHandle, snapshot: String) -> CmdResult<()> {
    (|| -> Result<()> {
        serde_json::from_str::<serde_json::Value>(&snapshot).context("bad widget data")?;
        // Kept in the app's own folder too, so the app can show when it was last updated.
        let dir = app.path().app_local_data_dir()?;
        std::fs::create_dir_all(&dir)?;
        std::fs::write(dir.join("widget.json"), &snapshot)?;
        crate::ios_bridge::widget_update(&snapshot);
        Ok(())
    })()
    .map_err(to_err)
}

/// One tap on a widget's button, as the widget wrote it down (gen/apple/KeroWidget/KeroActions.swift).
#[derive(Serialize, Deserialize)]
pub struct WidgetAction {
    #[serde(default)]
    pub id: String,
    /// "feed" | "wash" | "play" | "pat" (the pet), "done" (a due item).
    pub kind: String,
    /// When it was tapped (Unix milliseconds).
    #[serde(default)]
    pub at: f64,
    /// "done": the due item's key.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
}

/// What was tapped on the widgets since the app last asked; asking empties the list. The
/// widgets cannot run the app's rules, so the app applies each tap itself
/// (src/mobile/widgets/actions.ts) and then sends the widgets a fresh snapshot.
#[tauri::command(async)]
pub fn mobile_widget_actions() -> CmdResult<Vec<WidgetAction>> {
    let mut out = Vec::new();
    for text in crate::ios_bridge::widget_take_actions() {
        // A list that cannot be read is dropped: better no tap than a wrong one.
        let Ok(list) = serde_json::from_str::<Vec<serde_json::Value>>(&text) else { continue };
        out.extend(list.into_iter().filter_map(|v| serde_json::from_value::<WidgetAction>(v).ok()));
    }
    Ok(out)
}
