//! Calls into the Swift code that ships inside the iPhone app
//! (gen/apple/Sources/kero/KeroBridge.swift): the in-app sign-in sheet, the
//! home-screen widgets' shared folder (what they show, what was tapped on them), the
//! install's expiry date and the share sheet.
//!
//! Swift hands Rust its function pointers at launch (`kero_set_bridge`,
//! `kero_set_share_bridge` and `kero_set_widget_bridge`, called before the app starts), so
//! the Rust library never references a Swift symbol directly — it also builds as a dylib,
//! where those would be unresolved.

use std::ffi::{CStr, CString};
use std::os::raw::c_char;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::Mutex;

type StrFn = extern "C" fn(*const c_char);
type VoidFn = extern "C" fn();
type F64Fn = extern "C" fn() -> f64;

static AUTH_OPEN: AtomicUsize = AtomicUsize::new(0);
static AUTH_CLOSE: AtomicUsize = AtomicUsize::new(0);
static WIDGET_UPDATE: AtomicUsize = AtomicUsize::new(0);
static PROFILE_EXPIRY: AtomicUsize = AtomicUsize::new(0);
static SHARE_FILE: AtomicUsize = AtomicUsize::new(0);
static WIDGET_TAKE: AtomicUsize = AtomicUsize::new(0);
/// What Swift handed over during the `take_actions` call in progress.
static WIDGET_TAKEN: Mutex<Vec<String>> = Mutex::new(Vec::new());
/// One `take_actions` at a time, so two callers never share a list.
static WIDGET_TAKING: Mutex<()> = Mutex::new(());
static AUTH_CANCELLED: AtomicBool = AtomicBool::new(false);

/// Called once by Swift at launch.
#[no_mangle]
pub extern "C" fn kero_set_bridge(auth_open: StrFn, auth_close: VoidFn, widget_update: StrFn, profile_expiry: F64Fn) {
    AUTH_OPEN.store(auth_open as usize, Ordering::SeqCst);
    AUTH_CLOSE.store(auth_close as usize, Ordering::SeqCst);
    WIDGET_UPDATE.store(widget_update as usize, Ordering::SeqCst);
    PROFILE_EXPIRY.store(profile_expiry as usize, Ordering::SeqCst);
}

/// Called once by Swift at launch, next to `kero_set_bridge` (a function of its own, so that
/// one keeps its signature): the share sheet.
#[no_mangle]
pub extern "C" fn kero_set_share_bridge(share_file: StrFn) {
    SHARE_FILE.store(share_file as usize, Ordering::SeqCst);
}

/// Called once by Swift at launch, next to `kero_set_bridge`: the widgets' buttons.
#[no_mangle]
pub extern "C" fn kero_set_widget_bridge(take_actions: VoidFn) {
    WIDGET_TAKE.store(take_actions as usize, Ordering::SeqCst);
}

/// Called by Swift from inside `take_actions`: a list of taps (JSON), copied before it returns.
#[no_mangle]
pub extern "C" fn kero_widget_actions(json: *const c_char) {
    if json.is_null() {
        return;
    }
    // SAFETY: Swift passes a NUL-terminated string that lives for the length of this call.
    let text = unsafe { CStr::from_ptr(json) }.to_string_lossy().into_owned();
    WIDGET_TAKEN.lock().unwrap_or_else(|e| e.into_inner()).push(text);
}

/// Called by Swift when the user closes the sign-in sheet.
#[no_mangle]
pub extern "C" fn kero_auth_cancelled() {
    AUTH_CANCELLED.store(true, Ordering::SeqCst);
}

fn str_fn(slot: &AtomicUsize) -> Option<StrFn> {
    let p = slot.load(Ordering::SeqCst);
    // SAFETY: only ever set from a valid `extern "C" fn(*const c_char)` in kero_set_bridge.
    (p != 0).then(|| unsafe { std::mem::transmute::<usize, StrFn>(p) })
}

pub fn auth_open(url: &str) {
    AUTH_CANCELLED.store(false, Ordering::SeqCst);
    if let (Some(f), Ok(c)) = (str_fn(&AUTH_OPEN), CString::new(url)) {
        f(c.as_ptr());
    }
}

pub fn auth_close() {
    let p = AUTH_CLOSE.load(Ordering::SeqCst);
    if p != 0 {
        // SAFETY: set from a valid `extern "C" fn()`.
        let f = unsafe { std::mem::transmute::<usize, VoidFn>(p) };
        f();
    }
}

pub fn take_auth_cancelled() -> bool {
    AUTH_CANCELLED.swap(false, Ordering::SeqCst)
}

/// Hand the widget its new data and ask WidgetKit to redraw.
pub fn widget_update(json: &str) {
    if let (Some(f), Ok(c)) = (str_fn(&WIDGET_UPDATE), CString::new(json)) {
        f(c.as_ptr());
    }
}

/// What was tapped on the widgets since the last call (JSON lists, as the widgets wrote
/// them); the Swift side empties its file. Nothing when the Swift side isn't there.
pub fn widget_take_actions() -> Vec<String> {
    let p = WIDGET_TAKE.load(Ordering::SeqCst);
    if p == 0 {
        return Vec::new();
    }
    let _one = WIDGET_TAKING.lock().unwrap_or_else(|e| e.into_inner());
    // SAFETY: set from a valid `extern "C" fn()`.
    let f = unsafe { std::mem::transmute::<usize, VoidFn>(p) };
    f();
    std::mem::take(&mut *WIDGET_TAKEN.lock().unwrap_or_else(|e| e.into_inner()))
}

/// Put up the system share sheet for a file (its full path). False when the Swift side isn't
/// there to do it.
pub fn share_file(path: &str) -> bool {
    match (str_fn(&SHARE_FILE), CString::new(path)) {
        (Some(f), Ok(c)) => {
            f(c.as_ptr());
            true
        }
        _ => false,
    }
}

/// When this install stops opening (Unix seconds; 0 = unknown, e.g. App Store
/// builds). Installs from Xcode with a free Apple ID last 7 days.
pub fn profile_expiry() -> f64 {
    let p = PROFILE_EXPIRY.load(Ordering::SeqCst);
    if p == 0 {
        return 0.0;
    }
    // SAFETY: set from a valid `extern "C" fn() -> f64`.
    let f = unsafe { std::mem::transmute::<usize, F64Fn>(p) };
    f()
}
