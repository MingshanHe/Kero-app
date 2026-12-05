use std::{env, fs, path::Path};

fn main() {
    build_values();
    tauri_build::build()
}

/// Build-time values (`KERO_*`, read with `option_env!`) from `build.env` next
/// to Cargo.toml, one `NAME=value` per line.
///
/// Desktop builds get them from the environment. iPhone builds can't: there
/// cargo is started by Xcode, and the Tauri CLI hands it only its own
/// variables (and none whose name looks like a secret). So the iPhone
/// workflows write this file first (scripts/ios-build-env.sh). A value that is
/// set in the environment wins over the file.
fn build_values() {
    let dir = env::var("CARGO_MANIFEST_DIR").unwrap_or_else(|_| ".".into());
    let Ok(text) = fs::read_to_string(Path::new(&dir).join("build.env")) else {
        // No rerun-if-changed for a file that isn't there: cargo would run this script on every build.
        return;
    };
    println!("cargo:rerun-if-changed=build.env");
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let Some((name, value)) = line.split_once('=') else { continue };
        let (name, value) = (name.trim(), value.trim());
        if !name.starts_with("KERO_") || value.is_empty() {
            continue;
        }
        println!("cargo:rerun-if-env-changed={name}");
        if env::var(name).map(|v| !v.trim().is_empty()).unwrap_or(false) {
            continue;
        }
        println!("cargo:rustc-env={name}={value}");
    }
}
