const COMMANDS: &[&str] = &["keys", "set_key", "request", "cancel", "sign_in_openrouter", "cancel_sign_in", "start_eve", "stop_eve", "bridge_listen", "bridge_reply", "mcp_start", "mcp_send", "mcp_stop", "mcp_remove", "mcp_set_secret", "mcp_secret_names"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).android_path("android").build();
}
