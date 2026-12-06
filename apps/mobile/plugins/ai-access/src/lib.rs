//! Brain's model access for the Android app. The Kotlin side (android/) keeps the person's AI keys in the
//! Android keystore and makes every request to an AI provider itself, adding the key there: the page never
//! sees a key, and requests can only go to the providers' own addresses and the research sources the app
//! allows (CLAUDE.md, "Allowed network calls"). OpenRouter's zero-retention routing is enforced there too.
//! On other systems every command says it isn't available.

use serde_json::Value;
use tauri::{
    ipc::Channel,
    plugin::{Builder, TauriPlugin},
    Runtime,
};

#[cfg(target_os = "android")]
struct AiAccess<R: Runtime>(tauri::plugin::PluginHandle<R>);

#[cfg(target_os = "android")]
fn forward<R: Runtime>(app: &tauri::AppHandle<R>, method: &str, payload: Value) -> Result<Value, String> {
    use tauri::Manager;
    app.state::<AiAccess<R>>().0.run_mobile_plugin::<Value>(method, payload).map_err(|e| e.to_string())
}

#[cfg(not(target_os = "android"))]
fn forward<R: Runtime>(_app: &tauri::AppHandle<R>, _method: &str, _payload: Value) -> Result<Value, String> {
    Err("This only works in the Android app.".into())
}

/// Which providers have a key saved (never the keys themselves).
#[tauri::command]
async fn keys<R: Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    forward(&app, "keys", Value::Null)
}

/// Saves a provider's key, or deletes it when `key` is null.
#[tauri::command]
async fn set_key<R: Runtime>(app: tauri::AppHandle<R>, provider: String, key: Option<String>) -> Result<Value, String> {
    forward(&app, "setKey", serde_json::json!({ "provider": provider, "key": key }))
}

/// One HTTP request to an allowed address; the response comes back through `on_event` (head, data, end or error).
#[tauri::command]
#[allow(clippy::too_many_arguments)]
async fn request<R: Runtime>(
    app: tauri::AppHandle<R>,
    id: String,
    target: String,
    url: String,
    method: String,
    headers: Value,
    body: Option<String>,
    on_event: Channel<Value>,
) -> Result<Value, String> {
    forward(
        &app,
        "request",
        serde_json::json!({ "id": id, "target": target, "url": url, "method": method, "headers": headers, "body": body, "onEvent": on_event }),
    )
}

/// Stops a request (the person pressed Stop, or the answer took too long).
#[tauri::command]
async fn cancel<R: Runtime>(app: tauri::AppHandle<R>, id: String) -> Result<Value, String> {
    forward(&app, "cancel", serde_json::json!({ "id": id }))
}

/// Opens OpenRouter's sign-in in the browser and waits for it; the new key is saved on the Kotlin side.
#[tauri::command]
async fn sign_in_openrouter<R: Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    forward(&app, "signInOpenRouter", Value::Null)
}

#[tauri::command]
async fn cancel_sign_in<R: Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    forward(&app, "cancelSignIn", Value::Null)
}

/// Starts eve on this phone (Bun, shipped in the APK) for Brain's fallback; answers with its port.
#[tauri::command]
async fn start_eve<R: Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    forward(&app, "startEve", Value::Null)
}

#[tauri::command]
async fn stop_eve<R: Runtime>(app: tauri::AppHandle<R>) -> Result<Value, String> {
    forward(&app, "stopEve", Value::Null)
}

/// eve's calls back to Brain (rules, tools, model) arrive on `on_request`; the page answers with `bridge_reply`.
#[tauri::command]
async fn bridge_listen<R: Runtime>(app: tauri::AppHandle<R>, on_request: Channel<Value>) -> Result<Value, String> {
    forward(&app, "bridgeListen", serde_json::json!({ "onRequest": on_request }))
}

#[tauri::command]
async fn bridge_reply<R: Runtime>(
    app: tauri::AppHandle<R>,
    id: String,
    status: Option<u16>,
    content_type: Option<String>,
    text: Option<String>,
    end: Option<bool>,
) -> Result<Value, String> {
    forward(
        &app,
        "bridgeReply",
        serde_json::json!({ "id": id, "status": status.unwrap_or(200), "contentType": content_type.unwrap_or_else(|| "application/json".into()), "text": text, "end": end.unwrap_or(false) }),
    )
}

/// Installs (first time) and starts one research server; its messages arrive on `on_message`.
#[tauri::command]
async fn mcp_start<R: Runtime>(app: tauri::AppHandle<R>, id: String, pkg: String, version: String, env: Value, on_message: Channel<Value>) -> Result<Value, String> {
    forward(&app, "mcpStart", serde_json::json!({ "id": id, "pkg": pkg, "version": version, "env": env, "onMessage": on_message }))
}

#[tauri::command]
async fn mcp_send<R: Runtime>(app: tauri::AppHandle<R>, id: String, line: String) -> Result<Value, String> {
    forward(&app, "mcpSend", serde_json::json!({ "id": id, "line": line }))
}

#[tauri::command]
async fn mcp_stop<R: Runtime>(app: tauri::AppHandle<R>, id: String) -> Result<Value, String> {
    forward(&app, "mcpStop", serde_json::json!({ "id": id }))
}

#[tauri::command]
async fn mcp_remove<R: Runtime>(app: tauri::AppHandle<R>, id: String) -> Result<Value, String> {
    forward(&app, "mcpRemove", serde_json::json!({ "id": id }))
}

#[tauri::command]
async fn mcp_set_secret<R: Runtime>(app: tauri::AppHandle<R>, id: String, name: String, value: Option<String>) -> Result<Value, String> {
    forward(&app, "mcpSetSecret", serde_json::json!({ "id": id, "name": name, "value": value }))
}

#[tauri::command]
async fn mcp_secret_names<R: Runtime>(app: tauri::AppHandle<R>, id: String) -> Result<Value, String> {
    forward(&app, "mcpSecretNames", serde_json::json!({ "id": id }))
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("ai-access")
        .invoke_handler(tauri::generate_handler![keys, set_key, request, cancel, sign_in_openrouter, cancel_sign_in, start_eve, stop_eve, bridge_listen, bridge_reply, mcp_start, mcp_send, mcp_stop, mcp_remove, mcp_set_secret, mcp_secret_names])
        .setup(|_app, _api| {
            #[cfg(target_os = "android")]
            {
                use tauri::Manager;
                let handle = _api.register_android_plugin("io.github.ai2070.aiaccess", "AiAccessPlugin")?;
                _app.manage(AiAccess(handle));
            }
            Ok(())
        })
        .build()
}
