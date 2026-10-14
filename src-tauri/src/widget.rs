//! Desktop overview: a translucent, frameless window with Kero panels that
//! sits on the desktop (below normal windows), plus the menu-bar / tray icon
//! that keeps Kero running while the main window is closed.

use crate::commands::{to_err, AppInfo, CmdResult};
use crate::config::WidgetConfig;
use crate::state::AppState;
use anyhow::Result;
use serde::Deserialize;
use serde_json::Value;
use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
use tauri::window::{Effect, EffectState, EffectsBuilder};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

pub const LABEL: &str = "widget";
const TRAY_ID: &str = "kero";

// ---------------------------------------------------------------- window

fn effect_for(cfg: &WidgetConfig) -> Option<Effect> {
    if cfg.effect == "none" {
        return None;
    }
    #[cfg(target_os = "macos")]
    {
        Some(Effect::Popover)
    }
    #[cfg(target_os = "windows")]
    {
        // Acrylic makes dragging/resizing very slow on Windows 10/11 (the app
        // looks frozen), so the default blur uses Mica; Acrylic only on request.
        Some(if cfg.effect == "acrylic" { Effect::Acrylic } else { Effect::Mica })
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        None
    }
}

fn apply_effect(w: &WebviewWindow, cfg: &WidgetConfig) {
    match effect_for(cfg) {
        Some(e) => {
            let _ = w.set_effects(EffectsBuilder::new().effect(e).state(EffectState::Active).radius(14.0).build());
        }
        None => {
            let _ = w.set_effects(None::<tauri::utils::config::WindowEffectsConfig>);
        }
    }
}

/// Window level: on the desktop (below every normal window), normal, or
/// floating above everything.
fn apply_level(w: &WebviewWindow, cfg: &WidgetConfig) {
    #[cfg(target_os = "macos")]
    {
        let win = w.clone();
        let level = cfg.level.clone();
        let all_spaces = cfg.all_spaces;
        let _ = w.run_on_main_thread(move || mac::set_level(&win, &level, all_spaces));
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = w.set_always_on_top(cfg.level == "top");
        let _ = w.set_always_on_bottom(cfg.level == "bottom");
        let _ = w.set_visible_on_all_workspaces(cfg.all_spaces);
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2::msg_send;
    use objc2::runtime::AnyObject;

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowLevelForKey(key: i32) -> i32;
    }
    const DESKTOP_ICON_LEVEL_KEY: i32 = 18;
    const NS_NORMAL_LEVEL: isize = 0;
    const NS_FLOATING_LEVEL: isize = 3;
    const CAN_JOIN_ALL_SPACES: usize = 1 << 0;
    const STATIONARY: usize = 1 << 4;
    const IGNORES_CYCLE: usize = 1 << 6;

    pub fn set_level(w: &tauri::WebviewWindow, level: &str, all_spaces: bool) {
        let Ok(ptr) = w.ns_window() else { return };
        let obj = ptr as *mut AnyObject;
        if obj.is_null() {
            return;
        }
        unsafe {
            let (lvl, mut behavior) = match level {
                // Just above the desktop icons: under every app window, still clickable,
                // and left in place by "Show Desktop" and Mission Control.
                "bottom" => (CGWindowLevelForKey(DESKTOP_ICON_LEVEL_KEY) as isize + 1, STATIONARY | IGNORES_CYCLE),
                "top" => (NS_FLOATING_LEVEL, IGNORES_CYCLE),
                _ => (NS_NORMAL_LEVEL, 0),
            };
            if all_spaces {
                behavior |= CAN_JOIN_ALL_SPACES;
            }
            let _: () = msg_send![obj, setLevel: lvl];
            let _: () = msg_send![obj, setCollectionBehavior: behavior];
        }
    }
}

/// Keep a saved position only if it is still on one of the screens.
fn on_screen(app: &AppHandle, x: f64, y: f64) -> bool {
    let Ok(monitors) = app.available_monitors() else { return true };
    monitors.iter().any(|m| {
        let s = m.scale_factor();
        let p = m.position().to_logical::<f64>(s);
        let z = m.size().to_logical::<f64>(s);
        x >= p.x - 40.0 && y >= p.y - 10.0 && x < p.x + z.width - 80.0 && y < p.y + z.height - 60.0
    })
}

pub fn open(app: &AppHandle) -> Result<()> {
    if crate::license::status_of(&app.state::<AppState>().config_snapshot()).locked {
        anyhow::bail!("license required");
    }
    let cfg = app.state::<AppState>().config_snapshot().widget;
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.show();
        apply_level(&w, &cfg);
        return Ok(());
    }
    let mut b = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("widget.html".into()))
        .title("Kero")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .skip_taskbar(true)
        .resizable(true)
        .focused(false)
        .min_inner_size(340.0, 240.0)
        .inner_size(cfg.width.unwrap_or(760.0), cfg.height.unwrap_or(540.0));
    b = match (cfg.x, cfg.y) {
        (Some(x), Some(y)) if on_screen(app, x, y) => b.position(x, y),
        _ => b.center(),
    };
    if let Some(e) = effect_for(&cfg) {
        b = b.effects(EffectsBuilder::new().effect(e).state(EffectState::Active).radius(14.0).build());
    }
    #[cfg(not(target_os = "macos"))]
    {
        b = b.always_on_top(cfg.level == "top").always_on_bottom(cfg.level == "bottom");
    }
    let w = b.build()?;
    apply_level(&w, &cfg);
    Ok(())
}

pub fn close(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.destroy();
    }
}

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Keep running in the menu bar / tray while the overview is on.
pub fn keep_in_background(app: &AppHandle) -> bool {
    app.state::<AppState>().config_snapshot().widget.enabled
}

// ---------------------------------------------------------------- tray

fn tray_text(lang: &str) -> [&'static str; 6] {
    match lang {
        "en" => ["Open Kero", "Show / hide overview", "Edit overview layout", "Sync now", "Quit Kero", "Kero"],
        "ja" => ["Kero を開く", "デスクトップ概要を表示 / 非表示", "概要のレイアウトを編集", "今すぐ同期", "Kero を終了", "Kero"],
        "ko" => ["Kero 열기", "데스크톱 개요 표시 / 숨기기", "개요 레이아웃 편집", "지금 동기화", "Kero 종료", "Kero"],
        _ => ["打开 Kero", "显示 / 隐藏桌面总览", "编辑总览布局", "立即同步", "退出 Kero", "Kero"],
    }
}

/// Attach the menu to the tray icon declared in tauri.conf.json.
pub fn setup_tray(app: &AppHandle) -> Result<()> {
    let Some(tray) = app.tray_by_id(TRAY_ID) else { return Ok(()) };
    let cfg = app.state::<AppState>().config_snapshot();
    let [l_open, l_toggle, l_edit, l_sync, l_quit, tip] = tray_text(&cfg.lang());
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "kero-open", l_open, true, None::<&str>)?,
            &MenuItem::with_id(app, "kero-widget", l_toggle, true, None::<&str>)?,
            &MenuItem::with_id(app, "kero-edit", l_edit, true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(
                app,
                "kero-capture",
                match cfg.lang().as_str() {
                    "en" => "Capture an idea…",
                    "ja" => "アイデアをメモ…",
                    "ko" => "아이디어 메모…",
                    _ => "记录灵感…",
                },
                true,
                None::<&str>,
            )?,
            &MenuItem::with_id(app, "kero-sync", l_sync, true, None::<&str>)?,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "kero-quit", l_quit, true, None::<&str>)?,
        ],
    )?;
    tray.set_menu(Some(menu))?;
    let _ = tray.set_tooltip(Some(tip));
    let _ = tray.set_visible(cfg.widget.enabled);
    app.on_menu_event(|app, event| match event.id().as_ref() {
        "kero-open" => show_main(app),
        "kero-capture" => crate::workbench::quick_capture(app),
        "kero-widget" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if app.get_webview_window(LABEL).map(|w| w.is_visible().unwrap_or(false)).unwrap_or(false) {
                    if let Some(w) = app.get_webview_window(LABEL) {
                        let _ = w.hide();
                    }
                } else if let Err(e) = open(&app) {
                    crate::klog!("cannot open overview: {e:#}");
                }
            });
        }
        "kero-edit" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                if open(&app).is_ok() {
                    let _ = app.emit_to(LABEL, "widget-edit", true);
                }
            });
        }
        "kero-sync" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let _ = crate::sync::sync_now(app).await;
            });
        }
        "kero-quit" => app.exit(0),
        _ => {}
    });
    Ok(())
}

fn refresh_tray(app: &AppHandle, enabled: bool) {
    if let Some(tray) = app.tray_by_id(TRAY_ID) {
        let _ = tray.set_visible(enabled);
    }
}

/// Called once at start-up.
pub fn init(app: &AppHandle) {
    if let Err(e) = setup_tray(app) {
        crate::klog!("tray setup failed: {e:#}");
    }
    if keep_in_background(app) && crate::license::status_of(&app.state::<AppState>().config_snapshot()).pro {
        if let Err(e) = open(app) {
            crate::klog!("cannot open overview: {e:#}");
        }
    }
}

// ---------------------------------------------------------------- commands

#[tauri::command]
pub async fn widget_set_enabled(app: AppHandle, enabled: bool) -> CmdResult<AppInfo> {
    if enabled {
        crate::license::require_pro(&app.state::<AppState>()).map_err(to_err)?;
    }
    let cfg = app
        .state::<AppState>()
        .update_config(|c| c.widget.enabled = enabled)
        .map_err(to_err)?;
    refresh_tray(&app, enabled);
    if enabled {
        open(&app).map_err(to_err)?;
    } else {
        close(&app);
    }
    Ok(AppInfo::from_config(&cfg))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WidgetStyleInput {
    pub level: String,
    pub effect: String,
    pub opacity: f64,
    pub all_spaces: bool,
}

#[tauri::command]
pub async fn widget_configure(app: AppHandle, input: WidgetStyleInput) -> CmdResult<AppInfo> {
    let cfg = app
        .state::<AppState>()
        .update_config(|c| {
            let w = &mut c.widget;
            w.level = match input.level.as_str() {
                "normal" | "top" => input.level.clone(),
                _ => "bottom".into(),
            };
            w.effect = match input.effect.as_str() {
                "none" | "mica" => input.effect.clone(),
                _ => "blur".into(),
            };
            w.opacity = input.opacity.clamp(0.2, 1.0);
            w.all_spaces = input.all_spaces;
        })
        .map_err(to_err)?;
    if let Some(w) = app.get_webview_window(LABEL) {
        apply_effect(&w, &cfg.widget);
        apply_level(&w, &cfg.widget);
    }
    let _ = app.emit_to(LABEL, "widget-config", ());
    Ok(AppInfo::from_config(&cfg))
}

#[tauri::command]
pub fn widget_save_layout(app: AppHandle, window: tauri::Window, state: State<'_, AppState>, layout: Value) -> CmdResult<()> {
    state.update_config(|c| c.widget.layout = layout).map_err(to_err)?;
    // A reset from the settings page: let the overview reload its layout.
    if window.label() != LABEL {
        let _ = app.emit_to(LABEL, "widget-config", ());
    }
    Ok(())
}

#[tauri::command]
pub fn widget_save_bounds(state: State<'_, AppState>, x: f64, y: f64, width: f64, height: f64) -> CmdResult<()> {
    state
        .update_config(|c| {
            c.widget.x = Some(x);
            c.widget.y = Some(y);
            c.widget.width = Some(width);
            c.widget.height = Some(height);
        })
        .map_err(to_err)?;
    Ok(())
}

/// Ask the overview to enter / leave layout editing.
#[tauri::command]
pub async fn widget_edit(app: AppHandle, edit: bool) -> CmdResult<()> {
    if edit {
        open(&app).map_err(to_err)?;
    }
    let _ = app.emit_to(LABEL, "widget-edit", edit);
    Ok(())
}

/// Bring the main window forward and tell it what to show.
#[tauri::command]
pub fn widget_open_main(app: AppHandle, target: Option<Value>) -> CmdResult<()> {
    show_main(&app);
    if let Some(t) = target {
        let _ = app.emit_to("main", "navigate", t);
    }
    Ok(())
}

#[tauri::command(async)]
pub fn journal_append(state: State<'_, AppState>, date: String, text: String) -> CmdResult<()> {
    let root = state.require_root().map_err(to_err)?;
    let lang = state.config_snapshot().lang();
    crate::tools::append_journal(&root, &lang, Some(&date), &text).map_err(to_err)?;
    Ok(())
}

#[tauri::command(async)]
pub fn task_set_done(state: State<'_, AppState>, project_id: String, card_id: String, done: bool) -> CmdResult<()> {
    let root = state.require_root().map_err(to_err)?;
    crate::tools::set_task_done(&root, &project_id, &card_id, done).map_err(to_err)
}
