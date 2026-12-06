//! Health Connect for the Android app. The Kotlin side (android/) asks for permission and returns raw
//! readings; turning them into one value per day happens in tested TypeScript
//! (packages/shared/src/core/importers/healthConnect.ts). On other systems every command says it isn't
//! available, so the same page can call it anywhere.

use serde_json::Value;
use tauri::{
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(target_os = "android")]
struct HealthConnect<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(target_os = "android")]
fn forward<R: Runtime>(app: &tauri::AppHandle<R>, method: &str, payload: Value) -> Result<Value, String> {
    use tauri::Manager;
    app.state::<HealthConnect<R>>().0.run_mobile_plugin::<Value>(method, payload).map_err(|e| e.to_string())
}

#[cfg(not(target_os = "android"))]
fn forward<R: Runtime>(_app: &tauri::AppHandle<R>, _method: &str, _payload: Value) -> Result<Value, String> {
    Err("Health Connect is only on Android.".into())
}

#[tauri::command]
async fn status<R: Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    forward(&app, "status", Value::Null)
}

#[tauri::command]
async fn granted<R: Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    forward(&app, "granted", Value::Null)
}

#[tauri::command]
async fn request_permissions<R: Runtime>(app: tauri::AppHandle<R>, permissions: Vec<String>) -> Result<Value, String> {
    forward(&app, "requestHealthPermissions", serde_json::json!({ "permissions": permissions }))
}

/// Daily totals Health Connect adds up itself (steps, average heart rate), local days `from`..=`to`.
#[tauri::command]
async fn read_daily<R: Runtime>(app: tauri::AppHandle<R>, from: String, to: String) -> Result<Value, String> {
    forward(&app, "readDaily", serde_json::json!({ "from": from, "to": to }))
}

/// Raw records of one type between two instants (milliseconds since 1970).
#[tauri::command]
async fn read_records<R: Runtime>(app: tauri::AppHandle<R>, kind: String, from: i64, to: i64) -> Result<Value, String> {
    forward(&app, "readRecords", serde_json::json!({ "kind": kind, "from": from, "to": to }))
}

/// Average heart rate and number of readings within each interval (sleep sessions), added up by Health Connect.
#[tauri::command]
async fn heart_rate_during<R: Runtime>(app: tauri::AppHandle<R>, intervals: Vec<Value>) -> Result<Value, String> {
    forward(&app, "heartRateDuring", serde_json::json!({ "intervals": intervals }))
}

/// Opens Health Connect's own screen, where the person can change what the app may read.
#[tauri::command]
async fn open_settings<R: Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    forward(&app, "openSettings", Value::Null)
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("health-connect")
        .invoke_handler(tauri::generate_handler![status, granted, request_permissions, read_daily, read_records, heart_rate_during, open_settings])
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                use tauri::Manager;
                let handle = _api.register_android_plugin("io.github.ai2070.healthconnect", "HealthConnectPlugin")?;
                _app.manage(HealthConnect(handle));
            }
            Ok(())
        })
        .build()
}
