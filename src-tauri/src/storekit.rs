//! In-app purchase of Kero Pro in App Store builds of the iPhone app (KERO_APPSTORE set at
//! compile time). StoreKit 2 runs in Swift (gen/apple/Sources/kero/KeroStore.swift): Rust hands it a
//! request through ios_bridge.rs and waits for the answer, which comes back on another thread.
//! Every answer that says whether Kero Pro is owned also updates the license (license.rs).
//!
//! Kero Pro is one auto-renewable monthly subscription (KERO_IAP_PRODUCT_ID, default
//! "com.mingshanhe.kero.pro.monthly"). Requests:
//! - "product": its price, period and free trial (if this Apple ID can still have one) in the App
//!   Store of the user's country;
//! - "purchase": subscribe (Apple's sheet; may also end "cancelled" or "pending" for Ask to Buy);
//! - "restore": sync with the App Store, then the same answer as "entitlements";
//! - "entitlements": whether this Apple ID has it now and until when (works offline from
//!   StoreKit's cache);
//! - "manage": Apple's sheet to change or cancel the subscription, then "entitlements".
//!
//! Swift also forwards what happens by itself ("update": a renewal, an approved Ask to Buy, a
//! purchase on another device, a refund) and re-checks every time the app comes to the
//! foreground.

use anyhow::Result;
use serde_json::Value;
use std::sync::OnceLock;
use tauri::AppHandle;

static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn product_id() -> &'static str {
    option_env!("KERO_IAP_PRODUCT_ID")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("com.mingshanhe.kero.pro.monthly")
}

/// At start-up: where StoreKit's answers go.
pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
    #[cfg(mobile)]
    crate::ios_bridge::set_store_handler(on_reply);
}

#[cfg(mobile)]
mod pending {
    use serde_json::Value;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::mpsc::Sender;
    use std::sync::Mutex;

    static NEXT: AtomicU64 = AtomicU64::new(1);
    static WAITING: Mutex<Vec<(u64, Sender<Value>)>> = Mutex::new(Vec::new());

    pub fn add(tx: Sender<Value>) -> u64 {
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        WAITING.lock().unwrap_or_else(|e| e.into_inner()).push((id, tx));
        id
    }

    pub fn take(id: u64) -> Option<Sender<Value>> {
        let mut w = WAITING.lock().unwrap_or_else(|e| e.into_inner());
        let at = w.iter().position(|(i, _)| *i == id)?;
        Some(w.swap_remove(at).1)
    }
}

/// An answer from Swift: apply it to the license, then wake whoever asked.
#[cfg(mobile)]
fn on_reply(text: String) {
    let Ok(v) = serde_json::from_str::<Value>(&text) else {
        crate::klog!("StoreKit: unreadable answer");
        return;
    };
    if let Some(app) = APP.get() {
        crate::license::apple_apply(app, &v);
    }
    let id = v["id"].as_u64().unwrap_or(0);
    if id > 0 {
        if let Some(tx) = pending::take(id) {
            let _ = tx.send(v);
        }
    }
}

/// Ask StoreKit and wait for its answer. `extra` adds fields to the request (an object).
pub async fn request(op: &str, extra: Value) -> Result<Value> {
    #[cfg(mobile)]
    {
        let (tx, rx) = std::sync::mpsc::channel();
        let id = pending::add(tx);
        let mut body = serde_json::json!({ "id": id, "op": op, "productId": product_id() });
        if let (Some(b), Some(e)) = (body.as_object_mut(), extra.as_object()) {
            for (k, v) in e {
                b.insert(k.clone(), v.clone());
            }
        }
        if !crate::ios_bridge::store_request(&body.to_string()) {
            pending::take(id);
            anyhow::bail!("{}", unavailable());
        }
        // Buying waits for the person at Apple's sheet (and maybe a password or Face ID).
        let wait = std::time::Duration::from_secs(if op == "purchase" || op == "manage" { 900 } else { 90 });
        let got = tauri::async_runtime::spawn_blocking(move || rx.recv_timeout(wait)).await;
        pending::take(id);
        match got {
            Ok(Ok(v)) => Ok(v),
            _ => anyhow::bail!("App Store did not answer. Check the connection and try again."),
        }
    }
    #[cfg(not(mobile))]
    {
        let _ = (op, extra);
        anyhow::bail!("{}", unavailable())
    }
}

fn unavailable() -> &'static str {
    "In-app purchases are not available in this build."
}
