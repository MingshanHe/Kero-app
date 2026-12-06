// C functions exported by Kero's Rust library (src-tauri/src/ios_bridge.rs).
#pragma once

void kero_set_bridge(void (*auth_open)(const char *), void (*auth_close)(void), void (*widget_update)(const char *), double (*profile_expiry)(void));
void kero_set_share_bridge(void (*share_file)(const char *));
// The widgets' buttons: Rust asks for what was tapped (`take_actions`), Swift answers by
// calling `kero_widget_actions` with each list (JSON) before `take_actions` returns.
void kero_set_widget_bridge(void (*take_actions)(void));
void kero_widget_actions(const char *json);
void kero_auth_cancelled(void);
// In-app purchases (KeroStore.swift): Rust hands StoreKit a request (JSON) through `request`;
// Swift answers later, on any thread, through `kero_store_reply`.
void kero_set_store_bridge(void (*request)(const char *));
void kero_store_reply(const char *json);
