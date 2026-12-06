// C functions exported by Kero's Rust library (src-tauri/src/ios_bridge.rs).
#pragma once

void kero_set_bridge(void (*auth_open)(const char *), void (*auth_close)(void), void (*widget_update)(const char *), double (*profile_expiry)(void));
void kero_set_share_bridge(void (*share_file)(const char *));
void kero_auth_cancelled(void);
