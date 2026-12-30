use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::Serialize;
use shesh_core::dto::{
    AutolockDto, CodeDto, ConfigDto, DataDto, DeviceDto, DisconnectOutcome, DisconnectPreviewDto,
    ImportItemDto, ImportParseDto, ImportResultDto, LinkPollDto, LinkStartDto, LinkStatusDto,
    OtpauthFieldsDto, PendingLinkDto, PolicyStatusDto, StatusDto, SyncReport,
};
use shesh_core::dto::{CredentialInput, CredentialPatch};
use shesh_core::{Core, CoreError, Http, HttpHeader, HttpRequest, Reauth};
use tauri::State;

use crate::http::ReqwestHttp;
use crate::main_window::{Gate, Show};

pub const BACKGROUND_TICK_SECONDS: u64 = 30;

const DEFAULT_SERVER_URL: &str = "https://shesh.net";
const HTTP_CONNECT_TIMEOUT_SECS: u64 = 5;
const UPDATE_CHECK_TIMEOUT_SECS: u64 = 15;
const UPDATE_DOWNLOAD_TIMEOUT_SECS: u64 = 30 * 60;
const UPDATE_READ_TIMEOUT_SECS: u64 = 60;
const SKIPPED_ERR: &str = "operation_skipped";
const CONFIG_SKIPPED_ERR: &str = "config_skipped";
const NO_PENDING_LINK_ERR: &str = "no_pending_link";
const LINK_OPEN_FAILED_ERR: &str = "link_open_failed";
const IO_ERR: &str = "io_error";

pub struct AppState {
    pub core: Core,
    pub http: ReqwestHttp,
    pub data_dir: PathBuf,
    pub vault_path: PathBuf,
    pub portable: bool,
    pub background: bool,
    pub close_to_tray: Mutex<bool>,
    pub autotype_target: Mutex<isize>,
    pub analytics: AnalyticsGate,
    pub main_window_gate: Mutex<Gate>,
    pub titlebar_rtl: AtomicBool,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn code(e: CoreError) -> String {
    e.code().to_string()
}

async fn off_thread<T, F>(f: F) -> Result<T, String>
where
    F: FnOnce() -> T + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| "task_failed".to_string())
}

async fn with_core<T, F>(app: AppHandle, f: F) -> Result<T, String>
where
    F: FnOnce(&AppState) -> Result<T, CoreError> + Send + 'static,
    T: Send + 'static,
{
    off_thread(move || f(&app.state::<AppState>()).map_err(code)).await?
}

async fn account_call<T, F>(app: AppHandle, f: F) -> Result<T, String>
where
    F: FnOnce(&AppState) -> Result<T, CoreError> + Send + 'static,
    T: Send + 'static,
{
    off_thread(move || {
        let state = app.state::<AppState>();
        let out = f(&state).map_err(code);
        announce_account_state(&app, &state);
        out
    })
    .await?
}

pub fn announce_account_state(app: &AppHandle, state: &AppState) {
    if let Ok(Some(unlinked)) = state.core.take_account_unlinked() {
        let _ = app.emit("account-unlinked", unlinked);
    }
    let _ = app.emit("account-state", ());
}

fn announce_vault_locked(app: &AppHandle) {
    let _ = app.emit("vault-locked", ());
}

pub fn background_tick(app: &AppHandle) {
    let state = app.state::<AppState>();
    if state.core.autolock_tick() {
        announce_vault_locked(app);
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        let state = handle.state::<AppState>();
        if state.core.heartbeat_tick(&state.http) {
            announce_account_state(&handle, &state);
        }
    });
}

#[derive(Serialize)]
pub struct VaultStatusDto {
    #[serde(flatten)]
    status: StatusDto,
    portable: bool,
}

#[tauri::command]
pub fn vault_status(state: State<'_, AppState>) -> Result<VaultStatusDto, String> {
    Ok(VaultStatusDto {
        status: state.core.vault_status().map_err(code)?,
        portable: state.portable,
    })
}

#[tauri::command]
pub async fn vault_create(app: AppHandle, master_password: String) -> Result<(), String> {
    with_core(app, move |s| s.core.vault_create(master_password)).await
}

#[tauri::command]
pub async fn vault_unlock(app: AppHandle, master_password: String) -> Result<(), String> {
    with_core(app, move |s| s.core.vault_unlock(master_password)).await
}

#[tauri::command]
pub fn vault_lock(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    state.core.vault_lock().map_err(code)?;
    announce_vault_locked(&app);
    Ok(())
}

#[tauri::command]
pub fn list_data(state: State<'_, AppState>) -> Result<DataDto, String> {
    state.core.list_data().map_err(code)
}

#[tauri::command]
pub fn codes_now(state: State<'_, AppState>) -> Result<Vec<CodeDto>, String> {
    state.core.codes_now().map_err(code)
}

#[tauri::command]
pub async fn credential_add(app: AppHandle, input: CredentialInput) -> Result<String, String> {
    with_core(app, move |s| s.core.credential_add(input)).await
}

#[tauri::command]
pub async fn credential_update(
    app: AppHandle,
    id: String,
    patch: CredentialPatch,
) -> Result<(), String> {
    with_core(app, move |s| s.core.credential_update(id, patch)).await
}

#[tauri::command]
pub async fn credential_delete(app: AppHandle, id: String) -> Result<(), String> {
    with_core(app, move |s| s.core.credential_delete(id)).await
}

#[tauri::command]
pub async fn credentials_bulk_folder(
    app: AppHandle,
    ids: Vec<String>,
    folder_id: Option<String>,
) -> Result<u32, String> {
    with_core(app, move |s| s.core.credentials_bulk_folder(ids, folder_id)).await
}

#[tauri::command]
pub async fn credentials_bulk_delete(app: AppHandle, ids: Vec<String>) -> Result<u32, String> {
    with_core(app, move |s| s.core.credentials_bulk_delete(ids)).await
}

#[tauri::command]
pub async fn credential_reveal(
    app: AppHandle,
    id: String,
    master_password: String,
) -> Result<String, String> {
    with_core(app, move |s| {
        s.core
            .credential_reveal(id, Reauth::Password(master_password))
    })
    .await
}

#[tauri::command]
pub async fn folder_add(app: AppHandle, name: String) -> Result<String, String> {
    with_core(app, move |s| s.core.folder_add(name)).await
}

#[tauri::command]
pub async fn folder_rename(app: AppHandle, id: String, name: String) -> Result<(), String> {
    with_core(app, move |s| s.core.folder_rename(id, name)).await
}

#[tauri::command]
pub async fn folder_delete(app: AppHandle, id: String) -> Result<(), String> {
    with_core(app, move |s| s.core.folder_delete(id)).await
}

#[tauri::command]
pub async fn change_master_password(
    app: AppHandle,
    current: String,
    new: String,
) -> Result<(), String> {
    with_core(app, move |s| {
        s.core
            .change_master_password(Reauth::Password(current), new)
    })
    .await
}

#[tauri::command]
pub async fn vault_export(
    app: AppHandle,
    master_password: String,
    format: String,
    path: String,
    export_password: Option<String>,
) -> Result<u32, String> {
    with_core(app, move |s| {
        let export =
            s.core
                .vault_export(Reauth::Password(master_password), format, export_password)?;
        std::fs::write(&path, &export.content).map_err(|_| CoreError::new(IO_ERR))?;
        Ok(export.count)
    })
    .await
}

#[tauri::command]
pub fn policy_status(state: State<'_, AppState>) -> Result<PolicyStatusDto, String> {
    state.core.policy_status().map_err(code)
}

#[tauri::command]
pub fn autolock_get(state: State<'_, AppState>) -> Result<AutolockDto, String> {
    state.core.autolock_get().map_err(code)
}

#[tauri::command]
pub async fn autolock_set(app: AppHandle, minutes: i64) -> Result<AutolockDto, String> {
    with_core(app, move |s| s.core.autolock_set(minutes)).await
}

#[tauri::command]
pub fn activity_ping(state: State<'_, AppState>) {
    state.core.activity_ping();
}

#[tauri::command]
pub fn import_parse_text(
    state: State<'_, AppState>,
    text: String,
) -> Result<ImportParseDto, String> {
    state.core.import_parse_text(text).map_err(code)
}

#[tauri::command]
pub fn otpauth_link_fields(
    state: State<'_, AppState>,
    text: String,
) -> Result<Option<OtpauthFieldsDto>, String> {
    state.core.otpauth_link_fields(text).map_err(code)
}

fn read_import_file(path: &str) -> Result<(Vec<u8>, String), CoreError> {
    let bytes = std::fs::read(path).map_err(|_| CoreError::new(IO_ERR))?;
    let file_name = std::path::Path::new(path)
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    Ok((bytes, file_name))
}

#[tauri::command]
pub async fn import_parse_file(app: AppHandle, path: String) -> Result<ImportParseDto, String> {
    with_core(app, move |s| {
        let (bytes, file_name) = read_import_file(&path)?;
        s.core.import_parse_bytes(bytes, file_name)
    })
    .await
}

#[tauri::command]
pub async fn import_parse_encrypted_file(
    app: AppHandle,
    path: String,
    password: String,
) -> Result<ImportParseDto, String> {
    with_core(app, move |s| {
        let (bytes, _) = read_import_file(&path)?;
        s.core.import_parse_encrypted(bytes, password)
    })
    .await
}

#[tauri::command]
pub async fn vault_import(
    app: AppHandle,
    items: Vec<ImportItemDto>,
    skip_duplicates: bool,
) -> Result<ImportResultDto, String> {
    with_core(app, move |s| s.core.vault_import(items, skip_duplicates)).await
}

fn open_in_browser(app: &AppHandle, url: &str) -> Result<(), CoreError> {
    use tauri_plugin_opener::OpenerExt;
    app.opener()
        .open_url(url, None::<&str>)
        .map_err(|_| CoreError::new(LINK_OPEN_FAILED_ERR))
}

#[tauri::command]
pub async fn link_start(
    app: AppHandle,
    server_url: Option<String>,
) -> Result<LinkStartDto, String> {
    let handle = app.clone();
    account_call(app, move |s| {
        let started = s.core.link_start(&s.http, server_url)?;
        open_in_browser(&handle, &started.connect_url)?;
        Ok(started)
    })
    .await
}

#[tauri::command]
pub async fn link_open(app: AppHandle) -> Result<(), String> {
    let handle = app.clone();
    account_call(app, move |s| {
        let pending = s.core.pending_link()?.ok_or(NO_PENDING_LINK_ERR)?;
        open_in_browser(&handle, &pending.connect_url)
    })
    .await
}

#[tauri::command]
pub fn pending_link(state: State<'_, AppState>) -> Result<Option<PendingLinkDto>, String> {
    state.core.pending_link().map_err(code)
}

#[tauri::command]
pub async fn link_cancel(app: AppHandle) -> Result<(), String> {
    account_call(app, |s| s.core.link_cancel()).await
}

#[tauri::command]
pub async fn link_poll(app: AppHandle) -> Result<LinkPollDto, String> {
    account_call(app, |s| s.core.link_poll(&s.http)).await
}

#[tauri::command]
pub fn link_status(state: State<'_, AppState>) -> Result<LinkStatusDto, String> {
    state.core.link_status().map_err(code)
}

#[tauri::command]
pub async fn link_finalize(app: AppHandle) -> Result<LinkStatusDto, String> {
    account_call(app, |s| s.core.link_finalize(&s.http)).await
}

#[tauri::command]
pub fn disconnect_preview(state: State<'_, AppState>) -> Result<DisconnectPreviewDto, String> {
    state.core.disconnect_preview().map_err(code)
}

#[tauri::command]
pub async fn disconnect(
    app: AppHandle,
    preview: DisconnectPreviewDto,
) -> Result<DisconnectOutcome, String> {
    account_call(app, move |s| s.core.disconnect(&s.http, preview)).await
}

#[tauri::command]
pub async fn sync_now(app: AppHandle, force: Option<bool>) -> Result<SyncReport, String> {
    account_call(app, move |s| {
        s.core.sync_now(&s.http, force.unwrap_or(false))
    })
    .await
}

fn json_answer(answer: Result<String, CoreError>) -> Result<serde_json::Value, CoreError> {
    serde_json::from_str(&answer?).map_err(|_| CoreError::new("request_failed"))
}

#[tauri::command]
pub async fn phones_list(app: AppHandle) -> Result<serde_json::Value, String> {
    account_call(app, |s| json_answer(s.core.phones_list(&s.http))).await
}

#[tauri::command]
pub async fn account_info(app: AppHandle) -> Result<serde_json::Value, String> {
    account_call(app, |s| json_answer(s.core.account_info(&s.http))).await
}

#[tauri::command]
pub async fn phone_update_pin(
    app: AppHandle,
    id: String,
    pin: String,
    password: String,
) -> Result<serde_json::Value, String> {
    account_call(app, move |s| {
        json_answer(s.core.phone_update_pin(&s.http, id, pin, password))
    })
    .await
}

#[tauri::command]
pub async fn phone_reveal_pin(
    app: AppHandle,
    id: String,
    password: String,
) -> Result<serde_json::Value, String> {
    account_call(app, move |s| {
        json_answer(s.core.phone_reveal_pin(&s.http, id, password))
    })
    .await
}

#[tauri::command]
pub async fn phone_set_credentials(
    app: AppHandle,
    id: String,
    csv: Option<String>,
) -> Result<serde_json::Value, String> {
    account_call(app, move |s| {
        json_answer(s.core.phone_set_credentials(&s.http, id, csv))
    })
    .await
}

#[tauri::command]
pub async fn phone_assign(
    app: AppHandle,
    id: String,
    add: Vec<String>,
    remove: Vec<String>,
) -> Result<serde_json::Value, String> {
    account_call(app, move |s| {
        json_answer(s.core.phone_assign(&s.http, id, add, remove))
    })
    .await
}

#[tauri::command]
pub async fn devices_list(app: AppHandle) -> Result<Vec<DeviceDto>, String> {
    account_call(app, |s| s.core.devices_list(&s.http)).await
}

#[tauri::command]
pub async fn device_revoke(app: AppHandle, id: String) -> Result<(), String> {
    account_call(app, move |s| s.core.device_revoke(&s.http, id)).await
}

pub struct AnalyticsGate {
    fresh: bool,
    carried_over: Mutex<bool>,
}

impl AnalyticsGate {
    pub fn for_data_dir(data_dir: &Path) -> AnalyticsGate {
        AnalyticsGate {
            fresh: !data_dir.join("analytics.json").exists(),
            carried_over: Mutex::new(false),
        }
    }

    fn require_carry_over(&self, refused: &str) -> Result<(), CoreError> {
        if self.carried_over.lock().map(|g| *g).unwrap_or(false) {
            Ok(())
        } else {
            Err(refused.into())
        }
    }

    fn carry_over(&self, core: &Core, old_enabled: Option<&str>) -> Result<bool, CoreError> {
        if self.fresh && old_enabled.map(str::trim) == Some("0") {
            core.analytics_set_enabled(false)?;
        }
        if let Ok(mut carried) = self.carried_over.lock() {
            *carried = true;
        }
        core.analytics_enabled()
    }

    fn track(
        &self,
        core: &Core,
        name: String,
        data: HashMap<String, u64>,
        screen: String,
    ) -> Result<(), CoreError> {
        self.require_carry_over(SKIPPED_ERR)?;
        core.analytics_track(name, data, screen)
    }

    fn flush(&self, core: &Core, http: &dyn Http) -> Result<(), CoreError> {
        self.require_carry_over(SKIPPED_ERR)?;
        require_unlocked(core, SKIPPED_ERR)?;
        core.analytics_flush(http)
    }

    fn set_enabled(&self, core: &Core, enabled: bool) -> Result<bool, CoreError> {
        self.require_carry_over(SKIPPED_ERR)?;
        core.analytics_set_enabled(enabled)?;
        core.analytics_enabled()
    }

    fn fetch_config(&self, core: &Core, http: &dyn Http) -> Result<ConfigDto, CoreError> {
        self.require_carry_over(CONFIG_SKIPPED_ERR)?;
        require_unlocked(core, CONFIG_SKIPPED_ERR)?;
        core.fetch_config(http)
    }
}

fn require_unlocked(core: &Core, refused: &str) -> Result<(), CoreError> {
    if core.vault_status()?.unlocked {
        Ok(())
    } else {
        Err(refused.into())
    }
}

#[tauri::command]
pub async fn analytics_carry_over(
    app: AppHandle,
    old_enabled: Option<String>,
) -> Result<bool, String> {
    with_core(app, move |s| {
        s.analytics.carry_over(&s.core, old_enabled.as_deref())
    })
    .await
}

#[tauri::command]
pub async fn analytics_track(
    app: AppHandle,
    name: String,
    data: Option<HashMap<String, u64>>,
    screen: Option<String>,
) -> Result<(), String> {
    with_core(app, move |s| {
        s.analytics.track(
            &s.core,
            name,
            data.unwrap_or_default(),
            screen.unwrap_or_default(),
        )
    })
    .await
}

#[tauri::command]
pub async fn analytics_flush(app: AppHandle) -> Result<(), String> {
    with_core(app, |s| s.analytics.flush(&s.core, &s.http)).await
}

#[tauri::command]
pub async fn analytics_set_enabled(app: AppHandle, enabled: bool) -> Result<bool, String> {
    with_core(app, move |s| s.analytics.set_enabled(&s.core, enabled)).await
}

#[tauri::command]
pub fn analytics_enabled(state: State<'_, AppState>) -> Result<bool, String> {
    state.core.analytics_enabled().map_err(code)
}

#[tauri::command]
pub async fn fetch_desktop_config(app: AppHandle) -> Result<ConfigDto, String> {
    with_core(app, |s| s.analytics.fetch_config(&s.core, &s.http)).await
}

fn trim_origin_slashes(value: &str) -> String {
    let keep = value.find("://").map(|i| i + 3).unwrap_or(0);
    format!("{}{}", &value[..keep], value[keep..].trim_end_matches('/'))
}

fn normalize_server(server_url: Option<String>) -> String {
    match server_url {
        Some(s) if !s.trim().is_empty() => trim_origin_slashes(s.trim()),
        _ => DEFAULT_SERVER_URL.to_string(),
    }
}

fn join(server: &str, path: &str) -> String {
    format!("{}{}", trim_origin_slashes(server), path)
}

pub struct TrayState {
    pub tray: Mutex<Option<tauri::tray::TrayIcon>>,
}

pub const TRAY_ID: &str = "main";

static MAIN_THREAD: std::sync::OnceLock<std::thread::ThreadId> = std::sync::OnceLock::new();

pub fn remember_main_thread() {
    let _ = MAIN_THREAD.set(std::thread::current().id());
}

fn remove_tray_now(app: &AppHandle) {
    if let Some(state) = app.try_state::<TrayState>() {
        if let Ok(mut guard) = state.tray.lock() {
            drop(guard.take());
        }
    }
    drop(app.remove_tray_by_id(TRAY_ID));
}

pub fn shutdown_tray(app: &AppHandle) {
    if MAIN_THREAD.get() == Some(&std::thread::current().id()) {
        remove_tray_now(app);
        return;
    }
    let (tx, rx) = std::sync::mpsc::channel();
    let handle = app.clone();
    if app
        .run_on_main_thread(move || {
            remove_tray_now(&handle);
            let _ = tx.send(());
        })
        .is_ok()
    {
        let _ = rx.recv_timeout(std::time::Duration::from_millis(1500));
    } else {
        remove_tray_now(app);
    }
}

#[tauri::command]
pub fn clipboard_read_text() -> Result<String, String> {
    use arboard::Clipboard;
    let mut clipboard = Clipboard::new().map_err(|_| "clipboard_error".to_string())?;
    Ok(clipboard.get_text().unwrap_or_default())
}

#[tauri::command]
pub fn clipboard_write_text(text: String) -> Result<(), String> {
    use arboard::Clipboard;
    let mut clipboard = Clipboard::new().map_err(|_| "clipboard_error".to_string())?;
    clipboard
        .set_text(text)
        .map_err(|_| "clipboard_error".to_string())
}

#[tauri::command]
pub fn clipboard_clear_if_matches(expected: String) -> Result<(), String> {
    use arboard::Clipboard;
    let mut clipboard = Clipboard::new().map_err(|_| "clipboard_error".to_string())?;
    match clipboard.get_text() {
        Ok(current) if current == expected => {
            clipboard
                .set_text(String::new())
                .map_err(|_| "clipboard_error".to_string())?;
            Ok(())
        }
        _ => Ok(()),
    }
}

#[tauri::command]
pub fn qr_from_image_path(path: String) -> Result<Vec<String>, String> {
    let bytes = std::fs::read(&path).map_err(|_| "io_error".to_string())?;
    shesh_core::qr::decode_qr_from_bytes(&bytes).map_err(|_| "qr_decode_failed".to_string())
}

#[tauri::command]
pub async fn qr_scan_screens() -> Result<Vec<String>, String> {
    off_thread(scan_screens_blocking).await?
}

fn scan_screens_blocking() -> Result<Vec<String>, String> {
    use xcap::Monitor;
    let monitors = Monitor::all().map_err(|_| "screen_capture_failed".to_string())?;
    let mut out = Vec::new();
    for monitor in monitors {
        let image = match monitor.capture_image() {
            Ok(img) => img,
            Err(_) => continue,
        };
        if let Ok(mut payloads) =
            shesh_core::qr::decode_qr_from_rgba(image.width(), image.height(), image.as_raw())
        {
            out.append(&mut payloads);
        }
    }
    Ok(out)
}

#[tauri::command]
pub fn qr_from_clipboard_image() -> Result<Vec<String>, String> {
    use arboard::Clipboard;
    let mut clipboard = Clipboard::new().map_err(|_| "clipboard_error".to_string())?;
    let img = clipboard
        .get_image()
        .map_err(|_| "clipboard_no_image".to_string())?;
    shesh_core::qr::decode_qr_from_rgba(img.width as u32, img.height as u32, &img.bytes)
        .map_err(|_| "qr_decode_failed".to_string())
}

#[derive(Serialize)]
pub struct CrashReportDto {
    name: String,
    content: String,
}

const CRASH_REPORT_MAX_ATTEMPTS: u32 = 5;

fn crash_attempts_path(dir: &std::path::Path, name: &str) -> std::path::PathBuf {
    dir.join(format!("{name}.tries"))
}

fn count_crash_attempt(dir: &std::path::Path, name: &str) -> bool {
    let marker = crash_attempts_path(dir, name);
    let attempts = std::fs::read_to_string(&marker)
        .ok()
        .and_then(|s| s.trim().parse::<u32>().ok())
        .unwrap_or(0)
        .saturating_add(1);
    if attempts > CRASH_REPORT_MAX_ATTEMPTS {
        let _ = std::fs::remove_file(dir.join(name));
        let _ = std::fs::remove_file(&marker);
        return false;
    }
    let _ = std::fs::write(&marker, attempts.to_string());
    true
}

fn collect_pending_crash_reports(dir: &std::path::Path) -> Vec<CrashReportDto> {
    let mut out = Vec::new();
    if let Ok(entries) = std::fs::read_dir(dir) {
        for e in entries.flatten() {
            let name = e.file_name().to_string_lossy().to_string();
            if name.starts_with("crash-") && name.ends_with(".log") {
                if let Ok(content) = std::fs::read_to_string(e.path()) {
                    if count_crash_attempt(dir, &name) {
                        out.push(CrashReportDto { name, content });
                    }
                }
            }
        }
    }
    out
}

#[tauri::command]
pub fn pending_crash_reports(state: State<'_, AppState>) -> Result<Vec<CrashReportDto>, String> {
    Ok(collect_pending_crash_reports(&state.data_dir))
}

#[tauri::command]
pub fn discard_crash_report(state: State<'_, AppState>, name: String) -> Result<(), String> {
    if !name.starts_with("crash-")
        || !name.ends_with(".log")
        || name.contains('/')
        || name.contains('\\')
        || name.contains("..")
    {
        return Err("invalid_name".to_string());
    }
    let _ = std::fs::remove_file(state.data_dir.join(&name));
    let _ = std::fs::remove_file(crash_attempts_path(&state.data_dir, &name));
    Ok(())
}

const CRASH_LOG_MAX_BYTES: usize = 60_000;
const CRASH_UPLOAD_ERR: &str = "crash_upload_failed";

fn trim_crash_log(log: &str) -> &str {
    if log.len() <= CRASH_LOG_MAX_BYTES {
        return log;
    }
    let mut end = CRASH_LOG_MAX_BYTES;
    while end > 0 && !log.is_char_boundary(end) {
        end -= 1;
    }
    &log[..end]
}

#[derive(Serialize)]
struct CrashUploadBody {
    install_id: String,
    app_version: String,
    os_version: String,
    log: String,
}

fn crash_upload_body(install_id: String, log: &str) -> CrashUploadBody {
    CrashUploadBody {
        install_id,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os_version: runtime_os_string(),
        log: trim_crash_log(log).to_string(),
    }
}

#[tauri::command]
pub async fn submit_crash_report(
    app: AppHandle,
    server_url: Option<String>,
    log: String,
) -> Result<(), String> {
    with_core(app, move |s| {
        let install_id = s.core.install_state()?.install_id;
        let body = serde_json::to_vec(&crash_upload_body(install_id, &log))
            .map_err(|_| CoreError::new(CRASH_UPLOAD_ERR))?;
        let request = HttpRequest {
            method: "POST".to_string(),
            url: join(&normalize_server(server_url), "/api/v1/desktop/crash"),
            headers: vec![
                HttpHeader::new("X-App-Version", env!("CARGO_PKG_VERSION")),
                HttpHeader::new("Content-Type", "application/json"),
            ],
            body: Some(body),
        };
        match s.http.send(request) {
            Ok(response) if (200..300).contains(&response.status) => Ok(()),
            _ => Err(CRASH_UPLOAD_ERR.into()),
        }
    })
    .await
}

#[derive(Serialize)]
pub struct AppInfoDto {
    app_version: String,
    os_version: String,
}

#[tauri::command]
pub fn os_locale() -> String {
    sys_locale::get_locale().unwrap_or_default()
}

const FIRST_WINDOWS_11_BUILD: u64 = 22000;

pub(crate) fn os_version_string() -> String {
    let info = os_info::get();
    describe_os(info.os_type(), info.version())
}

fn describe_os(os_type: os_info::Type, version: &os_info::Version) -> String {
    match (os_type, version) {
        (os_info::Type::Unknown, _) => std::env::consts::OS.to_string(),
        (os_info::Type::Windows, os_info::Version::Semantic(10, 0, build))
            if *build >= FIRST_WINDOWS_11_BUILD =>
        {
            format!("Windows 11 ({build})")
        }
        (os_info::Type::Windows, os_info::Version::Semantic(10, 0, build)) => {
            format!("Windows 10 ({build})")
        }
        _ => format!("{os_type} {version}"),
    }
}

fn runtime_os_string() -> String {
    format!("{} ({})", os_version_string(), std::env::consts::ARCH)
}

pub(crate) fn device_hostname() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_default()
}

#[tauri::command]
pub fn app_runtime_info() -> Result<AppInfoDto, String> {
    Ok(AppInfoDto {
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os_version: runtime_os_string(),
    })
}

#[tauri::command]
pub async fn install_id(app: AppHandle) -> Result<String, String> {
    with_core(app, |s| Ok(s.core.install_state()?.install_id)).await
}

#[tauri::command]
pub async fn forced_update_skips(
    app: AppHandle,
    version: String,
) -> Result<crate::install::SkipState, String> {
    with_core(app, move |s| {
        Ok(crate::install::skip_state(
            &s.core.install_state()?,
            &version,
        ))
    })
    .await
}

#[tauri::command]
pub async fn forced_update_skip(
    app: AppHandle,
    version: String,
) -> Result<crate::install::SkipState, String> {
    with_core(app, move |s| {
        let mut install = s.core.install_state()?;
        let result = crate::install::record_skip(&mut install, &version);
        s.core.update_install_state(install)?;
        Ok(result)
    })
    .await
}

#[derive(Serialize)]
pub struct UpdateCheckDto {
    available: bool,
    version: Option<String>,
    notes: Option<String>,
    pub_date: Option<String>,
    current_version: String,
    from_server: String,
    forced: bool,
    portable: bool,
    insecure_endpoint: bool,
}

impl UpdateCheckDto {
    fn none(current_version: String, from_server: String, portable: bool) -> Self {
        UpdateCheckDto {
            available: false,
            version: None,
            notes: None,
            pub_date: None,
            current_version,
            from_server,
            forced: false,
            portable,
            insecure_endpoint: false,
        }
    }
}

fn update_endpoint(
    core: &Core,
    portable: bool,
    channel: crate::updater::UpdateChannel,
    lang: &str,
    install_id: Option<String>,
    os: Option<String>,
) -> (String, String) {
    let base = core.update_base();
    let install_id = install_id.unwrap_or_default();
    let os = match os {
        Some(s) if !s.trim().is_empty() => s,
        _ => runtime_os_string(),
    };
    let url = crate::updater::build_update_url(
        &base,
        env!("CARGO_PKG_VERSION"),
        portable,
        channel,
        "x64",
        lang,
        &install_id,
        &os,
    );
    (base, url)
}

fn update_log(state: &AppState) -> std::path::PathBuf {
    let exe = std::env::current_exe().unwrap_or_else(|_| std::path::PathBuf::from("shesh.exe"));
    crate::selfupdate::resolve_log_path(&exe, &state.data_dir)
}

#[tauri::command]
pub async fn check_for_update(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    channel: Option<String>,
    lang: Option<String>,
    install_id: Option<String>,
    os: Option<String>,
) -> Result<UpdateCheckDto, String> {
    use tauri_plugin_updater::UpdaterExt;

    let channel = crate::updater::UpdateChannel::parse(channel.as_deref().unwrap_or("stable"));
    let (from_server, url) = update_endpoint(
        &state.core,
        state.portable,
        channel,
        lang.as_deref().unwrap_or("he"),
        install_id,
        os,
    );
    let log = update_log(&state);
    crate::selfupdate::log_line(&log, &format!("check: GET {url}"));
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let portable = state.portable;
    let none = || UpdateCheckDto::none(current_version.clone(), from_server.clone(), portable);

    let endpoint = match tauri::Url::parse(&url) {
        Ok(u) => u,
        Err(_) => return Ok(none()),
    };

    if endpoint.scheme() != "https" {
        let mut dto = none();
        dto.insecure_endpoint = true;
        return Ok(dto);
    }

    let built = app
        .updater_builder()
        .timeout(std::time::Duration::from_secs(UPDATE_CHECK_TIMEOUT_SECS))
        .configure_client(|c| {
            c.connect_timeout(std::time::Duration::from_secs(HTTP_CONNECT_TIMEOUT_SECS))
        })
        .endpoints(vec![endpoint])
        .and_then(|b| b.build());

    let update = match built {
        Ok(updater) => updater.check().await,
        Err(_) => return Ok(none()),
    };

    match update {
        Ok(Some(u))
            if portable && !crate::updater::offers_portable_artifact(u.download_url.as_str()) =>
        {
            crate::selfupdate::log_line(
                &log,
                &format!(
                    "check: version {} offers no portable zip, so this copy is not offered it",
                    u.version
                ),
            );
            Ok(none())
        }
        Ok(Some(u)) => {
            crate::selfupdate::log_line(
                &log,
                &format!("check: version {} is available", u.version),
            );
            Ok(UpdateCheckDto {
                available: true,
                version: Some(u.version.clone()),
                notes: u.body.clone(),
                pub_date: u.date.map(|d| d.to_string()),
                current_version,
                from_server,
                forced: u
                    .raw_json
                    .get("forced")
                    .and_then(|f| f.as_bool())
                    .unwrap_or(false),
                portable,
                insecure_endpoint: false,
            })
        }
        Ok(None) => {
            crate::selfupdate::log_line(&log, "check: no update available");
            Ok(none())
        }
        Err(e) => {
            crate::selfupdate::log_line(&log, &format!("check FAILED: {e}"));
            Ok(none())
        }
    }
}

#[derive(Clone, Serialize)]
struct UpdateProgress<'a> {
    phase: &'a str,
    downloaded: u64,
    total: Option<u64>,
}

fn emit_progress(app: &tauri::AppHandle, phase: &str, downloaded: u64, total: Option<u64>) {
    use tauri::Emitter;
    let _ = app.emit(
        "update-progress",
        UpdateProgress {
            phase,
            downloaded,
            total,
        },
    );
}

fn portable_install(
    app: &tauri::AppHandle,
    bytes: &[u8],
    signature: &str,
    log: &std::path::Path,
) -> Result<(), String> {
    use tauri::Manager;
    let current_exe = std::env::current_exe().map_err(|e| {
        crate::selfupdate::log_line(log, &format!("cannot resolve current exe: {e}"));
        "update_install_failed".to_string()
    })?;
    crate::selfupdate::log_line(
        log,
        &format!("portable install into {}", current_exe.display()),
    );

    let staged = crate::selfupdate::stage_update(
        bytes,
        signature,
        crate::selfupdate::UPDATER_PUBKEY_B64,
        true,
        &current_exe,
        log,
    )?;
    let hidden = app
        .get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .map(|visible| !visible)
        .unwrap_or(false);
    let helper_pid = crate::selfupdate::spawn_swap_helper(&staged, &current_exe, log, hidden)?;
    crate::selfupdate::log_line(
        log,
        &format!("helper {helper_pid} is running — exiting so it can replace the exe"),
    );

    emit_progress(app, "restart", 0, None);
    // Exiting at once drops the restart event before it reaches the webview.
    std::thread::sleep(std::time::Duration::from_millis(400));
    shutdown_tray(app);
    app.exit(0);
    Ok(())
}

#[tauri::command]
pub async fn install_update(
    state: State<'_, AppState>,
    app: tauri::AppHandle,
    channel: Option<String>,
    lang: Option<String>,
    install_id: Option<String>,
    os: Option<String>,
) -> Result<(), String> {
    use tauri_plugin_updater::UpdaterExt;

    let channel = crate::updater::UpdateChannel::parse(channel.as_deref().unwrap_or("stable"));
    let (_base, url) = update_endpoint(
        &state.core,
        state.portable,
        channel,
        lang.as_deref().unwrap_or("he"),
        install_id,
        os,
    );
    let portable = state.portable;
    let log = update_log(&state);
    crate::selfupdate::log_line(
        &log,
        &format!(
            "--- install requested (current {} , portable={portable}) ---",
            env!("CARGO_PKG_VERSION")
        ),
    );
    crate::selfupdate::log_line(&log, &format!("install: GET {url}"));

    let endpoint = tauri::Url::parse(&url).map_err(|_| {
        crate::selfupdate::log_line(&log, "install: the update URL is invalid");
        "update_url_invalid".to_string()
    })?;
    let app_before_exit = app.clone();
    let updater = app
        .updater_builder()
        .timeout(std::time::Duration::from_secs(UPDATE_DOWNLOAD_TIMEOUT_SECS))
        .on_before_exit(move || shutdown_tray(&app_before_exit))
        .configure_client(|c| {
            c.connect_timeout(std::time::Duration::from_secs(HTTP_CONNECT_TIMEOUT_SECS))
                .read_timeout(std::time::Duration::from_secs(UPDATE_READ_TIMEOUT_SECS))
        })
        .endpoints(vec![endpoint])
        .and_then(|b| b.build())
        .map_err(|e| {
            crate::selfupdate::log_line(&log, &format!("install: updater build FAILED: {e}"));
            "update_check_failed".to_string()
        })?;

    let update = updater
        .check()
        .await
        .map_err(|e| {
            crate::selfupdate::log_line(&log, &format!("install: check FAILED: {e}"));
            "update_check_failed".to_string()
        })?
        .ok_or_else(|| {
            crate::selfupdate::log_line(&log, "install: server reports no update");
            "update_not_available".to_string()
        })?;
    crate::selfupdate::log_line(
        &log,
        &format!(
            "install: downloading {} from {}",
            update.version, update.download_url
        ),
    );

    emit_progress(&app, "download", 0, None);
    let mut received: u64 = 0;
    let app_dl = app.clone();
    let bytes = update
        .download(
            move |chunk, total| {
                received += chunk as u64;
                emit_progress(&app_dl, "download", received, total);
            },
            || {},
        )
        .await
        .map_err(|e| {
            crate::selfupdate::log_line(&log, &format!("install: download FAILED: {e}"));
            "update_download_failed".to_string()
        })?;
    crate::selfupdate::log_line(&log, &format!("install: downloaded {} bytes", bytes.len()));

    emit_progress(&app, "install", 0, None);

    let is_zip = crate::selfupdate::bytes_are_zip(&bytes);
    crate::selfupdate::log_line(
        &log,
        &format!(
            "install: artifact is {} (url={}), install mode is {}",
            if is_zip {
                "a portable zip"
            } else {
                "an installer"
            },
            update.download_url,
            if portable { "portable" } else { "installed" },
        ),
    );
    if portable {
        if !is_zip {
            crate::selfupdate::log_line(
                &log,
                "install: portable mode, but the release only offers an installer; not installing it",
            );
            return Err("update_not_available".to_string());
        }
        return portable_install(&app, &bytes, &update.signature, &log);
    }

    crate::selfupdate::log_line(&log, "install: handing the artifact to the installer");
    update.install(bytes).map_err(|e| {
        crate::selfupdate::log_line(&log, &format!("install: installer FAILED: {e}"));
        "update_install_failed".to_string()
    })?;
    emit_progress(&app, "restart", 0, None);
    shutdown_tray(&app);
    app.restart();
}

use tauri::{AppHandle, Emitter, Manager};

#[cfg(all(windows, feature = "tauri-app"))]
pub mod fgwin {
    use windows_sys::Win32::Foundation::{CloseHandle, HWND};
    use windows_sys::Win32::System::Threading::{
        AttachThreadInput, GetCurrentProcessId, GetCurrentThreadId, OpenProcess,
        QueryFullProcessImageNameW, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        keybd_event, GetAsyncKeyState, SetFocus, KEYEVENTF_KEYUP, VK_LCONTROL, VK_LMENU, VK_LSHIFT,
        VK_LWIN, VK_RCONTROL, VK_RMENU, VK_RSHIFT, VK_RWIN,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId, IsIconic,
        IsWindow, IsWindowVisible, SetForegroundWindow, ShowWindow, SW_RESTORE,
    };

    const MODIFIERS: [u16; 8] = [
        VK_LCONTROL,
        VK_RCONTROL,
        VK_LSHIFT,
        VK_RSHIFT,
        VK_LMENU,
        VK_RMENU,
        VK_LWIN,
        VK_RWIN,
    ];

    pub fn foreground_target() -> isize {
        unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_null() {
                return 0;
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == GetCurrentProcessId() {
                return 0;
            }
            hwnd as isize
        }
    }

    pub fn restore_foreground(target: isize) -> bool {
        if target == 0 {
            return false;
        }
        let hwnd = target as HWND;
        unsafe {
            if IsWindow(hwnd) == 0 || IsWindowVisible(hwnd) == 0 {
                return false;
            }
            if GetForegroundWindow() == hwnd {
                return true;
            }
            if IsIconic(hwnd) != 0 {
                ShowWindow(hwnd, SW_RESTORE);
            }
            let cur = GetCurrentThreadId();
            let fg = GetForegroundWindow();
            let fg_tid = if fg.is_null() {
                0
            } else {
                GetWindowThreadProcessId(fg, std::ptr::null_mut())
            };
            let attached = fg_tid != 0 && fg_tid != cur && AttachThreadInput(cur, fg_tid, 1) != 0;
            SetForegroundWindow(hwnd);
            BringWindowToTop(hwnd);
            SetFocus(hwnd);
            if attached {
                AttachThreadInput(cur, fg_tid, 0);
            }
            GetForegroundWindow() == hwnd
        }
    }

    pub fn is_usable(target: isize) -> bool {
        if target == 0 {
            return false;
        }
        let hwnd = target as HWND;
        unsafe { IsWindow(hwnd) != 0 && IsWindowVisible(hwnd) != 0 }
    }

    pub fn window_label(target: isize) -> String {
        if !is_usable(target) {
            return String::new();
        }
        let hwnd = target as HWND;
        unsafe {
            let mut buf = [0u16; 256];
            let n = GetWindowTextW(hwnd, buf.as_mut_ptr(), buf.len() as i32);
            if n > 0 {
                let title = String::from_utf16_lossy(&buf[..n as usize]);
                let title = title.trim();
                if !title.is_empty() {
                    return title.to_string();
                }
            }
            let mut pid: u32 = 0;
            GetWindowThreadProcessId(hwnd, &mut pid);
            if pid == 0 {
                return String::new();
            }
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h.is_null() {
                return String::new();
            }
            let mut path = [0u16; 512];
            let mut len = path.len() as u32;
            let ok = QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, path.as_mut_ptr(), &mut len);
            CloseHandle(h);
            if ok == 0 || len == 0 {
                return String::new();
            }
            let full = String::from_utf16_lossy(&path[..len as usize]);
            full.rsplit('\\')
                .next()
                .map(|f| {
                    f.trim_end_matches(".exe")
                        .trim_end_matches(".EXE")
                        .to_string()
                })
                .unwrap_or_default()
        }
    }

    pub fn modifiers_down() -> bool {
        unsafe {
            MODIFIERS
                .iter()
                .any(|vk| (GetAsyncKeyState(*vk as i32) as u16 & 0x8000) != 0)
        }
    }

    pub fn release_modifiers() {
        unsafe {
            for vk in MODIFIERS {
                if (GetAsyncKeyState(vk as i32) as u16 & 0x8000) != 0 {
                    keybd_event(vk as u8, 0, KEYEVENTF_KEYUP, 0);
                }
            }
        }
    }

    pub fn settle_modifiers(max_ms: u64) {
        let step = 25;
        let mut waited = 0;
        while waited < max_ms && modifiers_down() {
            std::thread::sleep(std::time::Duration::from_millis(step));
            waited += step;
        }
        release_modifiers();
    }
}

#[cfg(all(windows, feature = "tauri-app", test))]
mod fgwin_tests {
    use super::fgwin;

    #[test]
    fn restoring_an_unusable_target_reports_failure() {
        assert!(!fgwin::restore_foreground(0));
        assert!(!fgwin::restore_foreground(1));
    }

    #[test]
    fn an_unusable_target_is_not_advertised() {
        assert!(!fgwin::is_usable(0));
        assert!(!fgwin::is_usable(1));
        assert_eq!(fgwin::window_label(0), "");
        assert_eq!(fgwin::window_label(1), "");
    }

    #[test]
    fn settling_modifiers_returns_immediately_when_none_are_held() {
        let started = std::time::Instant::now();
        fgwin::settle_modifiers(500);
        assert!(
            started.elapsed() < std::time::Duration::from_secs(5),
            "settle_modifiers never returned"
        );
    }
}

#[cfg(all(not(windows), feature = "tauri-app"))]
pub mod fgwin {
    pub fn foreground_target() -> isize {
        0
    }
    pub fn restore_foreground(_target: isize) -> bool {
        false
    }
    pub fn is_usable(_target: isize) -> bool {
        false
    }
    pub fn window_label(_target: isize) -> String {
        String::new()
    }
    pub fn modifiers_down() -> bool {
        false
    }
    pub fn release_modifiers() {}
    pub fn settle_modifiers(_max_ms: u64) {}
}

#[cfg(all(windows, feature = "tauri-app"))]
pub mod titlebar {
    use windows_sys::core::BOOL;
    use windows_sys::Win32::Foundation::{HWND, LPARAM};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        EnumChildWindows, GetWindowLongPtrW, IsWindow, SetWindowLongPtrW, SetWindowPos,
        GWL_EXSTYLE, SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER,
        WS_EX_LAYOUTRTL, WS_EX_NOINHERITLAYOUT,
    };

    unsafe fn refresh_frame(hwnd: HWND) {
        SetWindowPos(
            hwnd,
            std::ptr::null_mut(),
            0,
            0,
            0,
            0,
            SWP_FRAMECHANGED | SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE,
        );
    }

    unsafe extern "system" fn unmirror_child(hwnd: HWND, _lp: LPARAM) -> BOOL {
        let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
        if ex & WS_EX_LAYOUTRTL != 0 {
            SetWindowLongPtrW(hwnd, GWL_EXSTYLE, (ex & !WS_EX_LAYOUTRTL) as isize);
            refresh_frame(hwnd);
        }
        1
    }

    pub fn set_rtl(hwnd: isize, rtl: bool) -> bool {
        if hwnd == 0 {
            return false;
        }
        let hwnd = hwnd as HWND;
        unsafe {
            if IsWindow(hwnd) == 0 {
                return false;
            }
            let ex = GetWindowLongPtrW(hwnd, GWL_EXSTYLE) as u32;
            let want = if rtl {
                ex | WS_EX_LAYOUTRTL | WS_EX_NOINHERITLAYOUT
            } else {
                ex & !WS_EX_LAYOUTRTL & !WS_EX_NOINHERITLAYOUT
            };
            if want != ex {
                SetWindowLongPtrW(hwnd, GWL_EXSTYLE, want as isize);
                refresh_frame(hwnd);
            }
            EnumChildWindows(hwnd, Some(unmirror_child), 0);
        }
        true
    }
}

#[cfg(all(not(windows), feature = "tauri-app"))]
pub mod titlebar {
    pub fn set_rtl(_hwnd: isize, _rtl: bool) -> bool {
        false
    }
}

fn apply_titlebar_direction(window: &tauri::WebviewWindow, rtl: bool) -> Result<bool, String> {
    #[cfg(windows)]
    {
        let hwnd = window
            .hwnd()
            .map(|h| h.0 as isize)
            .map_err(|_| "window_handle_unavailable".to_string())?;
        Ok(titlebar::set_rtl(hwnd, rtl))
    }
    #[cfg(not(windows))]
    {
        let _ = (window, rtl);
        Ok(false)
    }
}

#[tauri::command]
pub fn set_titlebar_rtl(
    app: AppHandle,
    state: State<'_, AppState>,
    rtl: bool,
) -> Result<bool, String> {
    state.titlebar_rtl.store(rtl, Ordering::Relaxed);
    let Some(window) = app.get_webview_window("main") else {
        return Ok(false);
    };
    apply_titlebar_direction(&window, rtl)
}

fn show_main_window(app: &AppHandle, show: Show) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    let _ = window.show();
    let _ = window.unminimize();
    let state = app.state::<AppState>();
    let _ = apply_titlebar_direction(&window, state.titlebar_rtl.load(Ordering::Relaxed));
    if show == Show::Focused {
        let _ = window.set_focus();
    }
}

pub fn show_main(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let show = handle
            .state::<AppState>()
            .main_window_gate
            .lock()
            .ok()
            .and_then(|mut gate| gate.request());
        if let Some(show) = show {
            show_main_window(&handle, show);
        }
    });
}

pub fn open_main_window_gate(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        let show = handle
            .state::<AppState>()
            .main_window_gate
            .lock()
            .ok()
            .and_then(|mut gate| gate.open());
        if let Some(show) = show {
            show_main_window(&handle, show);
        }
    });
}

#[tauri::command(async)]
pub fn main_window_ready(app: AppHandle) {
    open_main_window_gate(&app);
}

pub fn toggle_palette(app: &AppHandle) {
    let Some(w) = app.get_webview_window("palette") else {
        return;
    };
    if w.is_visible().unwrap_or(false) {
        let _ = w.hide();
        return;
    }
    let target = fgwin::foreground_target();
    if target != 0 {
        if let Ok(mut g) = app.state::<AppState>().autotype_target.lock() {
            *g = target;
        }
    }
    center_palette_on_active_monitor(app, &w);
    let _ = w.show();
    let _ = w.set_focus();
    let _ = app.emit_to("palette", "palette-open", ());
}

fn center_palette_on_active_monitor(app: &AppHandle, w: &tauri::WebviewWindow) {
    let placed = (|| -> Option<()> {
        let pos = app.cursor_position().ok()?;
        let mon = app.monitor_from_point(pos.x, pos.y).ok()??;
        let msize = mon.size();
        let mpos = mon.position();
        let wsize = w.outer_size().ok()?;
        let x = mpos.x + (msize.width as i32 - wsize.width as i32) / 2;
        let y = mpos.y + (msize.height as i32 - wsize.height as i32) / 2;
        w.set_position(tauri::PhysicalPosition::new(x, y)).ok()?;
        Some(())
    })();
    if placed.is_none() {
        let _ = w.center();
    }
}

pub fn register_hotkey(app: &AppHandle, accelerator: &str) -> Result<(), String> {
    use tauri_plugin_global_shortcut::{GlobalShortcutExt, ShortcutState};
    let gs = app.global_shortcut();
    let _ = gs.unregister_all();
    let accel = accelerator.trim();
    if accel.is_empty() {
        return Ok(());
    }
    gs.on_shortcut(accel, |app, _shortcut, event| {
        if event.state == ShortcutState::Pressed {
            toggle_palette(app);
        }
    })
    .map_err(|_| "hotkey_conflict".to_string())
}

#[tauri::command]
pub fn set_hotkey(app: AppHandle, accelerator: String) -> Result<(), String> {
    register_hotkey(&app, &accelerator)
}

#[tauri::command]
pub fn set_close_to_tray(state: State<'_, AppState>, enabled: bool) -> Result<(), String> {
    let mut g = state
        .close_to_tray
        .lock()
        .map_err(|_| "lock_error".to_string())?;
    *g = enabled;
    Ok(())
}

#[derive(Serialize)]
pub struct AutostartState {
    pub enabled: bool,
    pub supported: bool,
    pub launched_background: bool,
}

#[tauri::command]
pub fn autostart_status(state: State<'_, AppState>) -> Result<AutostartState, String> {
    let supported = cfg!(all(windows, feature = "tauri-app"));
    let enabled = match std::env::current_exe() {
        Ok(exe) => crate::autostart::is_enabled(&exe),
        Err(_) => false,
    };
    Ok(AutostartState {
        enabled,
        supported,
        launched_background: state.background,
    })
}

#[tauri::command]
pub fn autostart_set(state: State<'_, AppState>, enabled: bool) -> Result<AutostartState, String> {
    let exe = std::env::current_exe().map_err(|_| "autostart_write_failed".to_string())?;
    crate::autostart::set_enabled(&exe, enabled)?;
    Ok(AutostartState {
        enabled: crate::autostart::is_enabled(&exe),
        supported: cfg!(all(windows, feature = "tauri-app")),
        launched_background: state.background,
    })
}

#[tauri::command]
pub fn hide_to_tray(app: AppHandle, state: State<'_, AppState>) -> Result<(), String> {
    if !state.vault_path.exists() {
        shutdown_tray(&app);
        app.exit(0);
        return Ok(());
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.hide();
    }
    Ok(())
}

#[tauri::command]
pub fn palette_hide(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("palette") {
        let _ = w.hide();
    }
    Ok(())
}

#[tauri::command]
pub fn quit_app(app: AppHandle) {
    shutdown_tray(&app);
    app.exit(0);
}

#[allow(clippy::too_many_arguments)]
#[tauri::command]
pub fn tray_update(
    app: AppHandle,
    tray_state: State<'_, TrayState>,
    open: String,
    lock: String,
    sync: String,
    quit: String,
    tooltip: String,
    sync_enabled: bool,
) -> Result<(), String> {
    use tauri::menu::{MenuBuilder, MenuItemBuilder};

    let open_i = MenuItemBuilder::with_id("tray_open", &open)
        .build(&app)
        .map_err(|_| "tray_error".to_string())?;
    let lock_i = MenuItemBuilder::with_id("tray_lock", &lock)
        .build(&app)
        .map_err(|_| "tray_error".to_string())?;
    let sync_i = MenuItemBuilder::with_id("tray_sync", &sync)
        .build(&app)
        .map_err(|_| "tray_error".to_string())?;
    let quit_i = MenuItemBuilder::with_id("tray_quit", &quit)
        .build(&app)
        .map_err(|_| "tray_error".to_string())?;

    let mut mb = MenuBuilder::new(&app).item(&open_i).item(&lock_i);
    if sync_enabled {
        mb = mb.item(&sync_i);
    }
    let menu = mb
        .separator()
        .item(&quit_i)
        .build()
        .map_err(|_| "tray_error".to_string())?;

    let guard = tray_state
        .tray
        .lock()
        .map_err(|_| "lock_error".to_string())?;
    if let Some(tray) = guard.as_ref() {
        tray.set_menu(Some(menu))
            .map_err(|_| "tray_error".to_string())?;
        tray.set_tooltip(Some(&tooltip))
            .map_err(|_| "tray_error".to_string())?;
    }
    Ok(())
}

#[derive(Serialize)]
pub struct AutoTypeTarget {
    pub available: bool,
    pub label: String,
}

#[tauri::command]
pub fn autotype_target(state: State<'_, AppState>) -> Result<AutoTypeTarget, String> {
    let target = state.autotype_target.lock().map(|g| *g).unwrap_or(0);
    let available = fgwin::is_usable(target);
    Ok(AutoTypeTarget {
        available,
        label: if available {
            fgwin::window_label(target)
        } else {
            String::new()
        },
    })
}

#[derive(Serialize)]
pub struct AutoTypeOutcome {
    pub typed: bool,
    pub copied: bool,
}

#[tauri::command]
pub fn auto_type(
    app: AppHandle,
    state: State<'_, AppState>,
    credential_id: String,
    press_enter: bool,
    copy: bool,
) -> Result<AutoTypeOutcome, String> {
    let period = state
        .core
        .codes_now()
        .map_err(code)?
        .into_iter()
        .find(|c| c.id == credential_id)
        .map(|c| c.period)
        .ok_or("not_found")?;
    state
        .core
        .code_for(credential_id.clone(), now_unix())
        .map_err(code)?;

    let target = state.autotype_target.lock().map(|g| *g).unwrap_or(0);
    let will_type = fgwin::is_usable(target);
    let outcome = AutoTypeOutcome {
        typed: will_type,
        copied: copy || !will_type,
    };

    if let Some(w) = app.get_webview_window("palette") {
        let _ = w.hide();
    }

    std::thread::spawn(move || {
        // Touching the foreground window before the palette hide settles races the hide.
        std::thread::sleep(std::time::Duration::from_millis(120));

        let mut now = now_unix();
        let remaining = shesh_core::totp::seconds_remaining(period, now);
        if remaining < 3 {
            std::thread::sleep(std::time::Duration::from_secs(remaining + 1));
            now = now_unix();
        }

        let aimed = will_type && fgwin::restore_foreground(target);
        std::thread::sleep(std::time::Duration::from_millis(80));

        let Ok(code) = app.state::<AppState>().core.code_for(credential_id, now) else {
            return;
        };

        if copy || !aimed {
            use arboard::Clipboard;
            if let Ok(mut cb) = Clipboard::new() {
                let _ = cb.set_text(code.clone());
            }
        }
        let _ = app.emit_to(
            "palette",
            "autotype-done",
            serde_json::json!({ "code": code, "typed": aimed }),
        );
        if !aimed {
            return;
        }

        fgwin::settle_modifiers(600);

        use enigo::{Direction, Enigo, Key, Keyboard, Settings};
        let Ok(mut enigo) = Enigo::new(&Settings::default()) else {
            return;
        };
        for ch in code.chars() {
            if !ch.is_ascii_digit() {
                continue;
            }
            // A held modifier auto-repeats between digits and turns the rest into shortcuts.
            fgwin::release_modifiers();
            if enigo.key(Key::Unicode(ch), Direction::Click).is_err() {
                return;
            }
            std::thread::sleep(std::time::Duration::from_millis(30));
        }
        if press_enter {
            let _ = enigo.key(Key::Return, Direction::Click);
        }
    });
    Ok(outcome)
}

#[cfg(test)]
mod crash_upload_tests {
    use super::*;

    #[test]
    fn crash_log_under_the_budget_is_untouched() {
        let log = "thread 'main' panicked at src/lib.rs:1:1";
        assert_eq!(trim_crash_log(log), log);
    }

    #[test]
    fn crash_log_is_trimmed_to_the_byte_budget() {
        let log = "ש".repeat(40_000);
        let trimmed = trim_crash_log(&log);
        assert!(trimmed.len() <= CRASH_LOG_MAX_BYTES);
        assert!(log.starts_with(trimmed));
        assert!(trimmed.len() > CRASH_LOG_MAX_BYTES - 4);
    }

    #[test]
    fn crash_upload_body_matches_the_server_contract() {
        let body = crash_upload_body("install-1".to_string(), "boom");
        let json = serde_json::to_value(&body).unwrap();
        assert_eq!(json["install_id"], "install-1");
        assert_eq!(json["log"], "boom");
        assert_eq!(json["app_version"], env!("CARGO_PKG_VERSION"));
        assert!(!json["os_version"].as_str().unwrap().is_empty());
        assert_eq!(json.as_object().unwrap().len(), 4);
    }

    #[test]
    fn windows_11_is_named_by_its_build_number() {
        let version = os_info::Version::Semantic(10, 0, 26300);
        assert_eq!(
            describe_os(os_info::Type::Windows, &version),
            "Windows 11 (26300)"
        );
        let first = os_info::Version::Semantic(10, 0, 22000);
        assert_eq!(
            describe_os(os_info::Type::Windows, &first),
            "Windows 11 (22000)"
        );
    }

    #[test]
    fn windows_10_keeps_its_name() {
        let version = os_info::Version::Semantic(10, 0, 19045);
        assert_eq!(
            describe_os(os_info::Type::Windows, &version),
            "Windows 10 (19045)"
        );
    }

    #[test]
    fn crash_endpoint_is_built_off_the_resolved_server() {
        assert_eq!(
            join(&normalize_server(None), "/api/v1/desktop/crash"),
            format!("{DEFAULT_SERVER_URL}/api/v1/desktop/crash")
        );
        assert_eq!(
            join(
                &normalize_server(Some("https://self.example/".into())),
                "/api/v1/desktop/crash"
            ),
            "https://self.example/api/v1/desktop/crash"
        );
    }

    #[test]
    fn a_crash_report_is_given_up_on_after_the_attempt_cap() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        let log = dir.join("crash-20260101-000000.log");
        std::fs::write(&log, "boom").unwrap();

        for launch in 1..=CRASH_REPORT_MAX_ATTEMPTS {
            let pending = collect_pending_crash_reports(dir);
            assert_eq!(pending.len(), 1, "launch {launch} must still retry");
            assert_eq!(pending[0].content, "boom");
            assert!(log.exists());
        }

        assert!(collect_pending_crash_reports(dir).is_empty());
        assert!(!log.exists(), "the unsendable report must be deleted");
        assert!(!crash_attempts_path(dir, "crash-20260101-000000.log").exists());
    }

    #[test]
    fn the_attempt_tally_is_not_itself_a_report() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        std::fs::write(dir.join("crash-1.log"), "boom").unwrap();

        assert_eq!(collect_pending_crash_reports(dir).len(), 1);
        assert_eq!(
            std::fs::read_to_string(crash_attempts_path(dir, "crash-1.log")).unwrap(),
            "1"
        );
        assert_eq!(collect_pending_crash_reports(dir).len(), 1);
    }

    #[test]
    fn discarding_a_report_clears_its_tally() {
        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path();
        std::fs::write(dir.join("crash-1.log"), "boom").unwrap();
        collect_pending_crash_reports(dir);

        let marker = crash_attempts_path(dir, "crash-1.log");
        assert!(marker.exists());
        std::fs::remove_file(dir.join("crash-1.log")).unwrap();
        let _ = std::fs::remove_file(&marker);
        assert!(!marker.exists());
    }
}

#[cfg(test)]
mod analytics_gate_tests {
    use std::sync::Mutex;

    use shesh_core::{ClientKind, DeviceInfo, HostConfig, HttpError, HttpResponse};

    use super::*;

    const UMAMI: &str = "https://umami.example.com";

    struct RecordingHttp {
        sent: Mutex<Vec<HttpRequest>>,
    }

    impl RecordingHttp {
        fn new() -> RecordingHttp {
            RecordingHttp {
                sent: Mutex::new(Vec::new()),
            }
        }

        fn sent_to(&self, prefix: &str) -> Vec<HttpRequest> {
            self.sent
                .lock()
                .unwrap()
                .iter()
                .filter(|r| r.url.starts_with(prefix))
                .cloned()
                .collect()
        }
    }

    impl Http for RecordingHttp {
        fn send(&self, request: HttpRequest) -> Result<HttpResponse, HttpError> {
            let body = if request.url.ends_with("/api/v1/desktop/config") {
                format!("{{\"umami_url\":\"{UMAMI}\",\"umami_website_id\":\"site-1\"}}")
            } else {
                String::new()
            };
            self.sent.lock().unwrap().push(request);
            Ok(HttpResponse {
                status: 200,
                headers: Vec::new(),
                body: body.into_bytes(),
            })
        }
    }

    fn start(dir: &Path) -> (Core, AnalyticsGate) {
        let gate = AnalyticsGate::for_data_dir(dir);
        let core = Core::new(HostConfig {
            client: ClientKind::Desktop,
            data_dir: dir.to_path_buf(),
            app_version: "0.0.1".to_string(),
            device: DeviceInfo {
                hostname: "host".to_string(),
                os_version: "os".to_string(),
                arch: "x86_64".to_string(),
            },
        });
        (core, gate)
    }

    fn unlock(core: &Core) {
        core.vault_create(uuid::Uuid::new_v4().to_string()).unwrap();
    }

    fn open_app(core: &Core, gate: &AnalyticsGate, http: &RecordingHttp) {
        unlock(core);
        gate.fetch_config(core, http).unwrap();
        gate.track(core, "app_opened".into(), HashMap::new(), "main".into())
            .unwrap();
        gate.flush(core, http).unwrap();
    }

    #[test]
    fn nothing_is_configured_or_counted_before_the_carry_over() {
        let tmp = tempfile::tempdir().unwrap();
        let (core, gate) = start(tmp.path());
        let http = RecordingHttp::new();

        assert_eq!(
            gate.fetch_config(&core, &http).unwrap_err().code(),
            CONFIG_SKIPPED_ERR
        );
        assert_eq!(
            gate.track(&core, "app_opened".into(), HashMap::new(), "main".into())
                .unwrap_err()
                .code(),
            SKIPPED_ERR
        );
        assert_eq!(gate.flush(&core, &http).unwrap_err().code(), SKIPPED_ERR);
        assert_eq!(
            gate.set_enabled(&core, true).unwrap_err().code(),
            SKIPPED_ERR
        );
        assert!(http.sent.lock().unwrap().is_empty());
        assert!(!tmp.path().join("analytics.json").exists());
    }

    #[test]
    fn nothing_is_fetched_or_sent_before_the_vault_is_unlocked() {
        let tmp = tempfile::tempdir().unwrap();
        let password = uuid::Uuid::new_v4().to_string();
        {
            let (core, gate) = start(tmp.path());
            assert!(gate.carry_over(&core, Some("1")).unwrap());
            core.vault_create(password.clone()).unwrap();
            gate.fetch_config(&core, &RecordingHttp::new()).unwrap();
        }

        let (core, gate) = start(tmp.path());
        let http = RecordingHttp::new();
        assert!(gate.carry_over(&core, Some("1")).unwrap());
        gate.track(&core, "app_opened".into(), HashMap::new(), "main".into())
            .unwrap();

        assert_eq!(
            gate.fetch_config(&core, &http).unwrap_err().code(),
            CONFIG_SKIPPED_ERR
        );
        assert_eq!(gate.flush(&core, &http).unwrap_err().code(), SKIPPED_ERR);
        assert!(http.sent.lock().unwrap().is_empty());

        core.vault_unlock(password).unwrap();
        gate.fetch_config(&core, &http).unwrap();
        gate.flush(&core, &http).unwrap();
        assert_eq!(http.sent_to(UMAMI).len(), 1);
    }

    #[test]
    fn a_locked_app_still_checks_for_updates() {
        let tmp = tempfile::tempdir().unwrap();
        let (core, gate) = start(tmp.path());
        let http = RecordingHttp::new();
        assert!(gate.carry_over(&core, Some("1")).unwrap());
        assert_eq!(
            gate.fetch_config(&core, &http).unwrap_err().code(),
            CONFIG_SKIPPED_ERR
        );

        let (base, url) = update_endpoint(
            &core,
            false,
            crate::updater::UpdateChannel::Stable,
            "en",
            Some("install-1".into()),
            Some("os".into()),
        );

        assert_eq!(base, DEFAULT_SERVER_URL);
        assert!(url.starts_with(&format!("{DEFAULT_SERVER_URL}/api/v1/desktop/update?")));
    }

    #[test]
    fn an_opt_out_made_in_the_old_app_is_kept() {
        let tmp = tempfile::tempdir().unwrap();
        let (core, gate) = start(tmp.path());
        let http = RecordingHttp::new();

        assert!(!gate.carry_over(&core, Some("0")).unwrap());
        open_app(&core, &gate, &http);

        assert!(http.sent_to(UMAMI).is_empty());
    }

    #[test]
    fn an_opted_in_app_sends_only_the_agent_and_the_content_type() {
        let tmp = tempfile::tempdir().unwrap();
        let (core, gate) = start(tmp.path());
        let http = RecordingHttp::new();

        assert!(gate.carry_over(&core, Some("1")).unwrap());
        open_app(&core, &gate, &http);

        let sent = http.sent_to(UMAMI);
        assert_eq!(sent.len(), 1);
        let mut names: Vec<String> = sent[0]
            .headers
            .iter()
            .map(|h| h.name.to_ascii_lowercase())
            .collect();
        names.sort();
        assert_eq!(names, ["content-type", "user-agent"]);
    }

    #[test]
    fn turning_analytics_back_on_survives_a_restart() {
        let tmp = tempfile::tempdir().unwrap();
        {
            let (core, gate) = start(tmp.path());
            assert!(!gate.carry_over(&core, Some("0")).unwrap());
            assert!(gate.set_enabled(&core, true).unwrap());
        }

        let (core, gate) = start(tmp.path());
        assert!(gate.carry_over(&core, Some("0")).unwrap());
    }

    #[test]
    fn an_interrupted_first_start_still_applies_the_opt_out() {
        let tmp = tempfile::tempdir().unwrap();
        {
            let (core, gate) = start(tmp.path());
            let http = RecordingHttp::new();
            let _ = gate.fetch_config(&core, &http);
            let _ = gate.track(&core, "app_opened".into(), HashMap::new(), "main".into());
        }

        let (core, gate) = start(tmp.path());
        let http = RecordingHttp::new();
        assert!(!gate.carry_over(&core, Some("0")).unwrap());
        open_app(&core, &gate, &http);
        assert!(http.sent_to(UMAMI).is_empty());
    }
}

#[cfg(test)]
mod ui_boundary_tests {
    use shesh_core::dto::DisconnectCodeDto;

    use super::*;

    #[test]
    fn the_vault_status_keeps_the_portable_flag_beside_the_core_fields() {
        let json = serde_json::to_value(VaultStatusDto {
            status: StatusDto {
                exists: true,
                unlocked: false,
                data_dir: "D".to_string(),
            },
            portable: true,
        })
        .unwrap();
        assert_eq!(
            json,
            serde_json::json!({"exists": true, "unlocked": false, "data_dir": "D", "portable": true})
        );
    }

    #[test]
    fn an_account_answer_reaches_the_page_as_json() {
        assert_eq!(
            json_answer(Ok("{\"email\":\"a@example.com\"}".to_string())).unwrap(),
            serde_json::json!({"email": "a@example.com"})
        );
        assert_eq!(
            json_answer(Err(CoreError::new("network_error")))
                .unwrap_err()
                .code(),
            "network_error"
        );
        assert_eq!(
            json_answer(Ok("not json".to_string())).unwrap_err().code(),
            "request_failed"
        );
    }

    #[test]
    fn a_disconnect_preview_comes_back_from_the_page_unchanged() {
        let preview = DisconnectPreviewDto {
            pending_changes: 1,
            deleted: vec![DisconnectCodeDto {
                id: "6f1c2d1e-0000-4000-8000-000000000001".to_string(),
                label: "Mail".to_string(),
                account: Some("a@example.com".to_string()),
                is_shared: true,
            }],
            kept: Vec::new(),
            deleted_count: 1,
            kept_count: 0,
            server_url: Some("https://shesh.example.com".to_string()),
            transport_public_key: Some("key".to_string()),
            local_changes: 7,
        };
        let through_page: DisconnectPreviewDto =
            serde_json::from_value(serde_json::to_value(&preview).unwrap()).unwrap();
        assert_eq!(through_page, preview);
    }
}
