#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod config;
mod devices;
mod drive;
mod h264;
mod input;
mod logcat;
mod mic;
mod mirror;
mod process;
mod record;

use config::ConfigResult;
use drive::Drive;
use input::Input;
use logcat::{LogFormat, Logcat};
use process::{downloads, Supervisor};
use record::{Recording, RecordingResult};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};
use tauri::ipc::{Channel, InvokeResponseBody};
use tauri::{AppHandle, Emitter, Manager, RunEvent, State};
use tauri_plugin_dialog::DialogExt;

/// The running mirror or logcat stream. The UI names each stream, so a late
/// "stop" for an old stream cannot end the one that replaced it.
#[derive(Default)]
struct Stream(Mutex<Option<(u32, Arc<Supervisor>)>>);

impl Stream {
    fn replace(&self, id: u32, start: impl FnOnce() -> Arc<Supervisor>) {
        let mut current = self.0.lock().unwrap();
        if let Some((_, old)) = current.take() {
            old.stop();
        }
        *current = Some((id, start()));
    }

    fn stop(&self, id: Option<u32>) {
        let mut current = self.0.lock().unwrap();
        if id.is_none() || current.as_ref().map(|c| c.0) == id {
            if let Some((_, old)) = current.take() {
                old.stop();
            }
        }
    }
}

#[derive(Default)]
struct Mirror(Stream);
#[derive(Default)]
struct LogStream(Stream);
#[derive(Default)]
struct ActiveRecording(Mutex<Option<Recording>>);

#[derive(Serialize)]
struct StartResult {
    success: bool,
    message: String,
}

// Commands marked `async` run on a worker thread; the others are quick and run in call order.

#[tauri::command(async)]
fn get_devices(devices: State<devices::Devices>) -> Vec<devices::Device> {
    devices.list()
}

#[tauri::command(async)]
fn connect_wifi(ip_port: String) -> devices::ConnectResult {
    devices::connect_wifi(&ip_port)
}

#[tauri::command(async)]
fn check_mic_permission() -> mic::MicPermission {
    mic::check()
}

#[tauri::command]
fn open_mac_mic_settings() {
    open(&["x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone"]);
}

#[tauri::command]
fn send_tap(input: State<Input>, device_id: String, x: f64, y: f64) {
    input.send(device_id, input::tap(x, y));
}

#[tauri::command]
fn send_swipe(input: State<Input>, device_id: String, x1: f64, y1: f64, x2: f64, y2: f64, duration: f64) {
    input.send(device_id, input::swipe(x1, y1, x2, y2, duration));
}

#[tauri::command]
fn send_key(input: State<Input>, device_id: String, keycode: String) {
    input.send(device_id, input::key(&keycode));
}

#[tauri::command]
fn send_text(input: State<Input>, device_id: String, text: String) {
    input.send(device_id, input::text(&text));
}

#[tauri::command]
fn run_shell_command(input: State<Input>, device_id: String, shell_cmd: String) {
    input.send(device_id, shell_cmd);
}

#[tauri::command]
fn start_screen_stream(mirror: State<Mirror>, id: u32, device_id: String, channel: Channel<InvokeResponseBody>) {
    mirror.0.replace(id, || mirror::start(device_id, channel));
}

#[tauri::command]
fn stop_screen_stream(mirror: State<Mirror>, id: u32) {
    mirror.0.stop(Some(id));
}

#[tauri::command]
fn start_logcat(
    stream: State<LogStream>,
    logcat: State<Logcat>,
    id: u32,
    device_id: String,
    channel: Channel<Vec<String>>,
) {
    stream.0.replace(id, || logcat.start(device_id, channel));
}

#[tauri::command]
fn stop_logcat(stream: State<LogStream>, id: u32) {
    stream.0.stop(Some(id));
}

#[tauri::command(async)]
fn start_log_to_file(logcat: State<Logcat>, format: LogFormat) -> Result<PathBuf, String> {
    logcat.start_file(&downloads(), format).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn stop_log_to_file(logcat: State<Logcat>) -> Option<PathBuf> {
    logcat.stop_file()
}

#[tauri::command(async)]
fn export_logcat(lines: Vec<String>, format: LogFormat) -> Result<PathBuf, String> {
    logcat::export(&downloads(), &lines, format).map_err(|e| e.to_string())
}

#[tauri::command(async)]
fn start_recording(
    active: State<ActiveRecording>,
    logcat: State<Logcat>,
    device_id: String,
    options: record::Options,
) -> StartResult {
    if options.record_laptop_mic {
        mic::check();
    }
    let mut active = active.0.lock().unwrap();
    if active.is_some() {
        return StartResult { success: false, message: "Recording is already running".into() };
    }
    match Recording::start(device_id, &options, &downloads(), &logcat) {
        Ok(recording) => {
            *active = Some(recording);
            StartResult { success: true, message: "Recording started successfully".into() }
        }
        Err(message) => StartResult { success: false, message },
    }
}

#[tauri::command(async)]
fn stop_recording(active: State<ActiveRecording>, logcat: State<Logcat>) -> Result<RecordingResult, String> {
    let recording = active.0.lock().unwrap().take().ok_or("No recording is running")?;
    Ok(recording.stop(&logcat))
}

#[tauri::command]
fn open_file_in_finder(path: PathBuf) {
    if path.is_dir() {
        open(&[&path.to_string_lossy()]);
    } else if path.exists() {
        open(&["-R", &path.to_string_lossy()]);
    } else if let Some(dir) = path.parent().filter(|d| d.is_dir()) {
        open(&[&dir.to_string_lossy()]);
    }
}

#[tauri::command]
fn open_external_link(url: String) {
    if url.starts_with("http://") || url.starts_with("https://") {
        open(&[&url]);
    }
}

fn open(args: &[&str]) {
    match Command::new("/usr/bin/open").args(args).spawn() {
        Ok(mut child) => drop(std::thread::spawn(move || child.wait())),
        Err(e) => eprintln!("open: {e}"),
    }
}

#[tauri::command(async)]
fn get_vysor_config() -> ConfigResult {
    config::load()
}

#[tauri::command(async)]
fn import_vysor_config(app: AppHandle) -> ConfigResult {
    let picked = app
        .dialog()
        .file()
        .set_title("Select Vysor Custom Config JSON File")
        .add_filter("JSON Files", &["json"])
        .blocking_pick_file();
    let Some(path) = picked.and_then(|p| p.into_path().ok()) else {
        return ConfigResult::err("User canceled file selection");
    };
    match std::fs::read_to_string(&path) {
        Ok(text) => config::save(&text),
        Err(e) => ConfigResult::err(e.to_string()),
    }
}

#[tauri::command(async)]
fn save_vysor_config(json_content: String) -> ConfigResult {
    config::save(&json_content)
}

#[tauri::command(async)]
fn clear_vysor_config() {
    config::clear()
}

#[tauri::command]
fn get_drive_status(drive: State<Drive>) -> drive::Status {
    drive.status()
}

#[tauri::command(async)]
fn save_drive_client_credentials(
    drive: State<Drive>,
    client_id: String,
    client_secret: String,
) -> Result<drive::Status, String> {
    drive.save_credentials(&client_id, &client_secret)?;
    Ok(drive.status())
}

#[tauri::command(async)]
fn start_drive_auth(app: AppHandle, drive: State<Drive>) -> Result<(), String> {
    let url = drive.start_auth(move |status| {
        let _ = app.emit("drive-auth-success", status);
    })?;
    open(&[&url]);
    Ok(())
}

#[tauri::command(async)]
fn logout_drive(drive: State<Drive>) -> Result<drive::Status, String> {
    drive.logout()?;
    Ok(drive.status())
}

#[tauri::command(async)]
fn upload_to_drive(
    app: AppHandle,
    drive: State<Drive>,
    local_folder_path: String,
    target_folder_name: String,
    parent_folder: Option<String>,
) -> drive::UploadResult {
    drive.upload_folder(Path::new(&local_folder_path), &target_folder_name, parent_folder.as_deref(), |progress| {
        let _ = app.emit("drive-upload-progress", progress);
    })
}

/// Ends every child process and completes files that are still being written.
fn shut_down(app: &AppHandle) {
    app.state::<Mirror>().0.stop(None);
    app.state::<LogStream>().0.stop(None);
    let logcat = app.state::<Logcat>();
    let recording = app.state::<ActiveRecording>().0.lock().unwrap().take();
    if let Some(recording) = recording {
        recording.stop(&logcat);
    }
    logcat.stop_file();
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(devices::Devices::default())
        .manage(Input::new())
        .manage(Logcat::default())
        .manage(Mirror::default())
        .manage(LogStream::default())
        .manage(ActiveRecording::default())
        .manage(Drive::new())
        .invoke_handler(tauri::generate_handler![
            get_devices,
            connect_wifi,
            check_mic_permission,
            open_mac_mic_settings,
            send_tap,
            send_swipe,
            send_key,
            send_text,
            run_shell_command,
            start_screen_stream,
            stop_screen_stream,
            start_logcat,
            stop_logcat,
            start_log_to_file,
            stop_log_to_file,
            export_logcat,
            start_recording,
            stop_recording,
            open_file_in_finder,
            open_external_link,
            get_vysor_config,
            import_vysor_config,
            save_vysor_config,
            clear_vysor_config,
            get_drive_status,
            save_drive_client_credentials,
            start_drive_auth,
            logout_drive,
            upload_to_drive,
        ])
        .setup(|app| {
            // Logout and Ctrl+C in development arrive as signals; adb would outlive the app without this.
            let handle = app.handle().clone();
            ctrlc::set_handler(move || handle.exit(0))?;
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to start DroidDesk")
        .run(|app, event| {
            if let RunEvent::Exit = event {
                shut_down(app);
            }
        });
}
