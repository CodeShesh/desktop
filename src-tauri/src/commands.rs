use std::path::PathBuf;
use std::sync::Mutex;
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::State;
use uuid::Uuid;

use crate::totp;
use crate::vault::{server_name_key, Credential, PendingEdits, Vault, VaultError};

const MIN_PASSWORD_LEN: usize = 8;
const DEFAULT_ALGORITHM: &str = crate::portable::DEFAULT_ALGORITHM;
const DEFAULT_DIGITS: u32 = crate::portable::DEFAULT_DIGITS;
const DEFAULT_PERIOD: u64 = crate::portable::DEFAULT_PERIOD;
const MAX_PERIOD: u64 = 120;

pub struct AppState {
    pub vault: Mutex<Option<Vault>>,
    pub data_dir: PathBuf,
    pub vault_path: PathBuf,
    pub portable: bool,
    pub background: bool,
    pub pending_link: Mutex<Option<PendingLink>>,
    pub needs_reauth: Mutex<bool>,
    pub close_to_tray: Mutex<bool>,
    pub update_base: Mutex<Option<String>>,
    pub install: Mutex<Option<crate::install::InstallState>>,
    pub last_server_contact: Mutex<u64>,
    pub autotype_target: Mutex<isize>,
    pub net: Mutex<NetState>,
    pub server_update_required: Mutex<bool>,
    pub last_activity: Mutex<Option<std::time::Instant>>,
}

#[derive(Default)]
pub struct NetState {
    pub sync: crate::sync::NetGate,
    pub heartbeat: crate::sync::NetGate,
    pub config: crate::sync::NetGate,
    pub health: crate::sync::NetHealth,
}

#[derive(Clone, Copy)]
pub enum NetDuty {
    Sync,
    Heartbeat,
    Config,
}

fn net_begin(state: &AppState, duty: NetDuty, forced: bool) -> bool {
    let now = now_unix();
    let Ok(mut g) = state.net.lock() else {
        return false;
    };
    let gate = match duty {
        NetDuty::Sync => &mut g.sync,
        NetDuty::Heartbeat => &mut g.heartbeat,
        NetDuty::Config => &mut g.config,
    };
    gate.try_begin(now, forced)
}

fn net_finish(state: &AppState, duty: NetDuty, reachable: bool) {
    let now = now_unix();
    let Ok(mut g) = state.net.lock() else {
        return;
    };
    {
        let gate = match duty {
            NetDuty::Sync => &mut g.sync,
            NetDuty::Heartbeat => &mut g.heartbeat,
            NetDuty::Config => &mut g.config,
        };
        gate.finish(now, reachable);
    }
    if reachable {
        g.health = crate::sync::NetHealth::default();
    } else {
        g.health.offline = true;
        g.health.consecutive_failures = g.health.consecutive_failures.saturating_add(1);
        let next = g.sync.next_allowed_at().max(g.heartbeat.next_allowed_at());
        g.health.next_retry_at = if next > now { next } else { 0 };
    }
}

fn net_observe(state: &AppState, reachable: bool) {
    let Ok(mut g) = state.net.lock() else {
        return;
    };
    if reachable {
        g.health = crate::sync::NetHealth::default();
    } else {
        g.health.offline = true;
    }
}

fn net_health(state: &AppState) -> crate::sync::NetHealth {
    state
        .net
        .lock()
        .map(|g| g.health.clone())
        .unwrap_or_default()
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

pub struct PendingLink {
    pub server_url: String,
    pub token: String,
    pub access_token: Option<String>,
    pub email: Option<String>,
    pub language: Option<String>,
    pub install_id: String,
    pub transport_private_key: String,
    pub transport_public_key: String,
    pub transport_server_public_key: Option<String>,
}

fn now_unix() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn map_vault_err(e: VaultError) -> String {
    match e {
        VaultError::FileExists => "vault_exists",
        VaultError::FileNotFound => "vault_not_found",
        VaultError::WrongPasswordOrCorrupt => "wrong_password",
        VaultError::Corrupt => "corrupt_vault",
        VaultError::NotFound => "not_found",
        VaultError::ReadOnly => "credential_read_only",
        VaultError::FolderNameTooLong => "folder_name_too_long",
        VaultError::FolderNameTaken => "folder_name_taken",
        VaultError::Kdf => "kdf_error",
        VaultError::Crypto => "crypto_error",
        VaultError::Serialization => "serialization_error",
        VaultError::Io(_) => "io_error",
    }
    .to_string()
}

fn lock_state(state: &AppState) -> Result<std::sync::MutexGuard<'_, Option<Vault>>, String> {
    state.vault.lock().map_err(|_| "lock_error".to_string())
}

fn touch_activity(state: &AppState) {
    if let Ok(mut last) = state.last_activity.lock() {
        *last = Some(std::time::Instant::now());
    }
}

fn clear_activity(state: &AppState) {
    if let Ok(mut last) = state.last_activity.lock() {
        *last = None;
    }
}

#[derive(Serialize)]
pub struct StatusDto {
    exists: bool,
    unlocked: bool,
    portable: bool,
    data_dir: String,
}

#[derive(Serialize)]
pub struct CredentialDto {
    id: Uuid,
    label: String,
    account: Option<String>,
    algorithm: String,
    digits: u32,
    period: u64,
    folder_ids: Vec<Uuid>,
    logo: Option<String>,
    server_id: Option<String>,
    is_shared: bool,
    shared_by: Option<String>,
    collection_ids: Vec<String>,
}

impl CredentialDto {
    fn from_cred(c: &Credential) -> Self {
        CredentialDto {
            id: c.id,
            label: c.label.clone(),
            account: c.account.clone(),
            algorithm: c.algorithm.clone(),
            digits: c.digits,
            period: c.period,
            folder_ids: c.folder_ids.clone(),
            logo: c.logo.clone(),
            server_id: c.server_id.clone(),
            is_shared: c.is_shared,
            shared_by: c.shared_by.clone(),
            collection_ids: c.collection_ids.clone(),
        }
    }
}

#[derive(Serialize)]
pub struct FolderDto {
    id: Uuid,
    name: String,
    position: i32,
}

#[derive(Serialize)]
pub struct CollectionDto {
    id: String,
    name: String,
}

#[derive(Serialize)]
pub struct DataDto {
    credentials: Vec<CredentialDto>,
    folders: Vec<FolderDto>,
    collections: Vec<CollectionDto>,
    organization_name: Option<String>,
}

#[derive(Serialize)]
pub struct CodeDto {
    id: Uuid,
    code: String,
    next_code: String,
    seconds_remaining: u64,
    period: u64,
}

#[derive(Deserialize)]
pub struct CredentialInput {
    label: String,
    #[serde(default)]
    account: Option<String>,
    secret_base32: String,
    #[serde(default)]
    algorithm: Option<String>,
    #[serde(default)]
    digits: Option<u32>,
    #[serde(default)]
    period: Option<u64>,
    #[serde(default)]
    folder_ids: Option<Vec<Uuid>>,
    #[serde(default)]
    logo: Option<String>,
}

#[derive(Deserialize)]
pub struct CredentialPatch {
    #[serde(default)]
    label: Option<String>,
    #[serde(default)]
    account: Option<String>,
    #[serde(default)]
    secret_base32: Option<String>,
    #[serde(default)]
    algorithm: Option<String>,
    #[serde(default)]
    digits: Option<u32>,
    #[serde(default)]
    period: Option<u64>,
    #[serde(default)]
    folder_ids: Option<Vec<Uuid>>,
    #[serde(default)]
    logo: Option<String>,
}

fn normalize_account(account: Option<String>) -> Option<String> {
    account.and_then(|a| {
        let t = a.trim().to_string();
        if t.is_empty() {
            None
        } else {
            Some(t)
        }
    })
}

fn normalize_logo(logo: Option<String>) -> Option<String> {
    logo.and_then(|l| {
        let t = l.trim().to_lowercase();
        if t.is_empty() || t == "generic" {
            None
        } else {
            Some(t)
        }
    })
}

fn validate_secret(secret: &str, algorithm: &str, digits: u32, period: u64) -> Result<(), String> {
    if !matches!(
        algorithm.to_ascii_uppercase().as_str(),
        "SHA1" | "SHA256" | "SHA512"
    ) {
        return Err("invalid_totp_algorithm".to_string());
    }
    if !(6..=8).contains(&digits) {
        return Err("invalid_totp_digits".to_string());
    }
    if !(1..=MAX_PERIOD).contains(&period) {
        return Err("invalid_totp_period".to_string());
    }
    totp::generate(secret, algorithm, digits, period, now_unix())
        .map(|_| ())
        .map_err(|_| "invalid_secret".to_string())
}

#[tauri::command]
pub fn vault_status(state: State<'_, AppState>) -> Result<StatusDto, String> {
    let guard = lock_state(&state)?;
    Ok(StatusDto {
        exists: state.vault_path.exists(),
        unlocked: guard.is_some(),
        portable: state.portable,
        data_dir: state.data_dir.to_string_lossy().to_string(),
    })
}

#[tauri::command]
pub fn vault_create(state: State<'_, AppState>, master_password: String) -> Result<(), String> {
    if master_password.chars().count() < MIN_PASSWORD_LEN {
        return Err("password_too_short".to_string());
    }
    let install = ensure_install(&state);
    let mut guard = lock_state(&state)?;
    let vault = Vault::create_with_install(&state.vault_path, &master_password, Some(install))
        .map_err(map_vault_err)?;
    *guard = Some(vault);
    drop(guard);
    touch_activity(&state);
    Ok(())
}

#[tauri::command]
pub fn vault_unlock(state: State<'_, AppState>, master_password: String) -> Result<(), String> {
    let mut guard = lock_state(&state)?;
    let mut vault = Vault::unlock(&state.vault_path, &master_password).map_err(map_vault_err)?;
    let usable_policy =
        crate::policy::usable_stored_policy(vault.client_policy().cloned(), vault.linked_user_id());
    vault.set_client_policy(usable_policy);
    *guard = Some(vault);
    drop(guard);
    touch_activity(&state);
    Ok(())
}

#[tauri::command]
pub fn vault_lock(state: State<'_, AppState>) -> Result<(), String> {
    let mut guard = lock_state(&state)?;
    *guard = None;
    drop(guard);
    clear_activity(&state);
    Ok(())
}

#[tauri::command]
pub fn list_data(state: State<'_, AppState>) -> Result<DataDto, String> {
    let guard = lock_state(&state)?;
    let vault = guard.as_ref().ok_or("locked")?;

    if vault.codes_locked(now_unix() as i64) {
        return Ok(DataDto {
            credentials: Vec::new(),
            folders: Vec::new(),
            collections: Vec::new(),
            organization_name: vault.linked_org_name().map(|s| s.to_string()),
        });
    }

    let credentials = vault
        .list_credentials()
        .iter()
        .map(|c| CredentialDto::from_cred(c))
        .collect();

    let mut folders: Vec<FolderDto> = vault
        .list_folders()
        .iter()
        .map(|f| FolderDto {
            id: f.id,
            name: f.name.clone(),
            position: f.position,
        })
        .collect();
    folders.sort_by_key(|f| f.position);

    let collections: Vec<CollectionDto> = vault
        .org_collections()
        .iter()
        .map(|c| CollectionDto {
            id: c.id.clone(),
            name: c.name.clone(),
        })
        .collect();

    Ok(DataDto {
        credentials,
        folders,
        collections,
        organization_name: vault.linked_org_name().map(|s| s.to_string()),
    })
}

#[tauri::command]
pub fn codes_now(state: State<'_, AppState>) -> Result<Vec<CodeDto>, String> {
    let guard = lock_state(&state)?;
    let vault = guard.as_ref().ok_or("locked")?;
    let now = now_unix();
    if vault.codes_locked(now as i64) {
        return Ok(Vec::new());
    }

    let mut out = Vec::new();
    for c in vault.list_credentials() {
        let code = totp::generate(&c.secret_base32, &c.algorithm, c.digits, c.period, now)
            .unwrap_or_else(|_| "-".repeat(c.digits as usize));
        let next_code = totp::generate(
            &c.secret_base32,
            &c.algorithm,
            c.digits,
            c.period,
            now + c.period,
        )
        .unwrap_or_else(|_| "-".repeat(c.digits as usize));
        out.push(CodeDto {
            id: c.id,
            code,
            next_code,
            seconds_remaining: totp::seconds_remaining(c.period, now),
            period: c.period,
        });
    }
    Ok(out)
}

pub(crate) fn credential_quota_left(vault: &Vault) -> Option<usize> {
    if !vault.is_linked() {
        return None;
    }
    crate::sync::credential_quota_remaining(
        vault.list_credentials().len(),
        vault.plan_max_credentials(),
    )
}

#[tauri::command]
pub fn credential_add(state: State<'_, AppState>, input: CredentialInput) -> Result<Uuid, String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;

    if credential_quota_left(vault) == Some(0) {
        return Err("credential_limit_reached".to_string());
    }

    let label = input.label.trim().to_string();
    if label.is_empty() {
        return Err("label_required".to_string());
    }
    let secret = input.secret_base32.trim().to_string();
    if secret.is_empty() {
        return Err("secret_required".to_string());
    }
    let algorithm = input
        .algorithm
        .unwrap_or_else(|| DEFAULT_ALGORITHM.to_string());
    let digits = input.digits.unwrap_or(DEFAULT_DIGITS);
    let period = input.period.unwrap_or(DEFAULT_PERIOD);

    validate_secret(&secret, &algorithm, digits, period)?;

    let cred = Credential {
        id: Uuid::nil(),
        label,
        account: normalize_account(input.account),
        secret_base32: secret,
        algorithm,
        digits,
        period,
        folder_ids: input.folder_ids.unwrap_or_default(),
        logo: normalize_logo(input.logo),
        server_id: None,
        created_at: 0,
        updated_at: 0,
        deleted: false,
        is_shared: false,
        shared_by: None,
        collection_ids: Vec::new(),
        server_revision: None,
        pending: PendingEdits::default(),
    };
    let id = vault.add_credential(cred);
    vault.save().map_err(map_vault_err)?;
    Ok(id)
}

#[tauri::command]
pub fn credential_update(
    state: State<'_, AppState>,
    id: Uuid,
    patch: CredentialPatch,
) -> Result<(), String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;

    let current = vault.get_credential(id).ok_or("not_found")?;

    if current.is_shared {
        let changed_label = patch
            .label
            .as_deref()
            .is_some_and(|l| l.trim() != current.label.trim());
        let changed_account = patch.account.as_deref().is_some_and(|a| {
            normalize_account(Some(a.to_string())).as_deref() != current.account.as_deref()
        });
        let changed_secret = patch
            .secret_base32
            .as_deref()
            .is_some_and(|s| s.trim() != current.secret_base32);
        let changed_logo = patch.logo.is_some()
            && normalize_logo(patch.logo.clone()).as_deref() != current.logo.as_deref();
        let changed_params = patch
            .algorithm
            .as_deref()
            .is_some_and(|a| a != current.algorithm)
            || patch.digits.is_some_and(|d| d != current.digits)
            || patch.period.is_some_and(|p| p != current.period);
        if changed_label || changed_account || changed_secret || changed_logo || changed_params {
            return Err("credential_read_only".to_string());
        }
    }

    let eff_algorithm = patch
        .algorithm
        .clone()
        .unwrap_or_else(|| current.algorithm.clone());
    let eff_digits = patch.digits.unwrap_or(current.digits);
    let eff_period = patch.period.unwrap_or(current.period);
    if patch.period.is_some_and(|p| p != current.period) && !(1..=MAX_PERIOD).contains(&eff_period)
    {
        return Err("invalid_totp_period".to_string());
    }
    if let Some(secret) = patch.secret_base32.as_ref() {
        let secret = secret.trim();
        if secret.is_empty() {
            return Err("secret_required".to_string());
        }
        validate_secret(secret, &eff_algorithm, eff_digits, eff_period)?;
    }

    vault
        .update_credential(id, |c| {
            if let Some(label) = patch.label {
                c.label = label.trim().to_string();
            }
            if let Some(account) = patch.account {
                c.account = normalize_account(Some(account));
            }
            if let Some(secret) = patch.secret_base32 {
                c.secret_base32 = secret.trim().to_string();
            }
            if let Some(algorithm) = patch.algorithm {
                c.algorithm = algorithm;
            }
            if let Some(digits) = patch.digits {
                c.digits = digits;
            }
            if let Some(period) = patch.period {
                c.period = period;
            }
            if let Some(folder_ids) = patch.folder_ids {
                c.folder_ids = folder_ids;
            }
            if patch.logo.is_some() {
                c.logo = normalize_logo(patch.logo);
            }
        })
        .map_err(map_vault_err)?;
    vault.save().map_err(map_vault_err)?;
    Ok(())
}

#[tauri::command]
pub fn credential_delete(state: State<'_, AppState>, id: Uuid) -> Result<(), String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;
    vault.remove_credential(id).map_err(map_vault_err)?;
    vault.save().map_err(map_vault_err)?;
    Ok(())
}

#[tauri::command]
pub fn credentials_bulk_folder(
    state: State<'_, AppState>,
    ids: Vec<Uuid>,
    folder_id: Option<Uuid>,
) -> Result<usize, String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;
    let changed = vault.bulk_set_folder(&ids, folder_id);
    if changed > 0 {
        vault.save().map_err(map_vault_err)?;
    }
    Ok(changed)
}

#[tauri::command]
pub fn credentials_bulk_delete(
    state: State<'_, AppState>,
    ids: Vec<Uuid>,
) -> Result<usize, String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;
    let changed = vault.bulk_remove_credentials(&ids);
    if changed > 0 {
        vault.save().map_err(map_vault_err)?;
    }
    Ok(changed)
}

#[tauri::command]
pub fn credential_reveal(
    state: State<'_, AppState>,
    id: Uuid,
    master_password: String,
) -> Result<String, String> {
    let guard = lock_state(&state)?;
    let vault = guard.as_ref().ok_or("locked")?;

    Vault::unlock(&state.vault_path, &master_password).map_err(map_vault_err)?;

    if vault.codes_locked(now_unix() as i64) {
        return Err(SERVER_CHECK_ERR.to_string());
    }

    let cred = vault.get_credential(id).ok_or("not_found")?;
    Ok(cred.secret_base32.clone())
}

#[tauri::command]
pub fn folder_add(state: State<'_, AppState>, name: String) -> Result<Uuid, String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;
    let name = server_name_key(&name).to_string();
    if name.is_empty() {
        return Err("folder_name_empty".to_string());
    }
    vault
        .check_folder_name(&name, None)
        .map_err(map_vault_err)?;
    let id = vault.add_folder(name);
    vault.save().map_err(map_vault_err)?;
    Ok(id)
}

#[tauri::command]
pub fn folder_rename(state: State<'_, AppState>, id: Uuid, name: String) -> Result<(), String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;
    let name = server_name_key(&name).to_string();
    if name.is_empty() {
        return Err("folder_name_empty".to_string());
    }
    vault
        .check_folder_name(&name, Some(id))
        .map_err(map_vault_err)?;
    vault.rename_folder(id, name).map_err(map_vault_err)?;
    vault.save().map_err(map_vault_err)?;
    Ok(())
}

#[tauri::command]
pub fn folder_delete(state: State<'_, AppState>, id: Uuid) -> Result<(), String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;
    vault.remove_folder(id).map_err(map_vault_err)?;
    vault.save().map_err(map_vault_err)?;
    Ok(())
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
    crate::qr::decode_qr_from_bytes(&bytes).map_err(|_| "qr_decode_failed".to_string())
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
            crate::qr::decode_qr_from_rgba(image.width(), image.height(), image.as_raw())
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
    crate::qr::decode_qr_from_rgba(img.width as u32, img.height as u32, &img.bytes)
        .map_err(|_| "qr_decode_failed".to_string())
}

#[tauri::command]
pub fn change_master_password(
    state: State<'_, AppState>,
    current: String,
    new: String,
) -> Result<(), String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;

    Vault::unlock(&state.vault_path, &current).map_err(map_vault_err)?;

    if new.chars().count() < MIN_PASSWORD_LEN {
        return Err("password_too_short".to_string());
    }
    vault.change_master_password(&new).map_err(map_vault_err)?;
    Ok(())
}

#[derive(Serialize, Deserialize)]
pub struct ImportItemDto {
    pub label: String,
    pub account: Option<String>,
    pub secret_base32: String,
    pub logo: Option<String>,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub algorithm: Option<String>,
    #[serde(default)]
    pub digits: Option<u32>,
    #[serde(default)]
    pub period: Option<u64>,
}

impl From<crate::portable::ImportItem> for ImportItemDto {
    fn from(i: crate::portable::ImportItem) -> Self {
        ImportItemDto {
            label: i.label,
            account: i.account,
            secret_base32: i.secret_base32,
            logo: i.logo,
            tags: i.tags,
            algorithm: i.algorithm,
            digits: i.digits,
            period: i.period,
        }
    }
}

#[derive(Serialize)]
pub struct ImportResultDto {
    pub imported: u32,
    pub skipped: u32,
    pub folders_created: u32,
    pub limit_skipped: u32,
    pub limit_max: Option<i64>,
}

#[tauri::command]
pub fn vault_export(
    state: State<'_, AppState>,
    master_password: String,
    format: String,
    path: String,
    export_password: Option<String>,
) -> Result<u32, String> {
    let guard = lock_state(&state)?;
    let vault = guard.as_ref().ok_or("locked")?;

    if crate::policy::forbids_export(vault.client_policy()) {
        return Err("export_forbidden_by_org".to_string());
    }

    Vault::unlock(&state.vault_path, &master_password).map_err(map_vault_err)?;

    let creds = vault.list_credentials();
    let content = match format.as_str() {
        "aegis-encrypted" => {
            let password = export_password.unwrap_or_default();
            crate::portable::export_aegis_encrypted(&creds, &password)
                .map_err(|e| e.code().to_string())?
        }
        "json" => crate::portable::export_json(&creds),
        "uri" => crate::portable::export_uris(&creds),
        "csv" => crate::portable::export_csv(&creds),
        _ => return Err("invalid_export_format".to_string()),
    };

    std::fs::write(&path, content.as_bytes()).map_err(|_| "io_error".to_string())?;
    Ok(creds.len() as u32)
}

fn set_server_update_required(state: &AppState, value: bool) {
    if let Ok(mut g) = state.server_update_required.lock() {
        *g = value;
    }
}

fn server_update_required(state: &AppState) -> bool {
    state
        .server_update_required
        .lock()
        .map(|g| *g)
        .unwrap_or(false)
}

#[derive(Serialize, Default)]
pub struct PolicyStatusDto {
    locked: bool,
    managed: bool,
    org_name: String,
    policy_version: i64,
    fail_closed: bool,
    require_account_link: bool,
    require_passcode: bool,
    forbid_export: bool,
    max_autolock_minutes: Option<i64>,
    min_app_version: Option<String>,
    require_server_check: bool,
    offline_grace_hours: Option<u32>,
    last_server_check: Option<i64>,
    codes_locked: bool,
    server_denied: bool,
    update_required: bool,
    current_version: String,
}

fn policy_status_for(state: &AppState) -> Result<PolicyStatusDto, String> {
    let current_version = env!("CARGO_PKG_VERSION").to_string();
    let server_says_update = server_update_required(state);
    let guard = lock_state(state)?;
    let vault = match guard.as_ref() {
        Some(v) => v,
        None => {
            return Ok(PolicyStatusDto {
                locked: true,
                update_required: server_says_update,
                current_version,
                ..Default::default()
            })
        }
    };

    let stored = vault.client_policy();
    let policies = crate::policy::effective_policies(stored);
    let payload = stored.and_then(|s| s.payload.as_ref());
    Ok(PolicyStatusDto {
        locked: false,
        managed: policies.is_some(),
        org_name: payload.map(|p| p.org_name.clone()).unwrap_or_default(),
        policy_version: payload.map(|p| p.policy_version).unwrap_or(0),
        fail_closed: stored.map(|s| s.fail_closed).unwrap_or(false),
        require_account_link: policies
            .as_ref()
            .map(|p| p.require_account_link)
            .unwrap_or(false),
        require_passcode: policies
            .as_ref()
            .map(|p| p.require_passcode)
            .unwrap_or(false),
        forbid_export: policies.as_ref().map(|p| p.forbid_export).unwrap_or(false),
        max_autolock_minutes: policies.as_ref().and_then(|p| p.max_autolock_minutes),
        min_app_version: policies.as_ref().and_then(|p| p.min_app_version.clone()),
        require_server_check: policies
            .as_ref()
            .map(|p| p.require_server_check)
            .unwrap_or(false),
        offline_grace_hours: policies.as_ref().and_then(|p| p.offline_grace_hours),
        last_server_check: vault.last_server_check(),
        codes_locked: vault.codes_locked(now_unix() as i64),
        server_denied: vault.server_denied(),
        update_required: server_says_update
            || crate::policy::update_required(stored, &current_version),
        current_version,
    })
}

#[tauri::command]
pub fn policy_status(state: State<'_, AppState>) -> Result<PolicyStatusDto, String> {
    policy_status_for(&state)
}

#[derive(Serialize)]
pub struct AutolockDto {
    minutes: i64,
    ceiling: Option<i64>,
}

fn autolock_dto(vault: &Vault) -> AutolockDto {
    AutolockDto {
        minutes: vault.autolock_minutes(),
        ceiling: crate::policy::autolock_ceiling(vault.client_policy()),
    }
}

#[tauri::command]
pub fn autolock_get(state: State<'_, AppState>) -> Result<AutolockDto, String> {
    let guard = lock_state(&state)?;
    let vault = guard.as_ref().ok_or("locked")?;
    Ok(autolock_dto(vault))
}

#[tauri::command]
pub fn autolock_set(state: State<'_, AppState>, minutes: i64) -> Result<AutolockDto, String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;
    vault.set_autolock_minutes(minutes);
    vault.save().map_err(map_vault_err)?;
    Ok(autolock_dto(vault))
}

#[tauri::command]
pub fn activity_ping(state: State<'_, AppState>) {
    touch_activity(&state);
}

pub fn autolock_watchdog_tick(app: &AppHandle) {
    let Some(state) = app.try_state::<AppState>() else {
        return;
    };
    let Ok(mut guard) = state.vault.lock() else {
        return;
    };
    let Some(vault) = guard.as_ref() else {
        return;
    };
    let minutes = vault.autolock_minutes();

    let now = std::time::Instant::now();
    let idle = {
        let Ok(mut last) = state.last_activity.lock() else {
            return;
        };
        match *last {
            Some(at) => now.saturating_duration_since(at),
            None => {
                *last = Some(now);
                return;
            }
        }
    };

    if !crate::autolock::should_lock(idle, minutes) {
        return;
    }

    *guard = None;
    drop(guard);
    clear_activity(&state);

    use tauri::Emitter;
    let _ = app.emit_to("main", "vault-locked", ());
}

#[tauri::command]
pub fn import_parse_text(text: String) -> Result<Vec<ImportItemDto>, String> {
    Ok(crate::portable::parse_import(&text)
        .into_iter()
        .map(Into::into)
        .collect())
}

#[derive(Serialize, Debug, PartialEq)]
pub struct OtpauthFieldsDto {
    label: String,
    account: String,
    secret_base32: String,
    algorithm: String,
    digits: u32,
    period: u64,
}

#[tauri::command]
pub fn otpauth_link_fields(text: String) -> Result<Option<OtpauthFieldsDto>, String> {
    let Some(link) = crate::portable::read_otpauth_uri(text.trim()) else {
        return Ok(None);
    };
    let algorithm = link.algorithm.map_or_else(
        || crate::portable::DEFAULT_ALGORITHM.to_string(),
        |a| a.trim().to_ascii_uppercase(),
    );
    let digits = match link.digits {
        Some(d) => d
            .trim()
            .parse()
            .map_err(|_| "invalid_totp_digits".to_string())?,
        None => crate::portable::DEFAULT_DIGITS,
    };
    let period = match link.period {
        Some(p) => p
            .trim()
            .parse()
            .map_err(|_| "invalid_totp_period".to_string())?,
        None => crate::portable::DEFAULT_PERIOD,
    };
    validate_secret(&link.secret, &algorithm, digits, period)?;
    Ok(Some(OtpauthFieldsDto {
        label: link.label,
        account: link.account,
        secret_base32: link.secret,
        algorithm,
        digits,
        period,
    }))
}

#[tauri::command]
pub fn import_parse_file(path: String) -> Result<Vec<ImportItemDto>, String> {
    let is_image = std::path::Path::new(&path)
        .extension()
        .and_then(|e| e.to_str())
        .map(|e| {
            matches!(
                e.to_ascii_lowercase().as_str(),
                "png" | "jpg" | "jpeg" | "webp" | "bmp" | "gif"
            )
        })
        .unwrap_or(false);

    if is_image {
        let bytes = std::fs::read(&path).map_err(|_| "io_error".to_string())?;
        let payloads =
            crate::qr::decode_qr_from_bytes(&bytes).map_err(|_| "qr_decode_failed".to_string())?;
        return Ok(import_parse_payloads(&payloads));
    }

    let content = std::fs::read_to_string(&path).map_err(|_| "io_error".to_string())?;
    if crate::portable::is_aegis_encrypted(&content) {
        return Err("import_password_required".to_string());
    }
    Ok(crate::portable::parse_import(&content)
        .into_iter()
        .map(Into::into)
        .collect())
}

#[tauri::command]
pub fn import_parse_encrypted_file(
    path: String,
    password: String,
) -> Result<Vec<ImportItemDto>, String> {
    let content = std::fs::read_to_string(&path).map_err(|_| "io_error".to_string())?;
    Ok(crate::portable::parse_aegis_encrypted(&content, &password)
        .map_err(|e| e.code().to_string())?
        .into_iter()
        .map(Into::into)
        .collect())
}

fn import_parse_payloads(payloads: &[String]) -> Vec<ImportItemDto> {
    crate::portable::parse_import(&payloads.join("\n"))
        .into_iter()
        .map(Into::into)
        .collect()
}

#[tauri::command]
pub fn vault_import(
    state: State<'_, AppState>,
    items: Vec<ImportItemDto>,
    skip_duplicates: bool,
) -> Result<ImportResultDto, String> {
    let mut guard = lock_state(&state)?;
    let vault = guard.as_mut().ok_or("locked")?;
    let quota = credential_quota_left(vault);
    let max = if quota.is_some() {
        vault.plan_max_credentials()
    } else {
        None
    };
    import_into_vault(vault, items, skip_duplicates, quota, max)
}

pub(crate) fn import_into_vault(
    vault: &mut Vault,
    items: Vec<ImportItemDto>,
    skip_duplicates: bool,
    quota: Option<usize>,
    limit_max: Option<i64>,
) -> Result<ImportResultDto, String> {
    let mut seen: HashSet<(String, String)> = HashSet::new();
    for c in vault.list_credentials() {
        seen.insert((
            c.secret_base32.replace(' ', "").to_uppercase(),
            c.label.trim().to_lowercase(),
        ));
    }

    let mut tag_folders: HashMap<String, Uuid> = HashMap::new();
    let mut folders_created = 0u32;
    let wanted_tags: Vec<String> = {
        let mut seen_tags: HashSet<String> = HashSet::new();
        let mut out = Vec::new();
        for item in &items {
            for tag in &item.tags {
                let tag = server_name_key(tag);
                if !tag.is_empty() && seen_tags.insert(tag.to_string()) {
                    out.push(tag.to_string());
                }
            }
        }
        out
    };
    if !wanted_tags.is_empty() {
        let existing: Vec<(String, Uuid)> = vault
            .list_folders()
            .iter()
            .map(|f| (f.name.clone(), f.id))
            .collect();
        for tag in &wanted_tags {
            match existing
                .iter()
                .find(|(name, _)| server_name_key(name) == tag)
            {
                Some((_, id)) => {
                    tag_folders.insert(tag.clone(), *id);
                }
                None => {
                    let id = vault.add_folder(tag.clone());
                    tag_folders.insert(tag.clone(), id);
                    folders_created += 1;
                }
            }
        }
    }

    let mut imported = 0u32;
    let mut skipped = 0u32;
    let mut limit_skipped = 0u32;
    let mut quota_left = quota;
    let mut changed = folders_created > 0;

    for item in items {
        let label = item.label.trim().to_string();
        let secret = item.secret_base32.replace(' ', "").to_uppercase();
        if label.is_empty() || secret.is_empty() {
            skipped += 1;
            continue;
        }
        let algorithm = item
            .algorithm
            .as_deref()
            .and_then(crate::portable::normalize_algorithm)
            .unwrap_or_else(|| DEFAULT_ALGORITHM.to_string());
        let digits = item
            .digits
            .and_then(|d| crate::portable::normalize_digits(&d.to_string()))
            .unwrap_or(DEFAULT_DIGITS);
        let period = item
            .period
            .and_then(|p| crate::portable::normalize_period(&p.to_string()))
            .unwrap_or(DEFAULT_PERIOD);
        if validate_secret(&secret, &algorithm, digits, period).is_err() {
            skipped += 1;
            continue;
        }
        let key = (secret.clone(), label.to_lowercase());
        if skip_duplicates && seen.contains(&key) {
            skipped += 1;
            continue;
        }
        if let Some(left) = quota_left {
            if left == 0 {
                limit_skipped += 1;
                continue;
            }
            quota_left = Some(left - 1);
        }
        seen.insert(key);

        let mut folder_ids: Vec<Uuid> = Vec::new();
        for tag in &item.tags {
            if let Some(id) = tag_folders.get(server_name_key(tag)) {
                if !folder_ids.contains(id) {
                    folder_ids.push(*id);
                }
            }
        }

        let cred = Credential {
            id: Uuid::nil(),
            label,
            account: normalize_account(item.account),
            secret_base32: secret,
            algorithm,
            digits,
            period,
            folder_ids,
            logo: normalize_logo(item.logo),
            server_id: None,
            created_at: 0,
            updated_at: 0,
            deleted: false,
            is_shared: false,
            shared_by: None,
            collection_ids: Vec::new(),
            server_revision: None,
            pending: PendingEdits::default(),
        };
        vault.add_credential(cred);
        imported += 1;
        changed = true;
    }

    if changed {
        vault.save().map_err(map_vault_err)?;
    }
    Ok(ImportResultDto {
        imported,
        skipped,
        folders_created,
        limit_skipped,
        limit_max: if limit_skipped > 0 { limit_max } else { None },
    })
}

use serde::de::DeserializeOwned;
use serde_json::json;
use std::collections::{HashMap, HashSet};

use crate::sync::{self, CredentialPush, FolderPush, SyncPullResponse};

const DEFAULT_SERVER_URL: &str = "https://shesh.net";

const LOOPBACK_HOSTS: [&str; 3] = ["localhost", "127.0.0.1", "::1"];

fn vet_link_origin(server_url: Option<String>) -> Result<String, String> {
    let typed = server_url.as_deref().map(str::trim).unwrap_or_default();
    let needs_scheme = !typed.is_empty() && !typed.contains("://");

    let normalized = normalize_server(server_url);
    let candidate = if needs_scheme {
        format!("https://{normalized}")
    } else {
        normalized
    };

    let parsed = tauri::Url::parse(&candidate).map_err(|_| "server_url_invalid".to_string())?;
    let host = parsed
        .host_str()
        .ok_or_else(|| "server_url_invalid".to_string())?;
    let loopback = LOOPBACK_HOSTS.contains(&host.trim_start_matches('[').trim_end_matches(']'));
    match parsed.scheme() {
        "https" => Ok(candidate),
        "http" if loopback => Ok(candidate),
        _ => Err("server_url_insecure".to_string()),
    }
}

const HTTP_TIMEOUT_SECS: u64 = 15;

const HTTP_CONNECT_TIMEOUT_SECS: u64 = 5;

const UPDATE_CHECK_TIMEOUT_SECS: u64 = 15;

const UPDATE_DOWNLOAD_TIMEOUT_SECS: u64 = 30 * 60;

const UPDATE_READ_TIMEOUT_SECS: u64 = 60;

enum HttpErr {
    Unauthorized,
    Unlinked,
    NotFound,
    LimitReached,
    UpdateRequired,
    AccountDenied,
    Transport,
    TransportKeyRequired,
    TransportDowngraded,
    Other,
}

pub(crate) const LIMIT_ERR: &str = "credential_limit_reached";

pub(crate) const UPDATE_REQUIRED_ERR: &str = "app_update_required";

const UNLINKED_ERR: &str = "desktop_unlinked";

pub(crate) const SERVER_CHECK_ERR: &str = "server_check_required_by_org";

pub(crate) const ACCOUNT_DENIED_ERR: &str = "account_access_denied";

pub(crate) const TRANSPORT_ERR: &str = "sync_transport_failed";

fn apply_account_denied(state: &AppState) {
    let mut guard = match state.vault.lock() {
        Ok(g) => g,
        Err(_) => return,
    };
    if let Some(v) = guard.as_mut() {
        if !crate::policy::requires_server_check(v.client_policy()) {
            return;
        }
        v.set_server_denied(true);
        crate::sync::wipe_org_material(v.data_mut(), now_unix() as i64, &[]);
        let _ = v.save();
    }
}

fn asks_for_relink(status: u16, body: &str) -> bool {
    status == 409 && body.contains("desktop_transport_key_required")
}

fn require_relink(state: &AppState) -> String {
    set_needs_reauth(state, true);
    "reauth_required".to_string()
}

fn classify_plain(status: u16, body: &str) -> HttpErr {
    match status {
        401 => {
            if crate::sync::wipes_account_data(Some(status), body) {
                HttpErr::Unlinked
            } else {
                HttpErr::Unauthorized
            }
        }
        403 => {
            if body.contains(LIMIT_ERR) {
                HttpErr::LimitReached
            } else if crate::sync::server_denies_account(Some(status), body) {
                HttpErr::AccountDenied
            } else {
                HttpErr::Other
            }
        }
        404 => HttpErr::NotFound,
        _ if asks_for_relink(status, body) => HttpErr::TransportKeyRequired,
        426 => HttpErr::UpdateRequired,
        _ => HttpErr::Other,
    }
}

fn http_client() -> reqwest::blocking::Client {
    http_client_builder()
        .build()
        .unwrap_or_else(|_| reqwest::blocking::Client::new())
}

fn http_client_builder() -> reqwest::blocking::ClientBuilder {
    let mut headers = reqwest::header::HeaderMap::new();
    headers.insert(
        "X-App-Version",
        reqwest::header::HeaderValue::from_static(env!("CARGO_PKG_VERSION")),
    );
    if let Ok(key_ids) =
        reqwest::header::HeaderValue::from_str(&crate::policy::trusted_policy_key_ids())
    {
        headers.insert(crate::policy::POLICY_KEY_IDS_HEADER, key_ids);
    }
    reqwest::blocking::Client::builder()
        .timeout(std::time::Duration::from_secs(HTTP_TIMEOUT_SECS))
        .connect_timeout(std::time::Duration::from_secs(HTTP_CONNECT_TIMEOUT_SECS))
        .default_headers(headers)
}

#[cfg(feature = "tauri-app")]
async fn off_thread<T, F>(f: F) -> Result<T, String>
where
    F: FnOnce() -> T + Send + 'static,
    T: Send + 'static,
{
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|_| "task_failed".to_string())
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

struct TransportCtx {
    device_private_key: String,
    server_public_key: String,
    device_id: String,
}

fn transport_snapshot(state: &AppState) -> Option<TransportCtx> {
    let (device_private_key, server_public_key) = {
        let g = state.vault.lock().ok()?;
        let v = g.as_ref()?;
        (
            v.transport_private_key()?.to_string(),
            v.transport_server_public_key()?.to_string(),
        )
    };
    let device_id = ensure_install(state).install_id;
    if device_id.is_empty() {
        return None;
    }
    Some(TransportCtx {
        device_private_key,
        server_public_key,
        device_id,
    })
}

fn sealed_transport(state: &AppState) -> Result<TransportCtx, String> {
    transport_snapshot(state).ok_or_else(|| require_relink(state))
}

fn api_exchange(
    client: &reqwest::blocking::Client,
    server: &str,
    method: &str,
    path: &str,
    token: &str,
    body: Option<&serde_json::Value>,
    tp: &TransportCtx,
) -> Result<(u16, String), HttpErr> {
    let url = join(server, path);
    let mut req = match method {
        "GET" => client.get(url),
        "POST" => client.post(url),
        "PUT" => client.put(url),
        "PATCH" => client.patch(url),
        "DELETE" => client.delete(url),
        _ => return Err(HttpErr::Other),
    };
    req = req
        .bearer_auth(token)
        .header(crate::sync::WITHHELD_SUPPORT_HEADER, "1");

    let nonce = crate::transport::new_request_nonce();
    req = req
        .header(
            crate::transport::TRANSPORT_HEADER,
            crate::transport::SEALED_V1,
        )
        .header(crate::transport::NONCE_HEADER, &nonce);
    if let Some(value) = body {
        let plain = serde_json::to_vec(value).map_err(|_| HttpErr::Other)?;
        let aad = crate::transport::request_aad(method, path, &tp.device_id, &nonce);
        let envelope =
            crate::transport::seal_request(&tp.server_public_key, "application/json", &plain, &aad)
                .map_err(|_| HttpErr::Other)?;
        req = req
            .header(
                crate::transport::CONTENT_HEADER,
                crate::transport::SEALED_V1,
            )
            .json(&envelope);
    }

    let resp = req.send().map_err(|_| HttpErr::Transport)?;
    let status = resp.status().as_u16();
    let sealed = resp
        .headers()
        .get("x-shesh-transport")
        .and_then(|v| v.to_str().ok())
        == Some(crate::transport::SEALED_V1);
    let raw = resp.text().unwrap_or_default();

    if sealed {
        let envelope: serde_json::Value =
            serde_json::from_str(&raw).map_err(|_| HttpErr::TransportDowngraded)?;
        let aad = crate::transport::response_aad(method, path, status, &tp.device_id, &nonce);
        let (_media, plain) =
            crate::transport::open_response(&tp.device_private_key, &envelope, &aad)
                .map_err(|_| HttpErr::TransportDowngraded)?;
        let text = String::from_utf8(plain).map_err(|_| HttpErr::TransportDowngraded)?;
        return Ok((status, text));
    }
    if (200..300).contains(&status) && !raw.is_empty() {
        return Err(HttpErr::TransportDowngraded);
    }
    Ok((status, raw))
}

fn api_get_json<T: DeserializeOwned>(
    client: &reqwest::blocking::Client,
    server: &str,
    path: &str,
    token: &str,
    tp: &TransportCtx,
) -> Result<T, HttpErr> {
    let (status, body) = api_exchange(client, server, "GET", path, token, None, tp)?;
    match status {
        200..=299 => serde_json::from_str(&body).map_err(|_| HttpErr::Other),
        _ => Err(classify_plain(status, &body)),
    }
}

fn api_send_json(
    client: &reqwest::blocking::Client,
    server: &str,
    method: &str,
    path: &str,
    token: &str,
    body: Option<&serde_json::Value>,
    tp: &TransportCtx,
) -> Result<serde_json::Value, HttpErr> {
    let (status, text) = api_exchange(client, server, method, path, token, body, tp)?;
    match status {
        200..=299 => Ok(serde_json::from_str(&text).unwrap_or(serde_json::Value::Null)),
        _ => Err(classify_plain(status, &text)),
    }
}

enum RefreshOutcome {
    Token {
        token: String,
        server_public_key: Option<String>,
    },
    Unlinked,
    Refused,
    Unreachable,
    Downgraded,
}

fn refresh_token(
    client: &reqwest::blocking::Client,
    server: &str,
    token: &str,
    tp: &TransportCtx,
) -> RefreshOutcome {
    let (status, body) = match api_exchange(
        client,
        server,
        "POST",
        "/api/auth/desktop/refresh",
        token,
        None,
        tp,
    ) {
        Ok(answer) => answer,
        Err(HttpErr::Transport) => return RefreshOutcome::Unreachable,
        Err(HttpErr::TransportDowngraded) => return RefreshOutcome::Downgraded,
        Err(_) => return RefreshOutcome::Refused,
    };
    if status == 401 {
        return if crate::sync::wipes_account_data(Some(status), &body) {
            RefreshOutcome::Unlinked
        } else {
            RefreshOutcome::Refused
        };
    }
    if !(200..300).contains(&status) {
        return RefreshOutcome::Refused;
    }
    let parsed: Option<serde_json::Value> = serde_json::from_str(&body).ok();
    match parsed.as_ref().and_then(|b| {
        b.get("access_token")
            .and_then(|t| t.as_str())
            .map(String::from)
    }) {
        Some(t) => RefreshOutcome::Token {
            token: t,
            server_public_key: parsed.as_ref().and_then(|b| {
                b.get("transport_server_public_key")
                    .and_then(|k| k.as_str())
                    .map(String::from)
            }),
        },
        None => RefreshOutcome::Refused,
    }
}

fn persist_refresh(
    state: &AppState,
    link: &sync::LinkIdentity,
    token: String,
    server_public_key: Option<String>,
) {
    if let Ok(mut g) = lock_state(state) {
        if let Some(v) = g.as_mut().filter(|v| sync::same_link(link, v.data())) {
            v.set_access_token(token);
            if let Some(key) = server_public_key {
                if v.transport_private_key().is_some() {
                    v.set_transport_server_public_key(key);
                }
            }
            let _ = v.save();
        }
    }
}

fn set_needs_reauth(state: &AppState, val: bool) {
    if let Ok(mut g) = state.needs_reauth.lock() {
        *g = val;
    }
}

#[derive(Clone, Serialize)]
pub struct AccountUnlinkedDto {
    credentials_removed: usize,
    folders_removed: usize,
    credentials_kept: usize,
}

fn apply_remote_unlink(
    state: &AppState,
    app: &tauri::AppHandle,
    link: &sync::LinkIdentity,
) -> bool {
    let stats = {
        let mut guard = match state.vault.lock() {
            Ok(g) => g,
            Err(_) => return false,
        };
        match guard.as_mut() {
            Some(v) if !sync::same_link(link, v.data()) => return false,
            Some(v) => {
                let stats = crate::sync::wipe_account_data(v.data_mut(), now_unix() as i64);
                let _ = v.save();
                stats
            }
            None => return false,
        }
    };

    set_needs_reauth(state, false);
    if let Ok(mut cached) = state.update_base.lock() {
        *cached = None;
    }

    use tauri::Emitter;
    let _ = app.emit(
        "account-unlinked",
        AccountUnlinkedDto {
            credentials_removed: stats.credentials_removed,
            folders_removed: stats.folders_removed,
            credentials_kept: stats.credentials_kept,
        },
    );
    true
}

fn sync_unlinked(
    state: &AppState,
    app: &tauri::AppHandle,
    link: &sync::LinkIdentity,
) -> Result<SyncReport, String> {
    if apply_remote_unlink(state, app, link) {
        Err(UNLINKED_ERR.to_string())
    } else {
        Ok(SyncReport::skipped())
    }
}

#[derive(Serialize)]
pub struct LinkStartDto {
    token: String,
    connect_url: String,
}

#[tauri::command]
pub async fn link_start(
    app: tauri::AppHandle,
    server_url: Option<String>,
    install_id: Option<String>,
) -> Result<LinkStartDto, String> {
    off_thread(move || link_start_blocking(&app, server_url, install_id)).await?
}

fn link_start_blocking(
    app: &tauri::AppHandle,
    server_url: Option<String>,
    install_id: Option<String>,
) -> Result<LinkStartDto, String> {
    use tauri::Manager;
    let state = app.state::<AppState>();
    let server = vet_link_origin(server_url)?;
    let client = http_client();

    let keys = crate::transport::generate_keypair();

    let install_id = install_id.unwrap_or_default();
    let device = json!({
        "device": {
            "install_id": install_id.clone(),
            "hostname": device_hostname(),
            "os_version": os_version_string(),
            "arch": std::env::consts::ARCH,
            "app_version": env!("CARGO_PKG_VERSION"),
            "transport_public_key": keys.public_key.clone(),
        }
    });

    let resp = client
        .post(join(&server, "/api/auth/desktop/init"))
        .json(&device)
        .send()
        .map_err(|_| "network_error".to_string())?;
    if !resp.status().is_success() {
        return Err("link_init_failed".to_string());
    }
    let body: serde_json::Value = resp.json().map_err(|_| "link_init_failed".to_string())?;
    let token = body
        .get("token")
        .and_then(|t| t.as_str())
        .ok_or("link_init_failed")?
        .to_string();

    let connect_url = format!("{}/connect/desktop?token={}", server, token);

    use tauri_plugin_opener::OpenerExt;
    let _ = app.opener().open_url(connect_url.clone(), None::<&str>);

    {
        let mut p = state
            .pending_link
            .lock()
            .map_err(|_| "lock_error".to_string())?;
        *p = Some(PendingLink {
            server_url: server,
            token: token.clone(),
            access_token: None,
            email: None,
            language: None,
            install_id,
            transport_private_key: keys.private_key,
            transport_public_key: keys.public_key,
            transport_server_public_key: None,
        });
    }

    Ok(LinkStartDto { token, connect_url })
}

#[derive(Serialize)]
pub struct LinkPollDto {
    connected: bool,
    email: Option<String>,
    language: Option<String>,
}

#[tauri::command]
pub async fn link_poll(app: tauri::AppHandle) -> Result<LinkPollDto, String> {
    off_thread(move || {
        use tauri::Manager;
        let state = app.state::<AppState>();
        link_poll_blocking(&state)
    })
    .await?
}

fn link_poll_blocking(state: &AppState) -> Result<LinkPollDto, String> {
    let (server, token, install_id, private_key) = {
        let p = state
            .pending_link
            .lock()
            .map_err(|_| "lock_error".to_string())?;
        let pl = p.as_ref().ok_or("no_pending_link")?;
        (
            pl.server_url.clone(),
            pl.token.clone(),
            pl.install_id.clone(),
            pl.transport_private_key.clone(),
        )
    };

    let nonce = crate::transport::new_request_nonce();
    let client = http_client();
    let resp = client
        .post(join(&server, "/api/auth/desktop/check"))
        .header(
            crate::transport::TRANSPORT_HEADER,
            crate::transport::SEALED_V1,
        )
        .header(crate::transport::NONCE_HEADER, &nonce)
        .json(&json!({ "token": token }))
        .send()
        .map_err(|_| "network_error".to_string())?;
    if !resp.status().is_success() {
        return Ok(LinkPollDto {
            connected: false,
            email: None,
            language: None,
        });
    }
    let mut body: serde_json::Value = resp.json().map_err(|_| "network_error".to_string())?;
    if crate::transport::looks_sealed(&body) {
        let aad = crate::transport::response_aad(
            "POST",
            "/api/auth/desktop/check",
            200,
            &install_id,
            &nonce,
        );
        let (_media, plain) = crate::transport::open_response(&private_key, &body, &aad)
            .map_err(|_| "link_transport_failed".to_string())?;
        body = serde_json::from_slice(&plain).map_err(|_| "link_transport_failed".to_string())?;
    }
    let connected = body
        .get("connected")
        .and_then(|c| c.as_bool())
        .unwrap_or(false);

    if connected {
        let access_token = body
            .get("access_token")
            .and_then(|t| t.as_str())
            .map(String::from);
        let email = body.get("email").and_then(|t| t.as_str()).map(String::from);
        let language = body
            .get("language")
            .and_then(|t| t.as_str())
            .map(String::from);
        let server_public_key = body
            .get("transport_server_public_key")
            .and_then(|t| t.as_str())
            .map(String::from);

        {
            let mut p = state
                .pending_link
                .lock()
                .map_err(|_| "lock_error".to_string())?;
            if let Some(pl) = p.as_mut() {
                pl.access_token = access_token;
                pl.email = email.clone();
                pl.language = language.clone();
                pl.transport_server_public_key = server_public_key;
            }
        }
        return Ok(LinkPollDto {
            connected: true,
            email,
            language,
        });
    }

    Ok(LinkPollDto {
        connected: false,
        email: None,
        language: None,
    })
}

#[derive(Serialize)]
pub struct LinkStatusDto {
    linked: bool,
    email: Option<String>,
    language: Option<String>,
    server_url: Option<String>,
    last_sync_at: Option<i64>,
    needs_reauth: bool,
    plan_max_credentials: Option<i64>,
    credentials_used: usize,
    offline: bool,
    next_retry_at: u64,
}

fn build_link_status(state: &AppState) -> Result<LinkStatusDto, String> {
    let needs = *state
        .needs_reauth
        .lock()
        .map_err(|_| "lock_error".to_string())?;
    let health = net_health(state);
    let g = lock_state(state)?;
    match g.as_ref() {
        Some(v) => Ok(LinkStatusDto {
            linked: v.is_linked(),
            email: v.linked_email().map(String::from),
            language: v.linked_language().map(String::from),
            server_url: v.server_url().map(String::from),
            last_sync_at: v.last_sync_at(),
            needs_reauth: needs,
            plan_max_credentials: if v.is_linked() {
                v.plan_max_credentials()
            } else {
                None
            },
            credentials_used: v.list_credentials().len(),
            offline: v.is_linked() && health.offline,
            next_retry_at: health.next_retry_at,
        }),
        None => Ok(LinkStatusDto {
            linked: false,
            email: None,
            language: None,
            server_url: None,
            last_sync_at: None,
            needs_reauth: needs,
            plan_max_credentials: None,
            credentials_used: 0,
            offline: false,
            next_retry_at: 0,
        }),
    }
}

#[tauri::command]
pub fn link_status(state: State<'_, AppState>) -> Result<LinkStatusDto, String> {
    build_link_status(&state)
}

#[tauri::command]
pub fn link_finalize(state: State<'_, AppState>) -> Result<LinkStatusDto, String> {
    let (server, token, email, language, private_key, public_key, server_public_key) = {
        let p = state
            .pending_link
            .lock()
            .map_err(|_| "lock_error".to_string())?;
        let pl = p.as_ref().ok_or("no_pending_link")?;
        let at = pl.access_token.clone().ok_or("no_pending_link")?;
        (
            pl.server_url.clone(),
            at,
            pl.email.clone(),
            pl.language.clone(),
            pl.transport_private_key.clone(),
            pl.transport_public_key.clone(),
            pl.transport_server_public_key.clone(),
        )
    };

    {
        let mut g = lock_state(&state)?;
        let v = g.as_mut().ok_or("locked")?;
        v.set_link(server, token, email, language);
        v.set_transport_device_keys(private_key, public_key);
        if let Some(server_key) = server_public_key {
            v.set_transport_server_public_key(server_key);
        }
        v.save().map_err(map_vault_err)?;
    }
    {
        let mut p = state
            .pending_link
            .lock()
            .map_err(|_| "lock_error".to_string())?;
        *p = None;
    }
    set_needs_reauth(&state, false);
    build_link_status(&state)
}

#[derive(Debug, PartialEq)]
enum DeviceRevoke {
    Removed,
    NotRemoved,
    ServerUnreachable,
}

fn revoke_this_device(
    client: &reqwest::blocking::Client,
    server: &str,
    token: &str,
    tp: &TransportCtx,
) -> DeviceRevoke {
    let rows: Vec<serde_json::Value> = match api_exchange(
        client,
        server,
        "GET",
        "/api/users/me/desktop-devices",
        token,
        None,
        tp,
    ) {
        Ok((status, body)) if (200..300).contains(&status) => match serde_json::from_str(&body) {
            Ok(rows) => rows,
            Err(_) => return DeviceRevoke::NotRemoved,
        },
        Err(HttpErr::Transport) => return DeviceRevoke::ServerUnreachable,
        _ => return DeviceRevoke::NotRemoved,
    };

    let mine = rows
        .iter()
        .find(|row| row.get("install_id").and_then(|v| v.as_str()) == Some(tp.device_id.as_str()));
    let Some(id) = mine.and_then(|row| row.get("id")).and_then(|v| v.as_str()) else {
        return DeviceRevoke::NotRemoved;
    };
    let path = format!("/api/users/me/desktop-devices/{id}");
    match api_exchange(client, server, "DELETE", &path, token, None, tp) {
        Ok((status, _)) if (200..300).contains(&status) => DeviceRevoke::Removed,
        Err(HttpErr::Transport) => DeviceRevoke::ServerUnreachable,
        _ => DeviceRevoke::NotRemoved,
    }
}

#[derive(Serialize, Debug, PartialEq)]
pub struct LinkDisconnected {
    server_unreachable: bool,
}

#[tauri::command]
pub async fn link_disconnect(app: tauri::AppHandle) -> Result<LinkDisconnected, String> {
    off_thread(move || {
        use tauri::Manager;
        let state = app.state::<AppState>();
        link_disconnect_blocking(&state)
    })
    .await?
}

fn link_disconnect_blocking(state: &AppState) -> Result<LinkDisconnected, String> {
    let (server, token) = {
        let g = lock_state(state)?;
        let v = g.as_ref().ok_or("locked")?;
        if crate::policy::requires_account_link(v.client_policy()) {
            return Err("account_link_required_by_org".to_string());
        }
        (
            v.server_url().map(String::from),
            v.access_token().map(String::from),
        )
    };

    let server_unreachable = match (server, token, transport_snapshot(state)) {
        (Some(server), Some(token), Some(tp)) => {
            revoke_this_device(&http_client(), &server, &token, &tp)
                == DeviceRevoke::ServerUnreachable
        }
        (Some(_), Some(_), None) => true,
        _ => false,
    };

    {
        let mut g = lock_state(state)?;
        let v = g.as_mut().ok_or("locked")?;
        crate::sync::wipe_account_data(v.data_mut(), now_unix() as i64);
        v.save().map_err(map_vault_err)?;
    }
    if let Ok(mut cached) = state.update_base.lock() {
        *cached = None;
    }
    set_needs_reauth(state, false);
    Ok(LinkDisconnected { server_unreachable })
}

#[derive(Serialize, Default)]
pub struct SyncReport {
    pulled: usize,
    pushed: usize,
    deleted: usize,
    errors: Vec<String>,
    #[serde(default)]
    skipped: bool,
    #[serde(default)]
    offline: bool,
}

impl SyncReport {
    fn skipped() -> Self {
        SyncReport {
            skipped: true,
            ..Default::default()
        }
    }
}

#[tauri::command]
pub async fn sync_now(app: tauri::AppHandle, force: Option<bool>) -> Result<SyncReport, String> {
    let forced = force.unwrap_or(false);
    off_thread(move || sync_now_blocking(&app, forced)).await?
}

fn sync_now_blocking(app: &tauri::AppHandle, forced: bool) -> Result<SyncReport, String> {
    use tauri::Manager;
    let state = app.state::<AppState>();

    if !net_begin(&state, NetDuty::Sync, forced) {
        return Ok(SyncReport::skipped());
    }
    let out = sync_now_inner(&state, app);
    let reachable = match &out {
        Ok(r) => !r.offline,
        Err(_) => true,
    };
    net_finish(&state, NetDuty::Sync, reachable);
    out
}

fn sync_now_inner(state: &AppState, app: &tauri::AppHandle) -> Result<SyncReport, String> {
    let (link, server, mut token, last_sync_at, wants_id_map) = {
        let g = lock_state(state)?;
        let v = g.as_ref().ok_or("locked")?;
        let link = sync::link_identity(v.data()).ok_or("not_linked")?;
        (
            link,
            v.server_url().unwrap_or(DEFAULT_SERVER_URL).to_string(),
            v.access_token().unwrap_or_default().to_string(),
            v.last_sync_at().unwrap_or(0),
            crate::legacy_ids::holds_integer_ids(v.data()),
        )
    };

    let client = if wants_id_map {
        crate::legacy_ids::asking_for_map(http_client_builder())
            .build()
            .unwrap_or_else(|_| http_client())
    } else {
        http_client()
    };
    let mut report = SyncReport::default();
    mark_server_contact(state);

    let tp = match sealed_transport(state) {
        Ok(tp) => tp,
        Err(code) => {
            report.errors.push(code);
            return Ok(report);
        }
    };

    let pull: SyncPullResponse =
        match api_get_json(&client, &server, "/api/v1/desktop/sync", &token, &tp) {
            Ok(v) => v,
            Err(HttpErr::Unlinked) => {
                return sync_unlinked(state, app, &link);
            }
            Err(HttpErr::Unauthorized) => match refresh_token(&client, &server, &token, &tp) {
                RefreshOutcome::Token {
                    token: new_tok,
                    server_public_key,
                } => {
                    token = new_tok.clone();
                    persist_refresh(state, &link, new_tok, server_public_key);
                    set_needs_reauth(state, false);
                    match api_get_json(&client, &server, "/api/v1/desktop/sync", &token, &tp) {
                        Ok(v) => v,
                        Err(HttpErr::Unlinked) => {
                            return sync_unlinked(state, app, &link);
                        }
                        Err(HttpErr::UpdateRequired) => {
                            set_server_update_required(state, true);
                            report.errors.push(UPDATE_REQUIRED_ERR.to_string());
                            return Ok(report);
                        }
                        Err(HttpErr::AccountDenied) => {
                            apply_account_denied(state);
                            report.errors.push(ACCOUNT_DENIED_ERR.to_string());
                            return Ok(report);
                        }
                        Err(HttpErr::TransportDowngraded) => {
                            report.errors.push(TRANSPORT_ERR.to_string());
                            return Ok(report);
                        }
                        Err(HttpErr::TransportKeyRequired) => {
                            report.errors.push(require_relink(state));
                            return Ok(report);
                        }
                        Err(_) => {
                            report.errors.push("sync_pull_failed".to_string());
                            return Ok(report);
                        }
                    }
                }
                RefreshOutcome::Unlinked => {
                    return sync_unlinked(state, app, &link);
                }
                RefreshOutcome::Refused => {
                    set_needs_reauth(state, true);
                    report.errors.push("reauth_required".to_string());
                    return Ok(report);
                }
                RefreshOutcome::Unreachable => {
                    report.errors.push("sync_pull_failed".to_string());
                    report.offline = true;
                    return Ok(report);
                }
                RefreshOutcome::Downgraded => {
                    report.errors.push(TRANSPORT_ERR.to_string());
                    return Ok(report);
                }
            },
            Err(HttpErr::Transport) => {
                report.errors.push("sync_pull_failed".to_string());
                report.offline = true;
                return Ok(report);
            }
            Err(HttpErr::UpdateRequired) => {
                set_server_update_required(state, true);
                report.errors.push(UPDATE_REQUIRED_ERR.to_string());
                return Ok(report);
            }
            Err(HttpErr::AccountDenied) => {
                apply_account_denied(state);
                report.errors.push(ACCOUNT_DENIED_ERR.to_string());
                return Ok(report);
            }
            Err(HttpErr::TransportKeyRequired) => {
                report.errors.push(require_relink(state));
                return Ok(report);
            }
            Err(HttpErr::TransportDowngraded) => {
                report.errors.push(TRANSPORT_ERR.to_string());
                return Ok(report);
            }
            Err(_) => {
                report.errors.push("sync_pull_failed".to_string());
                return Ok(report);
            }
        };

    set_server_update_required(state, false);

    // Holding the vault lock across a network call freezes the UI for the full HTTP timeout.
    let now = now_unix() as i64;

    let folder_jobs: Vec<FolderJob> = {
        let mut g = lock_state(state)?;
        let v = g.as_mut().ok_or("locked")?;
        if !sync::same_link(&link, v.data()) {
            return Ok(SyncReport::skipped());
        }

        if !crate::legacy_ids::convert(v.data_mut(), pull.legacy_id_map.as_ref()) {
            report.errors.push("sync_pull_failed".to_string());
            return Ok(report);
        }

        let revoked_removed = sync::wipe_revoked_org_material(v.data_mut(), &pull, now);

        let pull_stats = sync::merge_pull(v.data_mut(), &pull, now, last_sync_at);
        report.pulled = pull_stats.pulled;
        report.deleted = pull_stats.deleted + revoked_removed;

        let mut jobs = Vec::new();
        let folder_plan = sync::plan_folder_push(v.data());
        for action in sync::order_folder_push(folder_plan, v.data(), &pull.folders) {
            match action {
                FolderPush::Create(uuid) => {
                    if let Some(name) = v
                        .data()
                        .folders
                        .iter()
                        .find(|f| f.id == uuid)
                        .map(|f| f.name.clone())
                    {
                        jobs.push(FolderJob::Create {
                            local_id: uuid,
                            name,
                        });
                    }
                }
                FolderPush::Update {
                    local_id,
                    server_id,
                } => {
                    if let Some(name) = v
                        .data()
                        .folders
                        .iter()
                        .find(|f| f.id == local_id)
                        .map(|f| f.name.clone())
                    {
                        jobs.push(FolderJob::Update {
                            local_id,
                            server_id,
                            name,
                        });
                    }
                }
                FolderPush::Delete {
                    local_id,
                    server_id,
                } => jobs.push(FolderJob::Delete {
                    local_id,
                    server_id,
                }),
                FolderPush::Park {
                    local_id,
                    server_id,
                    name,
                } => jobs.push(FolderJob::Update {
                    local_id,
                    server_id,
                    name,
                }),
                FolderPush::PurgeTombstone(local_id) => {
                    v.data_mut().folders.retain(|f| f.id != local_id)
                }
            }
        }
        v.save().map_err(map_vault_err)?;
        jobs
    };

    let mut folder_ids_resolved: Vec<(uuid::Uuid, String)> = Vec::new();
    let mut folder_tombstones_done: Vec<uuid::Uuid> = Vec::new();
    let mut folder_names_sent: Vec<(uuid::Uuid, String)> = Vec::new();
    for job in folder_jobs {
        match job {
            FolderJob::Create { local_id, name } => {
                let body = json!({ "name": name });
                match api_send_json(
                    &client,
                    &server,
                    "POST",
                    "/api/totp/folders",
                    &token,
                    Some(&body),
                    &tp,
                ) {
                    Ok(resp) => {
                        if let Some(sid) = resp.get("id").and_then(|x| x.as_str()) {
                            folder_ids_resolved.push((local_id, sid.to_string()));
                            folder_names_sent.push((local_id, name));
                            report.pushed += 1;
                        }
                    }
                    Err(HttpErr::Unlinked) => return sync_unlinked(state, app, &link),
                    Err(HttpErr::Transport) => {
                        report.offline = true;
                        report.errors.push("folder_push_failed".to_string());
                    }
                    Err(_) => report.errors.push("folder_push_failed".to_string()),
                }
            }
            FolderJob::Update {
                local_id,
                server_id,
                name,
            } => {
                let body = json!({ "name": name });
                match api_send_json(
                    &client,
                    &server,
                    "PUT",
                    &format!("/api/totp/folders/{}", server_id),
                    &token,
                    Some(&body),
                    &tp,
                ) {
                    Ok(_) => {
                        folder_names_sent.push((local_id, name));
                        report.pushed += 1;
                    }
                    Err(HttpErr::Unlinked) => return sync_unlinked(state, app, &link),
                    Err(HttpErr::Transport) => {
                        report.offline = true;
                        report.errors.push("folder_push_failed".to_string());
                    }
                    Err(_) => report.errors.push("folder_push_failed".to_string()),
                }
            }
            FolderJob::Delete {
                local_id,
                server_id,
            } => {
                match api_send_json(
                    &client,
                    &server,
                    "DELETE",
                    &format!("/api/totp/folders/{}", server_id),
                    &token,
                    None,
                    &tp,
                ) {
                    Ok(_) | Err(HttpErr::NotFound) => {
                        folder_tombstones_done.push(local_id);
                        report.pushed += 1;
                    }
                    Err(HttpErr::Unlinked) => return sync_unlinked(state, app, &link),
                    Err(HttpErr::Transport) => {
                        report.offline = true;
                        report.errors.push("folder_delete_failed".to_string());
                    }
                    Err(_) => report.errors.push("folder_delete_failed".to_string()),
                }
            }
        }
    }

    let cred_jobs: Vec<CredentialJob> = {
        let mut g = lock_state(state)?;
        let v = g.as_mut().ok_or("locked")?;
        if !sync::same_link(&link, v.data()) {
            return Ok(SyncReport::skipped());
        }
        for (local_id, sid) in folder_ids_resolved {
            if let Some(f) = v.data_mut().folders.iter_mut().find(|f| f.id == local_id) {
                f.server_id = Some(sid);
            }
        }
        for (local_id, name) in folder_names_sent {
            if let Some(f) = v.data_mut().folders.iter_mut().find(|f| f.id == local_id) {
                sync::confirm_folder_rename(f, &name);
            }
        }
        for local_id in folder_tombstones_done {
            v.data_mut().folders.retain(|f| f.id != local_id);
        }

        let folder_id_map: HashMap<uuid::Uuid, String> = v
            .data()
            .folders
            .iter()
            .filter(|f| !f.deleted)
            .filter_map(|f| f.server_id.clone().map(|sid| (f.id, sid)))
            .collect();

        let mut jobs = Vec::new();
        let withheld: HashSet<String> = pull.withheld_ids.iter().cloned().collect();
        for action in sync::plan_credential_push(v.data(), &withheld) {
            match action {
                CredentialPush::Create(uuid) => {
                    if let Some((payload, sent, folders_sent)) =
                        v.data().credentials.iter().find(|c| c.id == uuid).map(|c| {
                            let folder_ids: Vec<&str> = c
                                .folder_ids
                                .iter()
                                .filter_map(|fid| folder_id_map.get(fid).map(String::as_str))
                                .collect();
                            let payload = json!({
                                "label": sync::compose_site_label(&c.label, c.account.as_deref()),
                                "secret_base32": c.secret_base32,
                                "logo": c.logo,
                                "folder_ids": folder_ids,
                                "algorithm": c.algorithm,
                                "digits": c.digits,
                                "period": c.period,
                            });
                            let folders_sent = folder_ids.len() == c.folder_ids.len();
                            (payload, Box::new(c.clone()), folders_sent)
                        })
                    {
                        jobs.push(CredentialJob::Create {
                            local_id: uuid,
                            payload,
                            sent,
                            folders_sent,
                        });
                    }
                }
                CredentialPush::Update {
                    local_id,
                    server_id,
                } => {
                    if let Some(c) = v.data().credentials.iter().find(|c| c.id == local_id) {
                        let plan = sync::plan_credential_update(c, &folder_id_map);
                        if plan.put.is_some() || plan.rotate.is_some() {
                            jobs.push(CredentialJob::Update {
                                server_id,
                                plan,
                                sent: Box::new(c.clone()),
                            });
                        }
                    }
                }
                CredentialPush::Delete {
                    local_id,
                    server_id,
                } => jobs.push(CredentialJob::Delete {
                    local_id,
                    server_id,
                }),
                CredentialPush::PurgeTombstone(local_id) => {
                    v.data_mut().credentials.retain(|c| c.id != local_id)
                }
            }
        }
        v.save().map_err(map_vault_err)?;
        jobs
    };

    let mut cred_ids_resolved: Vec<(uuid::Uuid, String, bool)> = Vec::new();
    let mut cred_tombstones_done: Vec<uuid::Uuid> = Vec::new();
    let mut cred_groups_sent: Vec<(Credential, PendingEdits)> = Vec::new();
    for job in cred_jobs {
        match job {
            CredentialJob::Create {
                local_id,
                payload,
                sent,
                folders_sent,
            } => {
                match api_send_json(
                    &client,
                    &server,
                    "POST",
                    "/api/totp/credentials",
                    &token,
                    Some(&payload),
                    &tp,
                ) {
                    Ok(resp) => {
                        if let Some(sid) = resp.get("id").and_then(|x| x.as_str()) {
                            cred_ids_resolved.push((local_id, sid.to_string(), folders_sent));
                            cred_groups_sent.push((
                                *sent,
                                PendingEdits {
                                    identity: true,
                                    folders: folders_sent,
                                    totp: true,
                                },
                            ));
                            report.pushed += 1;
                        }
                    }
                    Err(HttpErr::LimitReached) => {
                        if !report.errors.iter().any(|e| e == LIMIT_ERR) {
                            report.errors.push(LIMIT_ERR.to_string());
                        }
                    }
                    Err(HttpErr::Unlinked) => return sync_unlinked(state, app, &link),
                    Err(HttpErr::Transport) => {
                        report.offline = true;
                        report.errors.push("cred_push_failed".to_string());
                    }
                    Err(_) => report.errors.push("cred_push_failed".to_string()),
                }
            }
            CredentialJob::Update {
                server_id,
                plan,
                sent,
            } => {
                let mut groups = PendingEdits::default();
                let calls = [
                    (
                        "PUT",
                        format!("/api/totp/credentials/{}", server_id),
                        plan.put,
                    ),
                    (
                        "POST",
                        format!("/api/totp/credentials/{}/rotate", server_id),
                        plan.rotate,
                    ),
                ];
                for (method, path, body) in calls {
                    let Some(body) = body else { continue };
                    match api_send_json(&client, &server, method, &path, &token, Some(&body), &tp) {
                        Ok(_) => {
                            if method == "PUT" {
                                groups.identity = plan.put_groups.identity;
                                groups.folders = plan.put_groups.folders;
                            } else {
                                groups.totp = true;
                            }
                            report.pushed += 1;
                        }
                        Err(HttpErr::Unlinked) => return sync_unlinked(state, app, &link),
                        Err(HttpErr::Transport) => {
                            report.offline = true;
                            report.errors.push("cred_push_failed".to_string());
                        }
                        Err(_) => report.errors.push("cred_push_failed".to_string()),
                    }
                }
                if groups.any() {
                    cred_groups_sent.push((*sent, groups));
                }
            }
            CredentialJob::Delete {
                local_id,
                server_id,
            } => {
                match api_send_json(
                    &client,
                    &server,
                    "DELETE",
                    &format!("/api/totp/credentials/{}", server_id),
                    &token,
                    None,
                    &tp,
                ) {
                    Ok(_) | Err(HttpErr::NotFound) => {
                        cred_tombstones_done.push(local_id);
                        report.pushed += 1;
                    }
                    Err(HttpErr::Unlinked) => return sync_unlinked(state, app, &link),
                    Err(HttpErr::Transport) => {
                        report.offline = true;
                        report.errors.push("cred_delete_failed".to_string());
                    }
                    Err(_) => report.errors.push("cred_delete_failed".to_string()),
                }
            }
        }
    }

    let me = match api_get_json::<serde_json::Value>(&client, &server, "/api/users/me", &token, &tp)
    {
        Ok(me) => Some(me),
        Err(HttpErr::Unlinked) => return sync_unlinked(state, app, &link),
        Err(_) => None,
    };

    {
        let mut g = lock_state(state)?;
        let v = g.as_mut().ok_or("locked")?;
        if !sync::same_link(&link, v.data()) {
            return Ok(SyncReport::skipped());
        }
        for (local_id, sid, folders_sent) in cred_ids_resolved {
            if let Some(c) = v
                .data_mut()
                .credentials
                .iter_mut()
                .find(|c| c.id == local_id)
            {
                c.server_id = Some(sid);
                c.server_revision = Some(0);
                c.pending.folders |= !folders_sent;
            }
        }
        for local_id in cred_tombstones_done {
            v.data_mut().credentials.retain(|c| c.id != local_id);
        }
        for (sent, groups) in cred_groups_sent {
            if let Some(c) = v
                .data_mut()
                .credentials
                .iter_mut()
                .find(|c| c.id == sent.id && !c.deleted)
            {
                sync::clear_sent_groups(c, &sent, &groups);
            }
        }
        if let Some(me) = me {
            if let Some(lang) = me.get("language").and_then(|l| l.as_str()) {
                if !lang.is_empty() {
                    v.set_linked_language(lang.to_string());
                }
            }
            if let Some(field) = me.get("plan_max_credentials") {
                v.set_plan_max_credentials(field.as_i64());
            }
            if let Some(id) = me.get("id").and_then(|x| x.as_str()) {
                v.set_linked_user_id(Some(id.to_string()));
            }
        }

        let blob = pull.policy.as_ref().and_then(|value| {
            if value.is_null() {
                None
            } else {
                serde_json::to_string(value).ok()
            }
        });
        let (next_policy, _outcome) = crate::policy::apply_response(
            v.client_policy().cloned(),
            blob.as_deref(),
            pull.org_access.as_deref(),
            v.linked_user_id(),
            now,
        );
        v.set_client_policy(next_policy);

        v.set_last_sync_at(now);
        v.set_last_server_check(now);
        v.set_server_denied(false);
        v.save().map_err(map_vault_err)?;
    }

    if report.errors.is_empty() {
        set_needs_reauth(state, false);
    }
    Ok(report)
}

enum FolderJob {
    Create {
        local_id: uuid::Uuid,
        name: String,
    },
    Update {
        local_id: uuid::Uuid,
        server_id: String,
        name: String,
    },
    Delete {
        local_id: uuid::Uuid,
        server_id: String,
    },
}

enum CredentialJob {
    Create {
        local_id: uuid::Uuid,
        payload: serde_json::Value,
        sent: Box<Credential>,
        folders_sent: bool,
    },
    Update {
        server_id: String,
        plan: sync::UpdatePlan,
        sent: Box<Credential>,
    },
    Delete {
        local_id: uuid::Uuid,
        server_id: String,
    },
}

enum ApiErr {
    Unauthorized,
    Unlinked,
    Detail(String),
    Network,
    RelinkRequired,
}

fn link_snapshot(state: &AppState) -> Result<(String, String, sync::LinkIdentity), String> {
    let g = lock_state(state)?;
    let v = g.as_ref().ok_or("locked")?;
    let link = sync::link_identity(v.data()).ok_or("not_linked")?;
    Ok((
        v.server_url().unwrap_or(DEFAULT_SERVER_URL).to_string(),
        v.access_token().unwrap_or_default().to_string(),
        link,
    ))
}

fn unlinked_code(state: &AppState, app: &tauri::AppHandle, link: &sync::LinkIdentity) -> String {
    if apply_remote_unlink(state, app, link) {
        UNLINKED_ERR.to_string()
    } else {
        "not_linked".to_string()
    }
}

fn send_api_once(
    client: &reqwest::blocking::Client,
    server: &str,
    method: &str,
    path: &str,
    token: &str,
    body: Option<&serde_json::Value>,
    tp: &TransportCtx,
) -> Result<serde_json::Value, ApiErr> {
    let (status, text) = match api_exchange(client, server, method, path, token, body, tp) {
        Ok(answer) => answer,
        Err(HttpErr::Transport) => return Err(ApiErr::Network),
        Err(HttpErr::TransportDowngraded) => return Err(ApiErr::Detail(TRANSPORT_ERR.to_string())),
        Err(_) => return Err(ApiErr::Detail("request_failed".to_string())),
    };
    api_answer(status, &text)
}

fn api_answer(status: u16, text: &str) -> Result<serde_json::Value, ApiErr> {
    match status {
        200..=299 => Ok(serde_json::from_str(text).unwrap_or(serde_json::Value::Null)),
        _ if asks_for_relink(status, text) => Err(ApiErr::RelinkRequired),
        401 => {
            if crate::sync::wipes_account_data(Some(401), text) {
                Err(ApiErr::Unlinked)
            } else {
                Err(ApiErr::Unauthorized)
            }
        }
        _ => {
            let body: serde_json::Value =
                serde_json::from_str(text).unwrap_or(serde_json::Value::Null);
            let code = body
                .get("detail")
                .and_then(|d| d.as_str())
                .map(|s| s.to_string())
                .unwrap_or_else(|| "request_failed".to_string());
            Err(ApiErr::Detail(code))
        }
    }
}

fn authed_api(
    state: &AppState,
    app: &tauri::AppHandle,
    client: &reqwest::blocking::Client,
    method: &str,
    path: &str,
    body: Option<&serde_json::Value>,
) -> Result<serde_json::Value, String> {
    let (server, token, link) = link_snapshot(state)?;
    let tp = sealed_transport(state)?;
    mark_server_contact(state);
    match send_api_once(client, &server, method, path, &token, body, &tp) {
        Ok(v) => {
            net_observe(state, true);
            Ok(v)
        }
        Err(ApiErr::Detail(code)) => {
            net_observe(state, true);
            Err(code)
        }
        Err(ApiErr::Network) => {
            net_observe(state, false);
            Err("network_error".to_string())
        }
        Err(ApiErr::RelinkRequired) => {
            net_observe(state, true);
            Err(require_relink(state))
        }
        Err(ApiErr::Unlinked) => Err(unlinked_code(state, app, &link)),
        Err(ApiErr::Unauthorized) => match refresh_token(client, &server, &token, &tp) {
            RefreshOutcome::Token {
                token: new_token,
                server_public_key,
            } => {
                persist_refresh(state, &link, new_token.clone(), server_public_key);
                set_needs_reauth(state, false);
                match send_api_once(client, &server, method, path, &new_token, body, &tp) {
                    Ok(v) => Ok(v),
                    Err(ApiErr::Detail(code)) => Err(code),
                    Err(ApiErr::Unlinked) => Err(unlinked_code(state, app, &link)),
                    Err(ApiErr::RelinkRequired) => Err(require_relink(state)),
                    _ => Err("request_failed".to_string()),
                }
            }
            RefreshOutcome::Unlinked => Err(unlinked_code(state, app, &link)),
            RefreshOutcome::Refused => {
                set_needs_reauth(state, true);
                Err("reauth_required".to_string())
            }
            RefreshOutcome::Unreachable => {
                net_observe(state, false);
                Err("network_error".to_string())
            }
            RefreshOutcome::Downgraded => Err(TRANSPORT_ERR.to_string()),
        },
    }
}

pub const BACKGROUND_TICK_SECONDS: u64 = 30;

pub const HEARTBEAT_MIN_GAP_SECONDS: u64 = 90;

fn mark_server_contact(state: &AppState) {
    if let Ok(mut last) = state.last_server_contact.lock() {
        *last = now_unix();
    }
}

fn since_server_contact(state: &AppState) -> u64 {
    let last = state.last_server_contact.lock().map(|g| *g).unwrap_or(0);
    now_unix().saturating_sub(last)
}

pub fn heartbeat_tick(app: &tauri::AppHandle) {
    use tauri::Manager;
    let state = app.state::<AppState>();

    let linked = state
        .vault
        .lock()
        .map(|g| g.as_ref().is_some_and(|v| v.is_linked()))
        .unwrap_or(false);
    if !linked {
        return;
    }
    if since_server_contact(&state) < HEARTBEAT_MIN_GAP_SECONDS {
        return;
    }

    if !net_begin(&state, NetDuty::Heartbeat, false) {
        return;
    }
    let client = http_client();
    let res = authed_api(&state, app, &client, "GET", "/api/users/me", None);
    let reachable = !matches!(res.as_deref_err(), Some("network_error"));
    net_finish(&state, NetDuty::Heartbeat, reachable);
}

trait AsDerefErr {
    fn as_deref_err(&self) -> Option<&str>;
}
impl<T> AsDerefErr for Result<T, String> {
    fn as_deref_err(&self) -> Option<&str> {
        self.as_ref().err().map(|s| s.as_str())
    }
}

#[tauri::command]
pub async fn phones_list(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    off_thread(move || {
        use tauri::Manager;
        let state = app.state::<AppState>();
        let client = http_client();
        authed_api(&state, &app, &client, "GET", "/api/users/me/phones", None)
    })
    .await?
}

#[tauri::command]
pub async fn account_info(app: tauri::AppHandle) -> Result<serde_json::Value, String> {
    off_thread(move || account_info_blocking(&app)).await?
}

fn account_info_blocking(app: &tauri::AppHandle) -> Result<serde_json::Value, String> {
    use tauri::Manager;
    let state = app.state::<AppState>();
    let client = http_client();
    let me = authed_api(&state, app, &client, "GET", "/api/users/me", None)?;
    if let Some(field) = me.get("plan_max_credentials") {
        if let Ok(mut g) = state.vault.lock() {
            if let Some(v) = g.as_mut() {
                v.set_plan_max_credentials(field.as_i64());
                let _ = v.save();
            }
        }
    }
    Ok(me)
}

#[tauri::command]
pub async fn phone_update_pin(
    app: tauri::AppHandle,
    id: Uuid,
    pin: String,
    password: String,
) -> Result<serde_json::Value, String> {
    off_thread(move || {
        use tauri::Manager;
        let state = app.state::<AppState>();
        let client = http_client();
        let path = format!("/api/users/me/phones/{}/pin", id);
        let body = json!({ "pin": pin, "password": password });
        authed_api(&state, &app, &client, "PATCH", &path, Some(&body))
    })
    .await?
}

#[tauri::command]
pub async fn phone_reveal_pin(
    app: tauri::AppHandle,
    id: Uuid,
    password: String,
) -> Result<serde_json::Value, String> {
    off_thread(move || {
        use tauri::Manager;
        let state = app.state::<AppState>();
        let client = http_client();
        let path = format!("/api/users/me/phones/{}/reveal", id);
        let body = json!({ "password": password });
        authed_api(&state, &app, &client, "POST", &path, Some(&body))
    })
    .await?
}

#[tauri::command]
pub async fn phone_set_credentials(
    app: tauri::AppHandle,
    id: Uuid,
    csv: Option<String>,
) -> Result<serde_json::Value, String> {
    off_thread(move || {
        use tauri::Manager;
        let state = app.state::<AppState>();
        let client = http_client();
        let path = format!("/api/users/me/phones/{}/credential", id);
        let body = json!({ "totp_credential_ids": csv });
        authed_api(&state, &app, &client, "PATCH", &path, Some(&body))
    })
    .await?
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
    server_url: Option<String>,
    install_id: String,
    log: String,
) -> Result<(), String> {
    off_thread(move || {
        let server = normalize_server(server_url);
        let resp = http_client()
            .post(join(&server, "/api/v1/desktop/crash"))
            .json(&crash_upload_body(install_id, &log))
            .send()
            .map_err(|_| "crash_upload_failed".to_string())?;
        if resp.status().is_success() {
            Ok(())
        } else {
            Err("crash_upload_failed".to_string())
        }
    })
    .await?
}

fn analytics_user_agent() -> String {
    format!("CodeSheshDesktop/{}", env!("CARGO_PKG_VERSION"))
}

#[tauri::command]
pub async fn submit_analytics_event(
    base_url: String,
    event: serde_json::Value,
) -> Result<(), String> {
    off_thread(move || send_analytics_event_blocking(base_url, event)).await?
}

fn send_analytics_event_blocking(base_url: String, event: serde_json::Value) -> Result<(), String> {
    if base_url.trim().is_empty() {
        return Err("analytics_not_configured".to_string());
    }
    let base = normalize_server(Some(base_url));
    let resp = http_client()
        .post(join(&base, "/api/send"))
        .header(reqwest::header::USER_AGENT, analytics_user_agent())
        .json(&event)
        .send()
        .map_err(|_| "analytics_send_failed".to_string())?;
    if resp.status().is_success() {
        Ok(())
    } else {
        Err("analytics_send_failed".to_string())
    }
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

fn os_version_string() -> String {
    let info = os_info::get();
    match info.os_type() {
        os_info::Type::Unknown => std::env::consts::OS.to_string(),
        _ => format!("{} {}", info.os_type(), info.version()),
    }
}

fn runtime_os_string() -> String {
    format!("{} ({})", os_version_string(), std::env::consts::ARCH)
}

fn device_hostname() -> String {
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

fn current_exe_dir() -> String {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(|d| d.to_string_lossy().to_string()))
        .unwrap_or_default()
}

fn persist_install(state: &AppState, next: &crate::install::InstallState) {
    if state.vault_path.exists() {
        let _ = crate::vault::write_install_header(&state.vault_path, next);
    }
}

fn ensure_install(state: &AppState) -> crate::install::InstallState {
    use crate::install;

    let mut guard = match state.install.lock() {
        Ok(g) => g,
        Err(_) => {
            return install::InstallState {
                install_id: Uuid::new_v4().to_string(),
                exe_dir: current_exe_dir(),
                ..Default::default()
            }
        }
    };
    if let Some(cached) = guard.as_ref() {
        return cached.clone();
    }

    let stored = crate::vault::read_install_header(&state.vault_path);
    let exe_dir = current_exe_dir();
    let (resolved, origin) =
        install::resolve_install(stored, &exe_dir, || Uuid::new_v4().to_string());
    if origin.needs_save() {
        persist_install(state, &resolved);
    }
    *guard = Some(resolved.clone());
    resolved
}

fn store_install(state: &AppState, next: crate::install::InstallState) {
    persist_install(state, &next);
    if let Ok(mut guard) = state.install.lock() {
        *guard = Some(next);
    }
}

#[tauri::command]
pub fn install_id(state: State<'_, AppState>) -> Result<String, String> {
    Ok(ensure_install(&state).install_id)
}

#[tauri::command]
pub fn forced_update_skips(
    state: State<'_, AppState>,
    version: String,
) -> Result<crate::install::SkipState, String> {
    let install = ensure_install(&state);
    Ok(crate::install::skip_state(&install, &version))
}

#[tauri::command]
pub fn forced_update_skip(
    state: State<'_, AppState>,
    version: String,
) -> Result<crate::install::SkipState, String> {
    let mut install = ensure_install(&state);
    let result = crate::install::record_skip(&mut install, &version);
    store_install(&state, install);
    Ok(result)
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

fn resolve_update_base(state: &AppState) -> String {
    let from_vault = match state.vault.lock() {
        Ok(g) => match g.as_ref() {
            Some(v) if v.is_linked() => Some(normalize_server(v.server_url().map(String::from))),
            _ => None,
        },
        Err(_) => None,
    };

    if let Some(base) = from_vault {
        if let Ok(mut cached) = state.update_base.lock() {
            *cached = Some(base.clone());
        }
        return base;
    }

    state
        .update_base
        .lock()
        .ok()
        .and_then(|c| c.clone())
        .unwrap_or_else(|| DEFAULT_SERVER_URL.to_string())
}

fn update_endpoint(
    state: &AppState,
    channel: crate::updater::UpdateChannel,
    lang: &str,
    install_id: Option<String>,
    os: Option<String>,
) -> (String, String) {
    let base = resolve_update_base(state);
    let install_id = install_id.unwrap_or_default();
    let os = match os {
        Some(s) if !s.trim().is_empty() => s,
        _ => runtime_os_string(),
    };
    let url = crate::updater::build_update_url(
        &base,
        env!("CARGO_PKG_VERSION"),
        state.portable,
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
        &state,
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

#[derive(Serialize, Deserialize, Default)]
pub struct DesktopConfigDto {
    #[serde(default)]
    umami_url: String,
    #[serde(default)]
    umami_website_id: String,
    #[serde(default)]
    from_server: String,
}

#[tauri::command]
pub async fn fetch_desktop_config(app: tauri::AppHandle) -> Result<DesktopConfigDto, String> {
    off_thread(move || {
        use tauri::Manager;
        let state = app.state::<AppState>();
        if !net_begin(&state, NetDuty::Config, false) {
            return Err("config_skipped".to_string());
        }
        let out = fetch_desktop_config_blocking(&state);
        net_finish(
            &state,
            NetDuty::Config,
            !matches!(out.as_deref_err(), Some("config_fetch_failed")),
        );
        out
    })
    .await?
}

fn fetch_desktop_config_blocking(state: &AppState) -> Result<DesktopConfigDto, String> {
    let base = resolve_update_base(state);
    let url = crate::updater::build_config_url(&base);
    let client = http_client();
    let resp = client
        .get(&url)
        .send()
        .map_err(|_| "config_fetch_failed".to_string())?;
    if !resp.status().is_success() {
        return Err("config_fetch_failed".to_string());
    }
    let mut dto: DesktopConfigDto = resp.json().map_err(|_| "config_fetch_failed".to_string())?;
    dto.from_server = base;
    Ok(dto)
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
        &state,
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

#[tauri::command]
pub fn set_titlebar_rtl(app: AppHandle, rtl: bool) -> Result<bool, String> {
    let Some(window) = app.get_webview_window("main") else {
        return Ok(false);
    };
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

pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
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
    credential_id: Uuid,
    press_enter: bool,
    copy: bool,
) -> Result<AutoTypeOutcome, String> {
    let (secret, algorithm, digits, period) = {
        let guard = lock_state(&state)?;
        let vault = guard.as_ref().ok_or("locked")?;
        if vault.codes_locked(now_unix() as i64) {
            return Err(SERVER_CHECK_ERR.to_string());
        }
        let c = vault.get_credential(credential_id).ok_or("not_found")?;
        (
            c.secret_base32.clone(),
            c.algorithm.clone(),
            c.digits,
            c.period,
        )
    };

    totp::generate(&secret, &algorithm, digits, period, now_unix())
        .map_err(|_| "invalid_secret".to_string())?;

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
        let remaining = totp::seconds_remaining(period, now);
        if remaining < 3 {
            std::thread::sleep(std::time::Duration::from_secs(remaining + 1));
            now = now_unix();
        }

        let aimed = will_type && fgwin::restore_foreground(target);
        std::thread::sleep(std::time::Duration::from_millis(80));

        let Ok(code) = totp::generate(&secret, &algorithm, digits, period, now) else {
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
mod import_export_tests {
    use super::*;
    use crate::portable;

    fn tmp_vault_path(name: &str) -> std::path::PathBuf {
        let mut p = std::env::temp_dir();
        p.push(format!("shesh-test-{}-{}.vault", name, Uuid::new_v4()));
        p
    }

    fn cred(label: &str, account: Option<&str>, secret: &str, folders: Vec<Uuid>) -> Credential {
        Credential {
            id: Uuid::nil(),
            label: label.to_string(),
            account: account.map(String::from),
            secret_base32: secret.to_string(),
            algorithm: DEFAULT_ALGORITHM.to_string(),
            digits: DEFAULT_DIGITS,
            period: DEFAULT_PERIOD,
            folder_ids: folders,
            logo: None,
            server_id: None,
            created_at: 0,
            updated_at: 0,
            deleted: false,
            is_shared: false,
            shared_by: None,
            collection_ids: Vec::new(),
            server_revision: None,
            pending: PendingEdits::default(),
        }
    }

    fn idents(vault: &Vault) -> Vec<(String, Option<String>, String)> {
        vault
            .list_credentials()
            .iter()
            .map(|c| (c.label.clone(), c.account.clone(), c.secret_base32.clone()))
            .collect()
    }

    fn to_dtos(items: Vec<portable::ImportItem>) -> Vec<ImportItemDto> {
        items.into_iter().map(Into::into).collect()
    }

    fn dto(label: &str, secret: &str) -> ImportItemDto {
        ImportItemDto {
            label: label.into(),
            account: None,
            secret_base32: secret.into(),
            logo: None,
            tags: vec![],
            algorithm: None,
            digits: None,
            period: None,
        }
    }

    #[test]
    fn export_then_import_into_a_fresh_vault_is_identical() {
        let password = Uuid::new_v4().to_string();
        for format in ["json", "csv", "uri"] {
            let src_path = tmp_vault_path("src");
            let mut src = Vault::create(&src_path, &password).unwrap();
            src.add_credential(cred("GitHub", Some("octocat"), "JBSWY3DPEHPK3PXP", vec![]));
            src.add_credential(cred("Amazon", None, "NBSWY3DPEB3W64TM", vec![]));
            src.add_credential(cred(
                "Acme, Inc",
                Some("ops@acme.example"),
                "GEZDGNBVGY3TQOJQ",
                vec![],
            ));
            src.save().unwrap();
            let before = idents(&src);

            let creds = src.list_credentials();
            let content = match format {
                "json" => portable::export_json(&creds),
                "csv" => portable::export_csv(&creds),
                _ => portable::export_uris(&creds),
            };

            let dst_path = tmp_vault_path("dst");
            let mut dst = Vault::create(&dst_path, &password).unwrap();
            assert!(dst.list_credentials().is_empty());

            let res = import_into_vault(
                &mut dst,
                to_dtos(portable::parse_import(&content)),
                true,
                None,
                None,
            )
            .unwrap();
            assert_eq!(res.imported, 3, "format {format}");
            assert_eq!(res.skipped, 0, "format {format}");
            assert_eq!(idents(&dst), before, "format {format} lost or changed data");

            let again = import_into_vault(
                &mut dst,
                to_dtos(portable::parse_import(&content)),
                true,
                None,
                None,
            )
            .unwrap();
            assert_eq!(again.imported, 0, "format {format}");
            assert_eq!(again.skipped, 3, "format {format}");
            assert_eq!(idents(&dst).len(), 3, "format {format}");

            let _ = std::fs::remove_file(&src_path);
            let _ = std::fs::remove_file(&dst_path);
        }
    }

    #[test]
    fn website_json_export_imports_cleanly() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("site");
        let mut vault = Vault::create(&path, &password).unwrap();
        let site_json = r#"[
            { "label": "GitHub (octocat)", "secret_base32": "JBSWY3DPEHPK3PXP", "logo": "github", "issuer": "Shesh" },
            { "label": "Amazon", "secret_base32": "NBSWY3DPEB3W64TM", "logo": null, "issuer": "Shesh" }
        ]"#;
        let res = import_into_vault(
            &mut vault,
            to_dtos(portable::parse_import(site_json)),
            true,
            None,
            None,
        )
        .unwrap();
        assert_eq!(res.imported, 2);
        assert_eq!(
            idents(&vault)
                .iter()
                .map(|(l, _, _)| l.clone())
                .collect::<Vec<_>>(),
            vec!["GitHub (octocat)".to_string(), "Amazon".to_string()]
        );
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn ente_tags_become_folders() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("tags");
        let mut vault = Vault::create(&path, &password).unwrap();
        let existing = vault.add_folder("Work");

        let ente = "otpauth://totp/GitHub:octocat?secret=JBSWY3DPEHPK3PXP&issuer=GitHub\
                    &codeDisplay=%7B%22tags%22%3A%5B%22Work%22%2C%22Dev%22%5D%7D\n\
                    otpauth://totp/Amazon:shopper@example.com?secret=NBSWY3DPEB3W64TM&issuer=Amazon\
                    &codeDisplay=%7B%22tags%22%3A%5B%22Work%22%5D%7D";
        let res = import_into_vault(
            &mut vault,
            to_dtos(portable::parse_import(ente)),
            true,
            None,
            None,
        )
        .unwrap();

        assert_eq!(res.imported, 2);
        assert_eq!(
            res.folders_created, 1,
            "only the missing 'Dev' folder is new"
        );
        assert_eq!(vault.list_folders().len(), 2);

        let dev = vault
            .list_folders()
            .iter()
            .find(|f| f.name == "Dev")
            .map(|f| f.id)
            .expect("Dev folder");

        let creds = vault.list_credentials();
        let github = creds.iter().find(|c| c.label == "GitHub").unwrap();
        assert!(github.folder_ids.contains(&existing));
        assert!(github.folder_ids.contains(&dev));
        let amazon = creds.iter().find(|c| c.label == "Amazon").unwrap();
        assert_eq!(amazon.folder_ids, vec![existing]);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn ente_tags_are_named_the_way_the_server_names_folders() {
        let path = tmp_vault_path("tag-names");
        let mut vault = Vault::create(&path, &Uuid::new_v4().to_string()).unwrap();
        let existing = vault.add_folder("Work");
        let secret = data_encoding::BASE32_NOPAD.encode(&rand::random::<[u8; 10]>());
        let mut github = dto("GitHub", &secret);
        github.tags = vec!["\u{1c}Work\u{1f}".into(), "\u{1c}\u{1f}".into()];

        let res = import_into_vault(&mut vault, vec![github], true, None, None).unwrap();

        assert_eq!(res.imported, 1);
        assert_eq!(res.folders_created, 0);
        assert_eq!(vault.list_folders().len(), 1);
        assert_eq!(vault.list_credentials()[0].folder_ids, vec![existing]);

        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn invalid_secrets_are_skipped() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("bad");
        let mut vault = Vault::create(&path, &password).unwrap();
        let items = vec![dto("Good", "JBSWY3DPEHPK3PXP"), dto("Bad", "not-base32!!")];
        let res = import_into_vault(&mut vault, items, true, None, None).unwrap();
        assert_eq!(res.imported, 1);
        assert_eq!(res.skipped, 1);
        let _ = std::fs::remove_file(&path);
    }

    fn quota_items(n: usize) -> Vec<ImportItemDto> {
        const SECRETS: [&str; 6] = [
            "JBSWY3DPEHPK3PXP",
            "KRSXG5CTMVRXEZLU",
            "MFRGGZDFMZTWQ2LK",
            "NBSWY3DPEB3W64TM",
            "ONSWG4TFOQ======",
            "PB2WY3DPO5XXE3DE",
        ];
        (0..n)
            .map(|i| dto(&format!("Site {i}"), SECRETS[i % SECRETS.len()]))
            .collect()
    }

    #[test]
    fn an_import_stops_at_the_plan_quota() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("quota");
        let mut vault = Vault::create(&path, &password).unwrap();
        let res = import_into_vault(&mut vault, quota_items(5), true, Some(2), Some(5)).unwrap();
        assert_eq!(res.imported, 2);
        assert_eq!(res.limit_skipped, 3);
        assert_eq!(res.limit_max, Some(5));
        assert_eq!(res.skipped, 0, "the quota drop is NOT a duplicate skip");
        assert_eq!(vault.list_credentials().len(), 2);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn an_import_into_a_full_plan_imports_nothing() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("quota-full");
        let mut vault = Vault::create(&path, &password).unwrap();
        let res = import_into_vault(&mut vault, quota_items(3), true, Some(0), Some(5)).unwrap();
        assert_eq!(res.imported, 0);
        assert_eq!(res.limit_skipped, 3);
        assert_eq!(res.limit_max, Some(5));
        assert!(vault.list_credentials().is_empty());
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn duplicates_do_not_consume_the_quota() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("quota-dup");
        let mut vault = Vault::create(&path, &password).unwrap();
        import_into_vault(&mut vault, quota_items(2), true, None, None).unwrap();

        let res = import_into_vault(&mut vault, quota_items(3), true, Some(1), Some(3)).unwrap();
        assert_eq!(res.imported, 1);
        assert_eq!(res.skipped, 2);
        assert_eq!(res.limit_skipped, 0);
        assert_eq!(res.limit_max, None);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn no_quota_means_no_cap() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("quota-none");
        let mut vault = Vault::create(&path, &password).unwrap();
        let res = import_into_vault(&mut vault, quota_items(6), true, None, None).unwrap();
        assert_eq!(res.imported, 6);
        assert_eq!(res.limit_skipped, 0);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_local_only_vault_has_no_quota() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("quota-local");
        let mut vault = Vault::create(&path, &password).unwrap();
        import_into_vault(&mut vault, quota_items(6), true, None, None).unwrap();
        assert_eq!(credential_quota_left(&vault), None);
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_linked_vault_reports_its_remaining_quota() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("quota-linked");
        let mut vault = Vault::create(&path, &password).unwrap();
        vault.set_link(
            "https://example.test".into(),
            "token".into(),
            Some("a@b.c".into()),
            None,
        );
        assert_eq!(credential_quota_left(&vault), None);

        vault.set_plan_max_credentials(Some(5));
        import_into_vault(&mut vault, quota_items(4), true, Some(5), Some(5)).unwrap();
        assert_eq!(credential_quota_left(&vault), Some(1));

        import_into_vault(&mut vault, quota_items(6), true, Some(1), Some(5)).unwrap();
        assert_eq!(credential_quota_left(&vault), Some(0));
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_non_default_credential_keeps_its_parameters_through_export_and_import() {
        let password = Uuid::new_v4().to_string();
        for format in ["json", "csv", "uri"] {
            let src_path = tmp_vault_path("params-src");
            let mut src = Vault::create(&src_path, &password).unwrap();
            let mut github = cred("GitHub", Some("octocat"), "JBSWY3DPEHPK3PXP", vec![]);
            github.algorithm = "SHA256".to_string();
            github.digits = 8;
            github.period = 60;
            src.add_credential(github);
            let mut acme = cred("Acme", None, "GEZDGNBVGY3TQOJQ", vec![]);
            acme.algorithm = "SHA512".to_string();
            acme.digits = 7;
            acme.period = 15;
            src.add_credential(acme);
            src.add_credential(cred("Amazon", None, "NBSWY3DPEB3W64TM", vec![]));
            src.save().unwrap();

            let creds = src.list_credentials();
            let content = match format {
                "json" => portable::export_json(&creds),
                "csv" => portable::export_csv(&creds),
                _ => portable::export_uris(&creds),
            };

            let dst_path = tmp_vault_path("params-dst");
            let mut dst = Vault::create(&dst_path, &password).unwrap();
            let res = import_into_vault(
                &mut dst,
                to_dtos(portable::parse_import(&content)),
                true,
                None,
                None,
            )
            .unwrap();
            assert_eq!(res.imported, 3, "format {format}");

            let got: Vec<(String, String, u32, u64)> = dst
                .list_credentials()
                .iter()
                .map(|c| (c.label.clone(), c.algorithm.clone(), c.digits, c.period))
                .collect();
            assert_eq!(
                got,
                vec![
                    ("GitHub".into(), "SHA256".to_string(), 8, 60),
                    ("Acme".into(), "SHA512".to_string(), 7, 15),
                    ("Amazon".into(), "SHA1".to_string(), 6, 30),
                ],
                "format {format} lost the TOTP parameters"
            );

            let _ = std::fs::remove_file(&src_path);
            let _ = std::fs::remove_file(&dst_path);
        }
    }

    #[test]
    fn parameters_from_the_ui_layer_are_normalized_not_trusted() {
        let password = Uuid::new_v4().to_string();
        let path = tmp_vault_path("params-dto");
        let mut vault = Vault::create(&path, &password).unwrap();

        let mut good = dto("Good", "JBSWY3DPEHPK3PXP");
        good.algorithm = Some("sha256".into());
        good.digits = Some(8);
        good.period = Some(60);

        let mut junk = dto("Junk", "KRSXG5CTMVRXEZLU");
        junk.algorithm = Some("MD5".into());
        junk.digits = Some(99);
        junk.period = Some(0);

        let res = import_into_vault(&mut vault, vec![good, junk], true, None, None).unwrap();
        assert_eq!(res.imported, 2);
        assert_eq!(res.skipped, 0);

        let creds = vault.list_credentials();
        let good = creds.iter().find(|c| c.label == "Good").unwrap();
        assert_eq!(
            (good.algorithm.as_str(), good.digits, good.period),
            ("SHA256", 8, 60)
        );
        let junk = creds.iter().find(|c| c.label == "Junk").unwrap();
        assert_eq!(
            (junk.algorithm.as_str(), junk.digits, junk.period),
            (DEFAULT_ALGORITHM, DEFAULT_DIGITS, DEFAULT_PERIOD)
        );

        for c in vault.list_credentials() {
            assert!(
                totp::generate(&c.secret_base32, &c.algorithm, c.digits, c.period, 0).is_ok(),
                "{} does not generate",
                c.label
            );
        }
        let _ = std::fs::remove_file(&path);
    }

    #[test]
    fn a_period_above_120_seconds_is_skipped_on_import_not_stored_as_30() {
        let path = tmp_vault_path("params-period-ceiling");
        let password = uuid::Uuid::new_v4().to_string();
        let secret = || data_encoding::BASE32_NOPAD.encode(&rand::random::<[u8; 10]>());
        let mut vault = Vault::create(&path, &password).unwrap();

        let mut ceiling = dto("Ceiling", &secret());
        ceiling.period = Some(120);
        let mut slow = dto("Slow", &secret());
        slow.period = Some(150);

        let res = import_into_vault(&mut vault, vec![ceiling, slow], true, None, None).unwrap();
        assert_eq!(res.imported, 1);
        assert_eq!(res.skipped, 1);
        let creds = vault.list_credentials();
        assert_eq!(creds.len(), 1);
        assert_eq!((creds[0].label.as_str(), creds[0].period), ("Ceiling", 120));
        assert_eq!(
            validate_secret(&secret(), "SHA1", 6, 121),
            Err("invalid_totp_period".to_string())
        );
        let _ = std::fs::remove_file(&path);
    }
}

#[cfg(test)]
mod server_url_tests {
    use super::*;

    #[test]
    fn typed_link_accepts_https_and_trims_the_trailing_slash() {
        assert_eq!(
            vet_link_origin(Some("https://shesh.net/".into())).unwrap(),
            "https://shesh.net"
        );
        assert_eq!(
            vet_link_origin(Some("  https://self.hosted.example:8443  ".into())).unwrap(),
            "https://self.hosted.example:8443"
        );
    }

    #[test]
    fn typed_link_falls_back_to_the_default_when_empty() {
        assert_eq!(vet_link_origin(None).unwrap(), DEFAULT_SERVER_URL);
        assert_eq!(
            vet_link_origin(Some("   ".into())).unwrap(),
            DEFAULT_SERVER_URL
        );
    }

    #[test]
    fn typed_link_refuses_plaintext_origins() {
        for url in [
            "http://shesh.net",
            "http://192.0.2.10:8091",
            "http://localhost.evil.example",
            "ftp://shesh.net",
        ] {
            assert_eq!(
                vet_link_origin(Some(url.into())).unwrap_err(),
                "server_url_insecure",
                "{url} must not be allowed to link"
            );
        }
    }

    #[test]
    fn typed_link_allows_the_developer_loopback_over_http() {
        for url in [
            "http://localhost:8091",
            "http://127.0.0.1:8091",
            "http://[::1]:8091",
        ] {
            assert_eq!(vet_link_origin(Some(url.into())).unwrap(), url);
        }
    }

    #[test]
    fn typed_link_reads_a_bare_host_as_https() {
        assert_eq!(
            vet_link_origin(Some("shesh.net".into())).unwrap(),
            "https://shesh.net"
        );
        assert_eq!(
            vet_link_origin(Some("shesh.net/".into())).unwrap(),
            "https://shesh.net"
        );
    }

    #[test]
    fn typed_link_reports_an_unparseable_address_separately() {
        assert_eq!(
            vet_link_origin(Some("https://".into())).unwrap_err(),
            "server_url_invalid"
        );
    }

    #[test]
    fn normalize_server_is_untouched_for_stored_origins() {
        assert_eq!(
            normalize_server(Some("http://legacy.example/".into())),
            "http://legacy.example"
        );
        assert_eq!(normalize_server(None), DEFAULT_SERVER_URL);
    }

    #[test]
    fn normalize_server_keeps_the_scheme_separator() {
        assert_eq!(normalize_server(Some("https://".into())), "https://");
        assert_eq!(
            normalize_server(Some("https://host/".into())),
            "https://host"
        );
        assert_eq!(
            normalize_server(Some("https://host///".into())),
            "https://host"
        );
        assert_eq!(normalize_server(Some("  host//  ".into())), "host");
        assert!(tauri::Url::parse(&normalize_server(Some("https://host/".into()))).is_ok());
    }

    #[test]
    fn join_uses_the_same_non_greedy_trim() {
        assert_eq!(join("https://host/", "/api/x"), "https://host/api/x");
        assert_eq!(join("https://host", "/api/x"), "https://host/api/x");
        assert_eq!(join("https://", "/api/x"), "https:///api/x");
    }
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
mod analytics_tests {
    use super::*;

    #[test]
    fn analytics_endpoint_is_built_off_the_configured_base() {
        assert_eq!(
            join(
                &normalize_server(Some("https://umami.example".into())),
                "/api/send"
            ),
            "https://umami.example/api/send"
        );
        assert_eq!(
            join(
                &normalize_server(Some("https://umami.example/".into())),
                "/api/send"
            ),
            "https://umami.example/api/send"
        );
    }

    #[test]
    fn an_empty_base_is_refused_rather_than_defaulted() {
        for base in ["", "   "] {
            assert_eq!(
                send_analytics_event_blocking(base.to_string(), json!({})).unwrap_err(),
                "analytics_not_configured"
            );
        }
    }

    #[test]
    fn the_user_agent_names_the_app() {
        let ua = analytics_user_agent();
        assert!(ua.starts_with("CodeSheshDesktop/"));
        assert!(ua.ends_with(env!("CARGO_PKG_VERSION")));
    }
}

#[cfg(test)]
mod version_header_tests {
    use super::*;
    use std::io::{Read, Write};

    fn raw_request_from(client: reqwest::blocking::Client) -> String {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!(
            "http://{}/api/v1/desktop/sync",
            listener.local_addr().unwrap()
        );
        let server = std::thread::spawn(move || {
            let (mut stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(std::time::Duration::from_secs(5)))
                .unwrap();
            let mut received = Vec::new();
            let mut chunk = [0u8; 1024];
            while !received.windows(4).any(|w| w == b"\r\n\r\n") {
                let n = stream.read(&mut chunk).unwrap();
                if n == 0 {
                    break;
                }
                received.extend_from_slice(&chunk[..n]);
            }
            stream
                .write_all(b"HTTP/1.1 204 No Content\r\nContent-Length: 0\r\n\r\n")
                .unwrap();
            String::from_utf8_lossy(&received).to_lowercase()
        });
        let _ = client.get(url).send();
        server.join().unwrap()
    }

    #[test]
    fn every_request_names_this_build() {
        let raw = raw_request_from(http_client());

        assert!(raw.contains(&format!("x-app-version: {}", env!("CARGO_PKG_VERSION"))));
        assert!(!raw.contains("x-legacy-id-map"));
    }

    #[test]
    fn a_vault_with_number_ids_asks_for_the_map_and_still_names_this_build() {
        let client = crate::legacy_ids::asking_for_map(http_client_builder())
            .build()
            .unwrap();

        let raw = raw_request_from(client);

        assert!(raw.contains(&format!("x-app-version: {}", env!("CARGO_PKG_VERSION"))));
        assert!(raw.contains("x-legacy-id-map: 1"));
    }
}

#[cfg(test)]
mod revoke_this_device_tests {
    use super::*;
    use serde_json::json;
    use std::io::{Read, Write};
    use std::sync::mpsc;

    const INSTALL_ID: &str = "this-computer-install";
    const OWN_ROW_ID: &str = "4f1c2a3b-5d6e-4f70-8a91-b2c3d4e5f607";
    const OTHER_ROW_ID: &str = "9a8b7c6d-5e4f-4a3b-9c2d-1e0f2a3b4c5d";

    fn header_value(head: &str, name: &str) -> String {
        head.lines()
            .find_map(|line| {
                let (key, value) = line.split_once(':')?;
                key.trim()
                    .eq_ignore_ascii_case(name)
                    .then(|| value.trim().to_string())
            })
            .unwrap_or_default()
    }

    fn serve_device_list(
        list: Option<String>,
        device_public_key: String,
    ) -> (String, mpsc::Receiver<String>) {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let server = format!("http://{}", listener.local_addr().unwrap());
        let (requests, received_requests) = mpsc::channel();
        std::thread::spawn(move || {
            for mut stream in listener.incoming().flatten() {
                let _ = stream.set_read_timeout(Some(std::time::Duration::from_secs(5)));
                let mut received = Vec::new();
                let mut chunk = [0u8; 1024];
                while !received.windows(4).any(|w| w == b"\r\n\r\n") {
                    match stream.read(&mut chunk) {
                        Ok(0) | Err(_) => break,
                        Ok(n) => received.extend_from_slice(&chunk[..n]),
                    }
                }
                let head = String::from_utf8_lossy(&received).to_string();
                let request_line = head.lines().next().unwrap_or_default().to_string();
                let is_get = request_line.starts_with("GET ");
                let _ = requests.send(request_line.clone());
                let (sealed_header, body) = match (is_get, &list) {
                    (true, Some(list)) => {
                        let path = request_line.split(' ').nth(1).unwrap_or_default();
                        let nonce = header_value(&head, crate::transport::NONCE_HEADER);
                        let aad =
                            crate::transport::response_aad("GET", path, 200, INSTALL_ID, &nonce);
                        let envelope = crate::transport::server_seal_response(
                            &device_public_key,
                            "application/json",
                            list.as_bytes(),
                            &aad,
                        )
                        .unwrap();
                        (
                            format!(
                                "{}: {}\r\n",
                                crate::transport::TRANSPORT_HEADER,
                                crate::transport::SEALED_V1
                            ),
                            envelope.to_string(),
                        )
                    }
                    (true, None) => continue,
                    (false, _) => (String::new(), String::new()),
                };
                let response = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n{sealed_header}Content-Length: {}\r\nConnection: close\r\n\r\n{}",
                    body.len(),
                    body
                );
                let _ = stream.write_all(response.as_bytes());
            }
        });
        (server, received_requests)
    }

    fn this_device() -> (TransportCtx, String) {
        let keys = crate::transport::generate_keypair();
        (
            TransportCtx {
                device_private_key: keys.private_key,
                server_public_key: crate::transport::generate_keypair().public_key,
                device_id: INSTALL_ID.to_string(),
            },
            keys.public_key,
        )
    }

    fn revoke_against(list: Option<String>) -> (DeviceRevoke, Vec<String>) {
        let (tp, device_public_key) = this_device();
        let (server, received_requests) = serve_device_list(list, device_public_key);
        let revoked = revoke_this_device(&http_client(), &server, "token", &tp);
        (revoked, received_requests.try_iter().collect())
    }

    #[test]
    fn deletes_its_own_row_by_the_public_id_the_list_names() {
        let (revoked, requests) = revoke_against(Some(
            json!([
                { "id": OTHER_ROW_ID, "install_id": "another-computer-install" },
                { "id": OWN_ROW_ID, "install_id": INSTALL_ID },
            ])
            .to_string(),
        ));

        assert_eq!(revoked, DeviceRevoke::Removed);
        assert_eq!(
            requests,
            vec![
                "GET /api/users/me/desktop-devices HTTP/1.1".to_string(),
                format!("DELETE /api/users/me/desktop-devices/{OWN_ROW_ID} HTTP/1.1"),
            ]
        );
    }

    #[test]
    fn leaves_the_other_computers_alone_when_its_own_row_is_gone() {
        let (revoked, requests) = revoke_against(Some(
            json!([
                { "id": OTHER_ROW_ID, "install_id": "another-computer-install" },
            ])
            .to_string(),
        ));

        assert_eq!(revoked, DeviceRevoke::NotRemoved);
        assert_eq!(
            requests,
            vec!["GET /api/users/me/desktop-devices HTTP/1.1".to_string()]
        );
    }

    #[test]
    fn reports_the_server_unreachable_when_the_list_never_arrives() {
        let (revoked, requests) = revoke_against(None);

        assert_eq!(revoked, DeviceRevoke::ServerUnreachable);
        assert_eq!(
            requests,
            vec!["GET /api/users/me/desktop-devices HTTP/1.1".to_string()]
        );
    }

    #[test]
    fn leaves_the_other_computers_alone_when_the_list_is_unreadable() {
        let (revoked, requests) = revoke_against(Some("not a device list".to_string()));

        assert_eq!(revoked, DeviceRevoke::NotRemoved);
        assert_eq!(
            requests,
            vec!["GET /api/users/me/desktop-devices HTTP/1.1".to_string()]
        );
    }

    fn linked_state(dir: &std::path::Path, server: &str) -> AppState {
        let vault_path = dir.join("shesh.vault");
        let mut vault = Vault::create(&vault_path, &Uuid::new_v4().to_string()).unwrap();
        vault.set_link(server.to_string(), Uuid::new_v4().to_string(), None, None);
        vault.save().unwrap();
        AppState {
            vault: Mutex::new(Some(vault)),
            data_dir: dir.to_path_buf(),
            vault_path,
            portable: false,
            background: false,
            pending_link: Mutex::new(None),
            needs_reauth: Mutex::new(false),
            close_to_tray: Mutex::new(true),
            update_base: Mutex::new(None),
            install: Mutex::new(Some(crate::install::InstallState {
                install_id: INSTALL_ID.to_string(),
                ..Default::default()
            })),
            last_server_contact: Mutex::new(0),
            autotype_target: Mutex::new(0),
            net: Mutex::new(NetState::default()),
            server_update_required: Mutex::new(false),
            last_activity: Mutex::new(None),
        }
    }

    fn sealed_linked_state(
        dir: &std::path::Path,
        list: Option<String>,
    ) -> (AppState, mpsc::Receiver<String>) {
        let keys = crate::transport::generate_keypair();
        let (server, requests) = serve_device_list(list, keys.public_key.clone());
        let state = linked_state(dir, &server);
        {
            let mut g = state.vault.lock().unwrap();
            let v = g.as_mut().unwrap();
            v.set_transport_device_keys(keys.private_key, keys.public_key);
            v.set_transport_server_public_key(crate::transport::generate_keypair().public_key);
            v.save().unwrap();
        }
        (state, requests)
    }

    fn is_linked(state: &AppState) -> bool {
        state.vault.lock().unwrap().as_ref().unwrap().is_linked()
    }

    fn needs_reauth(state: &AppState) -> bool {
        *state.needs_reauth.lock().unwrap()
    }

    #[test]
    fn disconnecting_without_a_server_unlinks_here_and_says_the_server_was_unreachable() {
        let dir = tempfile::tempdir().unwrap();
        let (state, _requests) = sealed_linked_state(dir.path(), None);

        let outcome = link_disconnect_blocking(&state).unwrap();

        assert_eq!(
            outcome,
            LinkDisconnected {
                server_unreachable: true
            }
        );
        assert!(!is_linked(&state));
    }

    #[test]
    fn disconnecting_with_the_server_answering_says_nothing_about_the_server() {
        let dir = tempfile::tempdir().unwrap();
        let (state, requests) = sealed_linked_state(
            dir.path(),
            Some(json!([{ "id": OWN_ROW_ID, "install_id": INSTALL_ID }]).to_string()),
        );

        let outcome = link_disconnect_blocking(&state).unwrap();

        assert_eq!(
            outcome,
            LinkDisconnected {
                server_unreachable: false
            }
        );
        assert!(!is_linked(&state));
        assert_eq!(
            requests.try_iter().collect::<Vec<_>>(),
            vec![
                "GET /api/users/me/desktop-devices HTTP/1.1".to_string(),
                format!("DELETE /api/users/me/desktop-devices/{OWN_ROW_ID} HTTP/1.1"),
            ]
        );
    }

    #[test]
    fn disconnecting_without_a_transport_key_unlinks_here_without_asking_the_server() {
        let dir = tempfile::tempdir().unwrap();
        let (server, requests) = serve_device_list(
            Some(json!([{ "id": OWN_ROW_ID, "install_id": INSTALL_ID }]).to_string()),
            crate::transport::generate_keypair().public_key,
        );
        let state = linked_state(dir.path(), &server);

        let outcome = link_disconnect_blocking(&state).unwrap();

        assert_eq!(
            outcome,
            LinkDisconnected {
                server_unreachable: true
            }
        );
        assert!(!is_linked(&state));
        assert_eq!(requests.try_iter().count(), 0);
    }

    #[test]
    fn a_link_without_its_transport_keys_must_be_relinked() {
        let dir = tempfile::tempdir().unwrap();
        let state = linked_state(dir.path(), "https://shesh.example.com");

        assert_eq!(
            sealed_transport(&state).err().as_deref(),
            Some("reauth_required")
        );
        assert!(needs_reauth(&state));

        let keys = crate::transport::generate_keypair();
        {
            let mut g = state.vault.lock().unwrap();
            g.as_mut()
                .unwrap()
                .set_transport_device_keys(keys.private_key, keys.public_key);
        }
        *state.needs_reauth.lock().unwrap() = false;
        assert_eq!(
            sealed_transport(&state).err().as_deref(),
            Some("reauth_required")
        );
        assert!(needs_reauth(&state));
    }

    #[test]
    fn a_link_with_both_keys_uses_the_sealed_transport() {
        let dir = tempfile::tempdir().unwrap();
        let (state, _requests) = sealed_linked_state(dir.path(), None);

        let tp = sealed_transport(&state).unwrap();

        assert_eq!(tp.device_id, INSTALL_ID);
        assert!(!needs_reauth(&state));
    }
}

#[cfg(test)]
mod otpauth_link_fields_tests {
    use super::*;

    fn secret() -> String {
        data_encoding::BASE32_NOPAD.encode(Uuid::new_v4().as_bytes())
    }

    #[test]
    fn a_link_without_a_name_leaves_the_name_empty() {
        let secret = secret();
        let fields = otpauth_link_fields(format!("otpauth://totp/?secret={secret}"))
            .unwrap()
            .unwrap();
        assert_eq!(fields.label, "");
        assert_eq!(fields.secret_base32, secret);
        assert_eq!(
            (fields.algorithm.as_str(), fields.digits, fields.period),
            ("SHA1", 6, 30)
        );
    }

    #[test]
    fn an_email_name_without_an_issuer_is_split_as_on_import() {
        let fields =
            otpauth_link_fields(format!("otpauth://totp/me@example.com?secret={}", secret()))
                .unwrap()
                .unwrap();
        assert_eq!(
            (fields.label.as_str(), fields.account.as_str()),
            ("me", "me@example.com")
        );
    }

    #[test]
    fn supported_parameters_are_kept_in_any_case() {
        let fields = otpauth_link_fields(format!(
            "otpauth://totp/Acme:me?secret={}&ALGORITHM=sha512&Digits=8&pErIoD=45",
            secret()
        ))
        .unwrap()
        .unwrap();
        assert_eq!(
            (fields.algorithm.as_str(), fields.digits, fields.period),
            ("SHA512", 8, 45)
        );
    }

    #[test]
    fn an_unsupported_parameter_is_refused_rather_than_replaced() {
        for (query, code) in [
            ("algorithm=MD5", "invalid_totp_algorithm"),
            ("digits=9", "invalid_totp_digits"),
            ("digits=six", "invalid_totp_digits"),
            ("period=0", "invalid_totp_period"),
            ("period=121", "invalid_totp_period"),
            ("period=-30", "invalid_totp_period"),
        ] {
            let link = format!("otpauth://totp/Acme:me?secret={}&{query}", secret());
            assert_eq!(otpauth_link_fields(link).unwrap_err(), code, "{query}");
        }
    }

    #[test]
    fn text_that_is_not_a_link_is_not_read() {
        assert_eq!(otpauth_link_fields(secret()).unwrap(), None);
    }
}

#[cfg(test)]
mod relink_classification_tests {
    use super::*;

    const KEY_REQUIRED: &str = r#"{"detail":"desktop_transport_key_required"}"#;

    #[test]
    fn a_transport_key_required_answer_asks_for_a_relink_on_every_request() {
        assert!(matches!(
            api_answer(409, KEY_REQUIRED),
            Err(ApiErr::RelinkRequired)
        ));
        assert!(matches!(
            classify_plain(409, KEY_REQUIRED),
            HttpErr::TransportKeyRequired
        ));
    }

    #[test]
    fn other_answers_keep_their_own_error() {
        assert!(matches!(
            api_answer(409, r#"{"detail":"folder_name_taken"}"#),
            Err(ApiErr::Detail(code)) if code == "folder_name_taken"
        ));
        assert!(matches!(
            api_answer(400, KEY_REQUIRED),
            Err(ApiErr::Detail(_))
        ));
    }
}
