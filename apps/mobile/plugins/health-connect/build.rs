const COMMANDS: &[&str] = &["status", "granted", "request_permissions", "read_daily", "read_records", "heart_rate_during", "open_settings"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS).android_path("android").build();
}
