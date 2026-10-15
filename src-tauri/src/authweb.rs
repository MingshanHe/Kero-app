//! Where sign-in pages open: the default browser on computers; on iPhone an
//! in-app sign-in sheet (ASWebAuthenticationSession), so Kero stays in the
//! foreground and its local callback (http://127.0.0.1:<port>) keeps listening.

use anyhow::Result;
use tauri::AppHandle;

pub fn open(app: &AppHandle, url: &str) -> Result<()> {
    #[cfg(mobile)]
    {
        let _ = app;
        crate::ios_bridge::auth_open(url);
        Ok(())
    }
    #[cfg(desktop)]
    {
        use tauri_plugin_opener::OpenerExt;
        app.opener()
            .open_url(url, None::<&str>)
            .map_err(|e| anyhow::anyhow!("无法打开浏览器：{e}"))
    }
}

/// Close the sign-in sheet once the callback arrived (no-op on computers).
pub fn close() {
    #[cfg(mobile)]
    crate::ios_bridge::auth_close();
}

/// The user closed the sign-in sheet (iPhone); stops waiting for the callback.
pub fn cancelled() -> bool {
    #[cfg(mobile)]
    return crate::ios_bridge::take_auth_cancelled();
    #[cfg(desktop)]
    false
}
