//! Calls into the Swift code that ships inside the iPhone app
//! (gen/apple/Sources/kero/KeroBridge.swift): the in-app sign-in sheet, the
//! home-screen widget's shared folder, and the install's expiry date.

use std::ffi::CString;
use std::os::raw::c_char;
use std::sync::atomic::{AtomicBool, Ordering};

extern "C" {
    fn kero_auth_open(url: *const c_char);
    fn kero_auth_close();
    fn kero_widget_update(json: *const c_char);
    fn kero_profile_expiry() -> f64;
}

static AUTH_CANCELLED: AtomicBool = AtomicBool::new(false);

/// Called by Swift when the user closes the sign-in sheet.
#[no_mangle]
pub extern "C" fn kero_auth_cancelled() {
    AUTH_CANCELLED.store(true, Ordering::SeqCst);
}

pub fn auth_open(url: &str) {
    AUTH_CANCELLED.store(false, Ordering::SeqCst);
    if let Ok(c) = CString::new(url) {
        unsafe { kero_auth_open(c.as_ptr()) }
    }
}

pub fn auth_close() {
    unsafe { kero_auth_close() }
}

pub fn take_auth_cancelled() -> bool {
    AUTH_CANCELLED.swap(false, Ordering::SeqCst)
}

/// Hand the widget its new data and ask WidgetKit to redraw.
pub fn widget_update(json: &str) {
    if let Ok(c) = CString::new(json) {
        unsafe { kero_widget_update(c.as_ptr()) }
    }
}

/// When this install stops opening (Unix seconds; 0 = unknown, e.g. App Store
/// builds). Installs from Xcode with a free Apple ID last 7 days.
pub fn profile_expiry() -> f64 {
    unsafe { kero_profile_expiry() }
}
