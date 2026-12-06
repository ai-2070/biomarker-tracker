//! The Android app: a window around the same page as the desktop app (apps/web/dist), with no local
//! server inside. The page then keeps one profile in the phone's own storage (IndexedDB), exactly like
//! the static copy of the app. Health Connect and Brain's model access (keys in the Android keystore,
//! requests only to the providers) are plugins; pairing with the desktop and sync come later.

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_health_connect::init())
        .plugin(tauri_plugin_ai_access::init())
        .run(tauri::generate_context!())
        .expect("error while running the app");
}
