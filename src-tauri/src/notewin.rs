//! Notes opened in their own window (meeting notes next to the main window, which stays free for
//! looking at data, figures and papers). One window per note: opening it again brings it forward.
use crate::commands::{to_err, CmdResult};
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

fn label_for(page: &str) -> String {
    let id: String = page.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_').collect();
    format!("note-{id}")
}

fn on_screen(app: &AppHandle, x: f64, y: f64) -> bool {
    let Ok(monitors) = app.available_monitors() else { return true };
    monitors.iter().any(|m| {
        let s = m.scale_factor();
        let p = m.position().to_logical::<f64>(s);
        let z = m.size().to_logical::<f64>(s);
        x >= p.x - 40.0 && y >= p.y - 10.0 && x < p.x + z.width - 80.0 && y < p.y + z.height - 60.0
    })
}

// Async on purpose: building a webview inside a synchronous command blocks the thread that has to
// create it (a hang on Windows, a crash on macOS). Async commands run on a worker thread and the
// window is made on the main thread, the same way the desktop overview window is opened.
#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub async fn open_note_window(
    app: AppHandle,
    project: String,
    page: String,
    title: String,
    x: Option<f64>,
    y: Option<f64>,
    width: Option<f64>,
    height: Option<f64>,
) -> CmdResult<()> {
    (|| -> anyhow::Result<()> {
        let label = label_for(&page);
        if let Some(w) = app.get_webview_window(&label) {
            let _ = w.unminimize();
            let _ = w.show();
            let _ = w.set_focus();
            return Ok(());
        }
        // The window learns which note to show before its page loads.
        let init = format!("window.__KERO_NOTE__ = {};", serde_json::json!({ "project": project, "page": page }));
        let mut b = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("note.html".into()))
            .title(if title.trim().is_empty() { "Kero".to_string() } else { title })
            .inner_size(width.unwrap_or(520.0).max(380.0), height.unwrap_or(720.0).max(360.0))
            .min_inner_size(380.0, 360.0)
            .initialization_script(&init);
        b = match (x, y) {
            (Some(x), Some(y)) if on_screen(&app, x, y) => b.position(x, y),
            _ => b.center(),
        };
        b.build()?;
        Ok(())
    })()
    .map_err(to_err)
}

/// Keep a note window above other windows (or not).
#[tauri::command]
pub async fn note_window_pin(window: tauri::WebviewWindow, on: bool) -> CmdResult<()> {
    window.set_always_on_top(on).map_err(|e| e.to_string())
}
