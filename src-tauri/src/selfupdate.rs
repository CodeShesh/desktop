use std::io::Read;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

pub const UPDATER_PUBKEY_B64: &str = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6IENBRjE3QkUwRDgwRUJBREIKUldUYnVnN1k0SHZ4eW5pd01yRE5iQ3cxZ2sxT1l4dzFiUkV3Q2QwYW1BK20vVlI5a2UvR2doR28K";

fn b64_to_string(value: &str) -> Result<String, String> {
    let raw = data_encoding::BASE64
        .decode(value.trim().as_bytes())
        .map_err(|_| "update_signature_invalid".to_string())?;
    String::from_utf8(raw).map_err(|_| "update_signature_invalid".to_string())
}

pub fn verify_signature(data: &[u8], signature_b64: &str, pubkey_b64: &str) -> Result<(), String> {
    let pk = minisign_verify::PublicKey::decode(&b64_to_string(pubkey_b64)?)
        .map_err(|_| "update_pubkey_invalid".to_string())?;
    let sig = minisign_verify::Signature::decode(&b64_to_string(signature_b64)?)
        .map_err(|_| "update_signature_invalid".to_string())?;
    pk.verify(data, &sig, true)
        .map_err(|_| "update_signature_invalid".to_string())
}

pub fn bytes_are_zip(bytes: &[u8]) -> bool {
    matches!(
        bytes.get(..4),
        Some(b"PK\x03\x04") | Some(b"PK\x05\x06") | Some(b"PK\x07\x08")
    )
}

const MAX_EXE_BYTES: u64 = 256 * 1024 * 1024;

pub fn extract_exe_from_zip(zip_bytes: &[u8]) -> Result<Vec<u8>, String> {
    fn invalid<E>(_: E) -> String {
        "update_artifact_invalid".to_string()
    }
    let reader = std::io::Cursor::new(zip_bytes);
    let mut archive = zip::ZipArchive::new(reader).map_err(invalid)?;

    let mut best: Option<(usize, u64)> = None;
    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(invalid)?;
        if !entry.is_file() {
            continue;
        }
        let name = entry.name().map_err(invalid)?.to_ascii_lowercase();
        if !name.ends_with(".exe") {
            continue;
        }
        let size = entry.size();
        if best.map(|(_, s)| size > s).unwrap_or(true) {
            best = Some((i, size));
        }
    }

    let (index, declared) = best.ok_or_else(|| "update_artifact_no_exe".to_string())?;
    if declared == 0 || declared > MAX_EXE_BYTES {
        return Err("update_artifact_invalid".to_string());
    }
    let mut entry = archive.by_index(index).map_err(invalid)?;
    let mut out = Vec::new();
    entry.read_to_end(&mut out).map_err(invalid)?;
    if out.len() as u64 != declared {
        return Err("update_artifact_invalid".to_string());
    }
    Ok(out)
}

pub fn staged_exe_path(current_exe: &Path) -> PathBuf {
    let stem = current_exe
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "app".to_string());
    let dir = current_exe.parent().unwrap_or_else(|| Path::new("."));
    dir.join(format!("{stem}.new.exe"))
}

pub fn staged_package_path(current_exe: &Path) -> PathBuf {
    let stem = current_exe
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "app".to_string());
    let dir = current_exe.parent().unwrap_or_else(|| Path::new("."));
    dir.join(format!("{stem}.new.pkg"))
}

pub fn staged_signature_path(current_exe: &Path) -> PathBuf {
    with_extension_suffix(staged_package_path(current_exe), ".sig")
}

fn with_extension_suffix(path: PathBuf, suffix: &str) -> PathBuf {
    let mut s = path.into_os_string();
    s.push(suffix);
    PathBuf::from(s)
}

pub fn boot_marker_path(current_exe: &Path) -> PathBuf {
    let dir = current_exe.parent().unwrap_or_else(|| Path::new("."));
    dir.join(".update-pending")
}

pub fn clear_staged_update(current_exe: &Path) {
    for path in [
        staged_exe_path(current_exe),
        staged_package_path(current_exe),
        staged_signature_path(current_exe),
        boot_marker_path(current_exe),
    ] {
        let _ = std::fs::remove_file(path);
    }
}

pub fn verified_staged_exe_bytes(current_exe: &Path, pubkey_b64: &str) -> Result<Vec<u8>, String> {
    let package = std::fs::read(staged_package_path(current_exe))
        .map_err(|_| "update_package_missing".to_string())?;
    let signature = std::fs::read_to_string(staged_signature_path(current_exe))
        .map_err(|_| "update_package_missing".to_string())?;
    verify_signature(&package, signature.trim(), pubkey_b64)?;
    if bytes_are_zip(&package) {
        extract_exe_from_zip(&package)
    } else {
        Ok(package)
    }
}

pub fn staged_build_is_trusted(current_exe: &Path, pubkey_b64: &str) -> Result<(), String> {
    let trusted = verified_staged_exe_bytes(current_exe, pubkey_b64)?;
    let on_disk = std::fs::read(staged_exe_path(current_exe))
        .map_err(|_| "update_staged_missing".to_string())?;
    if on_disk == trusted {
        Ok(())
    } else {
        Err("update_staged_mismatch".to_string())
    }
}

const LOG_MAX_BYTES: u64 = 512 * 1024;

pub fn update_log_path(current_exe: &Path) -> PathBuf {
    let dir = current_exe.parent().unwrap_or_else(|| Path::new("."));
    dir.join("update.log")
}

pub fn resolve_log_path(current_exe: &Path, data_dir: &Path) -> PathBuf {
    let beside = update_log_path(current_exe);
    if dir_is_writable(beside.parent().unwrap_or_else(|| Path::new("."))) {
        beside
    } else {
        data_dir.join("update.log")
    }
}

fn dir_is_writable(dir: &Path) -> bool {
    let probe = dir.join(".update-write-probe");
    match std::fs::write(&probe, b"") {
        Ok(()) => {
            let _ = std::fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

pub fn format_log_line(unix_secs: u64, message: &str) -> String {
    let days = (unix_secs / 86_400) as i64;
    let secs_of_day = unix_secs % 86_400;
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe as i64 + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!(
        "[{y:04}-{m:02}-{d:02}T{h:02}:{mi:02}:{s:02}Z] {message}",
        h = secs_of_day / 3600,
        mi = (secs_of_day % 3600) / 60,
        s = secs_of_day % 60,
    )
}

const LOG_OPEN_ATTEMPTS: u32 = 40;
const LOG_OPEN_RETRY_DELAY: Duration = Duration::from_millis(25);

fn is_sharing_violation(err: &std::io::Error) -> bool {
    cfg!(windows) && err.raw_os_error() == Some(32)
}

pub fn log_line(log_path: &Path, message: &str) {
    if std::fs::metadata(log_path)
        .map(|m| m.len() > LOG_MAX_BYTES)
        .unwrap_or(false)
    {
        let _ = std::fs::write(log_path, b"");
    }
    let line = format_log_line(unix_now(), message);
    for attempt in 0..LOG_OPEN_ATTEMPTS {
        match std::fs::OpenOptions::new()
            .create(true)
            .append(true)
            .open(log_path)
        {
            Ok(mut f) => {
                let _ = writeln!(f, "{line}");
                return;
            }
            Err(e) if is_sharing_violation(&e) && attempt + 1 < LOG_OPEN_ATTEMPTS => {
                std::thread::sleep(LOG_OPEN_RETRY_DELAY)
            }
            Err(_) => return,
        }
    }
}

pub fn helper_token() -> String {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0);
    format!("{}-{}", std::process::id(), nanos)
}

pub fn helper_start_marker(token: &str) -> String {
    format!("[helper {token}] start")
}

pub fn swap_script(
    token: &str,
    staged_exe: &Path,
    current_exe: &Path,
    log_path: &Path,
    background: bool,
) -> String {
    let staged = staged_exe.display();
    let current = current_exe.display();
    let log = log_path.display();
    let relaunch_args = if background {
        format!(" {}", crate::autostart::BACKGROUND_FLAG)
    } else {
        String::new()
    };
    format!(
        "@echo off\r\n\
         setlocal\r\n\
         set \"LOG={log}\"\r\n\
         set \"STAGED={staged}\"\r\n\
         set \"CURRENT={current}\"\r\n\
         echo [helper {token}] start >>\"%LOG%\" 2>&1\r\n\
         echo [helper {token}] staged=\"%STAGED%\" >>\"%LOG%\" 2>&1\r\n\
         echo [helper {token}] target=\"%CURRENT%\" >>\"%LOG%\" 2>&1\r\n\
         if not exist \"%STAGED%\" (\r\n\
         echo [helper {token}] FAILED staged file is missing >>\"%LOG%\" 2>&1\r\n\
         goto done\r\n\
         )\r\n\
         set TRIES=0\r\n\
         :retry\r\n\
         set /a TRIES+=1\r\n\
         move /Y \"%STAGED%\" \"%CURRENT%\" >>\"%LOG%\" 2>&1\r\n\
         if not errorlevel 1 goto swapped\r\n\
         echo [helper {token}] move attempt %TRIES% failed, exe still locked >>\"%LOG%\" 2>&1\r\n\
         if %TRIES% GEQ 30 goto giveup\r\n\
         ping -n 2 127.0.0.1 >nul\r\n\
         goto retry\r\n\
         :swapped\r\n\
         echo [helper {token}] swap ok after %TRIES% attempts >>\"%LOG%\" 2>&1\r\n\
         start \"\" \"%CURRENT%\"{relaunch_args}\r\n\
         if errorlevel 1 (\r\n\
         echo [helper {token}] FAILED relaunch could not start the app >>\"%LOG%\" 2>&1\r\n\
         ) else (\r\n\
         echo [helper {token}] relaunched >>\"%LOG%\" 2>&1\r\n\
         )\r\n\
         goto done\r\n\
         :giveup\r\n\
         echo [helper {token}] FAILED could not replace the exe after %TRIES% attempts >>\"%LOG%\" 2>&1\r\n\
         :done\r\n\
         echo [helper {token}] helper finished >>\"%LOG%\" 2>&1\r\n\
         (goto) 2>nul & del \"%~f0\"\r\n"
    )
}

#[cfg(windows)]
pub fn spawn_swap_helper(
    staged_exe: &Path,
    current_exe: &Path,
    log_path: &Path,
    background: bool,
) -> Result<u32, String> {
    use std::os::windows::process::CommandExt;
    use std::process::Stdio;

    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

    let token = helper_token();
    let script = swap_script(&token, staged_exe, current_exe, log_path, background);
    let script_path = std::env::temp_dir().join(format!("codeshesh-update-{token}.bat"));
    std::fs::write(&script_path, script).map_err(|_| "update_write_failed".to_string())?;
    log_line(
        log_path,
        &format!("helper script written: {}", script_path.display()),
    );

    let mut cmd = std::process::Command::new("cmd");
    cmd.arg("/C")
        .arg(&script_path)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW | CREATE_NEW_PROCESS_GROUP);

    let child = cmd.spawn().map_err(|e| {
        log_line(log_path, &format!("helper spawn FAILED: {e}"));
        "update_helper_failed".to_string()
    })?;
    let pid = child.id();
    log_line(log_path, &format!("helper spawned pid={pid} token={token}"));

    let marker = helper_start_marker(&token);
    if wait_for_log_marker(log_path, &marker, std::time::Duration::from_secs(5)) {
        log_line(log_path, "helper confirmed running");
        Ok(pid)
    } else {
        log_line(
            log_path,
            "helper did NOT report in — aborting the swap, the app stays open",
        );
        Err("update_helper_failed".to_string())
    }
}

#[cfg(not(windows))]
pub fn spawn_swap_helper(
    _staged_exe: &Path,
    _current_exe: &Path,
    log_path: &Path,
    _background: bool,
) -> Result<u32, String> {
    log_line(log_path, "swap helper is only supported on Windows");
    Err("update_helper_failed".to_string())
}

pub fn wait_for_log_marker(log_path: &Path, marker: &str, timeout: std::time::Duration) -> bool {
    let deadline = std::time::Instant::now() + timeout;
    loop {
        if std::fs::read_to_string(log_path)
            .map(|s| s.contains(marker))
            .unwrap_or(false)
        {
            return true;
        }
        if std::time::Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    }
}

pub fn stage_update(
    bytes: &[u8],
    signature_b64: &str,
    pubkey_b64: &str,
    from_zip: bool,
    current_exe: &Path,
    log_path: &Path,
) -> Result<PathBuf, String> {
    log_line(
        log_path,
        &format!("staging update: {} bytes, from_zip={from_zip}", bytes.len()),
    );
    verify_signature(bytes, signature_b64, pubkey_b64).map_err(|e| {
        log_line(log_path, &format!("signature verification FAILED: {e}"));
        e
    })?;
    log_line(log_path, "signature verified against the embedded pubkey");

    let exe_bytes = if from_zip {
        let exe = extract_exe_from_zip(bytes).map_err(|e| {
            log_line(log_path, &format!("zip extraction FAILED: {e}"));
            e
        })?;
        log_line(
            log_path,
            &format!("extracted exe from zip: {} bytes", exe.len()),
        );
        exe
    } else {
        bytes.to_vec()
    };

    let staged = staged_exe_path(current_exe);
    let package = staged_package_path(current_exe);
    let sig_path = staged_signature_path(current_exe);
    clear_staged_update(current_exe);

    let write = |path: &Path, bytes: &[u8]| -> Result<(), String> {
        std::fs::write(path, bytes).map_err(|e| {
            log_line(log_path, &format!("writing {} FAILED: {e}", path.display()));
            "update_write_failed".to_string()
        })
    };
    write(&package, bytes)?;
    write(&sig_path, signature_b64.trim().as_bytes())?;
    write(&staged, &exe_bytes)?;

    log_line(
        log_path,
        &format!(
            "staged at {} with its signed package at {}",
            staged.display(),
            package.display()
        ),
    );
    Ok(staged)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BootSwapDecision {
    Nothing,
    Swap,
    Discard,
}

pub fn staged_stamp(len: u64, mtime_secs: u64) -> String {
    format!("{len}:{mtime_secs}")
}

pub fn boot_swap_decision(
    staged_exists: bool,
    staged_len: u64,
    stamp: &str,
    marker: Option<&str>,
) -> BootSwapDecision {
    if !staged_exists {
        return BootSwapDecision::Nothing;
    }
    if staged_len == 0 {
        return BootSwapDecision::Discard;
    }
    if marker == Some(stamp) {
        return BootSwapDecision::Discard;
    }
    BootSwapDecision::Swap
}

#[cfg(not(windows))]
pub fn run_pending_boot_swap(
    _current_exe: &Path,
    _log_path: &Path,
    _background: bool,
    _pubkey_b64: &str,
) -> bool {
    false
}

#[cfg(windows)]
pub fn run_pending_boot_swap(
    current_exe: &Path,
    log_path: &Path,
    background: bool,
    pubkey_b64: &str,
) -> bool {
    let staged = staged_exe_path(current_exe);
    let marker_path = boot_marker_path(current_exe);

    let meta = std::fs::metadata(&staged).ok();
    let staged_exists = meta.is_some();
    if !staged_exists {
        clear_staged_update(current_exe);
        return false;
    }

    let len = meta.as_ref().map(|m| m.len()).unwrap_or(0);
    let mtime = meta
        .as_ref()
        .and_then(|m| m.modified().ok())
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0);
    let stamp = staged_stamp(len, mtime);
    let marker = std::fs::read_to_string(&marker_path).ok();

    match boot_swap_decision(true, len, &stamp, marker.as_deref()) {
        BootSwapDecision::Nothing => false,
        BootSwapDecision::Discard => {
            log_line(
                log_path,
                &format!(
                    "boot: discarding unusable staged build {} (already attempted or empty)",
                    staged.display()
                ),
            );
            clear_staged_update(current_exe);
            false
        }
        BootSwapDecision::Swap => {
            if let Err(reason) = staged_build_is_trusted(current_exe, pubkey_b64) {
                log_line(
                    log_path,
                    &format!(
                        "boot: REFUSING the staged build at {} ({reason}). Deleting it and starting the current build instead.",
                        staged.display()
                    ),
                );
                clear_staged_update(current_exe);
                return false;
            }
            log_line(
                log_path,
                "boot: staged build verified against the embedded pubkey",
            );
            log_line(
                log_path,
                &format!(
                    "boot: a staged build is waiting ({} bytes) — completing the interrupted update",
                    len
                ),
            );
            let _ = std::fs::write(&marker_path, &stamp);
            match spawn_swap_helper(&staged, current_exe, log_path, background) {
                Ok(_) => true,
                Err(_) => {
                    log_line(
                        log_path,
                        "boot: helper could not be started — booting the current build instead",
                    );
                    false
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "../tests/support/updater_signing.rs"]
mod updater_signing;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn embedded_pubkey_matches_tauri_conf() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let conf_key = conf["plugins"]["updater"]["pubkey"].as_str().unwrap();
        assert_eq!(conf_key, UPDATER_PUBKEY_B64);
    }

    #[test]
    fn embedded_pubkey_decodes() {
        let text = b64_to_string(UPDATER_PUBKEY_B64).unwrap();
        assert!(text.starts_with("untrusted comment:"));
        minisign_verify::PublicKey::decode(&text).unwrap();
    }

    #[test]
    fn rejects_garbage_signature() {
        let err = verify_signature(b"hello", "not-base64!!", UPDATER_PUBKEY_B64).unwrap_err();
        assert_eq!(err, "update_signature_invalid");
    }

    #[test]
    fn verifies_a_minisign_signature_and_rejects_tampering_and_other_keys() {
        const PAYLOAD: &[u8] = include_bytes!("../tests/fixtures/signed-artifact.bin");
        let (pubkey, signature) = updater_signing::sign(PAYLOAD);

        verify_signature(PAYLOAD, &signature, &pubkey).expect("valid signature");

        let mut tampered = PAYLOAD.to_vec();
        tampered.push(b'X');
        assert_eq!(
            verify_signature(&tampered, &signature, &pubkey).unwrap_err(),
            "update_signature_invalid"
        );

        let (other_pubkey, _) = updater_signing::sign(PAYLOAD);
        assert_eq!(
            verify_signature(PAYLOAD, &signature, &other_pubkey).unwrap_err(),
            "update_signature_invalid"
        );
        assert_eq!(
            verify_signature(PAYLOAD, &signature, UPDATER_PUBKEY_B64).unwrap_err(),
            "update_signature_invalid"
        );
    }

    #[test]
    fn counting_endpoint_url_is_still_recognised_as_a_zip_by_its_bytes() {
        assert!(bytes_are_zip(b"PK\x03\x04rest of the archive"));
        assert!(!bytes_are_zip(b"MZ\x90\x00 this is a PE binary"));
        assert!(bytes_are_zip(b"PK\x05\x06"));
        assert!(bytes_are_zip(b"PK\x07\x08"));
        assert!(!bytes_are_zip(b"PK"));
        assert!(!bytes_are_zip(b""));
    }

    #[test]
    fn extracts_largest_exe_from_zip() {
        use std::io::Write;
        use zip::write::SimpleFileOptions;

        let mut buf = Vec::new();
        {
            let mut w = zip::ZipWriter::new(std::io::Cursor::new(&mut buf));
            let opts = SimpleFileOptions::default();
            w.start_file("README.txt", opts).unwrap();
            w.write_all(b"hello").unwrap();
            w.start_file("tiny-helper.exe", opts).unwrap();
            w.write_all(b"MZ small").unwrap();
            w.start_file("shesh_desktop.exe", opts).unwrap();
            w.write_all(&vec![7u8; 4096]).unwrap();
            w.finish().unwrap();
        }

        let exe = extract_exe_from_zip(&buf).unwrap();
        assert_eq!(exe.len(), 4096);
        assert!(exe.iter().all(|b| *b == 7));
    }

    #[test]
    fn extracts_the_exe_from_a_compress_archive_portable_zip() {
        const ZIP: &[u8] = include_bytes!("../tests/fixtures/compress-archive-portable.zip");
        const EXE: &[u8] = include_bytes!("../tests/fixtures/compress-archive-portable.exe.bin");
        assert_eq!(extract_exe_from_zip(ZIP).unwrap(), EXE);
    }

    #[test]
    fn a_build_staged_by_an_older_zip_crate_still_passes_the_boot_check() {
        const ZIP: &[u8] = include_bytes!("../tests/fixtures/signed-portable.zip");
        const STAGED_BY_ZIP7: &[u8] =
            include_bytes!("../tests/fixtures/signed-portable.zip7-extracted.exe.bin");
        let (pubkey, zip_signature) = updater_signing::sign(ZIP);

        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("shesh_desktop.exe");
        std::fs::write(&exe, b"OLD").unwrap();
        std::fs::write(staged_package_path(&exe), ZIP).unwrap();
        std::fs::write(staged_signature_path(&exe), &zip_signature).unwrap();
        std::fs::write(staged_exe_path(&exe), STAGED_BY_ZIP7).unwrap();

        staged_build_is_trusted(&exe, &pubkey)
            .expect("an exe staged by zip 7.2 must still be trusted");
    }

    fn stored_exe_zip() -> Vec<u8> {
        use std::io::Write;
        use zip::write::SimpleFileOptions;

        let mut buf = Vec::new();
        {
            let mut w = zip::ZipWriter::new(std::io::Cursor::new(&mut buf));
            let opts =
                SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
            w.start_file("shesh_desktop.exe", opts).unwrap();
            w.write_all(&[7u8; 4096]).unwrap();
            w.finish().unwrap();
        }
        buf
    }

    fn patch_u32(zip: &mut [u8], local_at: usize, central_at: usize, value: u32) {
        let find = |sig: [u8; 4]| zip.windows(4).position(|w| w == sig).unwrap();
        let local = find([0x50, 0x4b, 0x03, 0x04]);
        let central = find([0x50, 0x4b, 0x01, 0x02]);
        zip[local + local_at..local + local_at + 4].copy_from_slice(&value.to_le_bytes());
        zip[central + central_at..central + central_at + 4].copy_from_slice(&value.to_le_bytes());
    }

    #[test]
    fn malformed_portable_zips_are_refused_without_a_panic() {
        let good = stored_exe_zip();
        assert_eq!(extract_exe_from_zip(&good).unwrap(), vec![7u8; 4096]);

        let mut cases: Vec<(&str, Vec<u8>)> = Vec::new();
        cases.push(("truncated", good[..good.len() / 2].to_vec()));

        let mut bad_crc = good.clone();
        let data = bad_crc.windows(8).position(|w| w == [7u8; 8]).unwrap();
        bad_crc[data + 100] = 8;
        cases.push(("bad crc", bad_crc));

        for (label, size) in [
            ("declared larger than its data", 8192u32),
            ("declared smaller than its data", 1024),
            ("declared to be nearly 4 GiB", 0xFFFF_FFF0),
        ] {
            let mut zip = good.clone();
            patch_u32(&mut zip, 22, 24, size);
            cases.push((label, zip));
        }

        let mut encrypted = good.clone();
        patch_u32(&mut encrypted, 6, 8, 0x0000_0001);
        cases.push(("encrypted", encrypted));

        for (label, zip) in cases {
            let outcome = std::panic::catch_unwind(|| extract_exe_from_zip(&zip));
            assert_eq!(
                outcome
                    .unwrap_or_else(|_| panic!("{label}: panicked"))
                    .map(|exe| exe.len()),
                Err("update_artifact_invalid".to_string()),
                "{label}"
            );
        }
    }

    #[test]
    fn zip_without_exe_is_an_error() {
        use std::io::Write;
        use zip::write::SimpleFileOptions;

        let mut buf = Vec::new();
        {
            let mut w = zip::ZipWriter::new(std::io::Cursor::new(&mut buf));
            w.start_file("README.txt", SimpleFileOptions::default())
                .unwrap();
            w.write_all(b"nothing here").unwrap();
            w.finish().unwrap();
        }
        assert_eq!(
            extract_exe_from_zip(&buf).unwrap_err(),
            "update_artifact_no_exe"
        );
        assert_eq!(
            extract_exe_from_zip(b"not a zip at all").unwrap_err(),
            "update_artifact_invalid"
        );
    }

    #[test]
    fn staged_path_sits_next_to_the_exe() {
        let p = staged_exe_path(Path::new(r"C:\portable\shesh_desktop.exe"));
        assert_eq!(p, PathBuf::from(r"C:\portable\shesh_desktop.new.exe"));
    }

    #[test]
    fn swap_script_retries_the_move_and_restarts() {
        let script = swap_script(
            "1234-99",
            Path::new(r"C:\portable\shesh_desktop.new.exe"),
            Path::new(r"C:\portable\shesh_desktop.exe"),
            Path::new(r"C:\portable\update.log"),
            false,
        );
        assert!(script.contains(r#"set "STAGED=C:\portable\shesh_desktop.new.exe""#));
        assert!(script.contains(r#"set "CURRENT=C:\portable\shesh_desktop.exe""#));
        assert!(script.contains(r#"set "LOG=C:\portable\update.log""#));
        assert!(script.contains(r#"move /Y "%STAGED%" "%CURRENT%""#));
        assert!(script.contains(r#"start "" "%CURRENT%""#));
        assert!(script.contains("if not errorlevel 1 goto swapped"));
        assert!(script.contains("if %TRIES% GEQ 30 goto giveup"));
        assert!(script.contains("ping -n 2 127.0.0.1"));
        assert!(!script.contains("tasklist"));
        assert!(!script.contains(" | "));
        assert!(!script.contains("timeout /t"));
        let done_at = script.find(":done").unwrap();
        let del_at = script.find(r#"del "%~f0""#).unwrap();
        assert!(done_at < del_at);
        assert!(script.contains("helper finished"));
        assert!(script.contains(&helper_start_marker("1234-99")));
        assert!(!script.contains("--background"));
    }

    #[test]
    fn swap_script_relaunches_hidden_when_the_app_started_in_the_background() {
        let script = swap_script(
            "1234-99",
            Path::new(r"C:\portable\shesh_desktop.new.exe"),
            Path::new(r"C:\portable\shesh_desktop.exe"),
            Path::new(r"C:\portable\update.log"),
            true,
        );
        assert!(script.contains(r#"start "" "%CURRENT%" --background"#));
        assert!(!script.contains(r#"move /Y "%STAGED%" "%CURRENT%" --background"#));
        assert!(crate::autostart::wants_background(["--background"]));
    }

    #[test]
    fn swap_script_quotes_paths_with_spaces() {
        let dir = r"C:\Users\Example User\Desktop\Code Shesh Portable";
        let script = swap_script(
            "77-1",
            Path::new(&format!(r"{dir}\shesh_desktop.new.exe")),
            Path::new(&format!(r"{dir}\shesh_desktop.exe")),
            Path::new(&format!(r"{dir}\update.log")),
            false,
        );

        assert!(script.contains(&format!(r#"set "STAGED={dir}\shesh_desktop.new.exe""#)));
        assert!(script.contains(&format!(r#"set "CURRENT={dir}\shesh_desktop.exe""#)));
        assert!(script.contains(&format!(r#"set "LOG={dir}\update.log""#)));

        for line in script.lines() {
            if let Some(idx) = line.find("Code Shesh Portable") {
                let before = &line[..idx];
                assert!(
                    before.matches('"').count() % 2 == 1,
                    "unquoted spaced path in: {line}"
                );
            }
        }
        assert!(script.contains(r#"move /Y "%STAGED%" "%CURRENT%" >>"%LOG%" 2>&1"#));
        assert!(script.contains(r#"del "%~f0""#));
    }

    #[cfg(windows)]
    #[test]
    fn log_paths_sit_next_to_the_exe() {
        assert_eq!(
            update_log_path(Path::new(r"C:\Code Shesh\shesh_desktop.exe")),
            PathBuf::from(r"C:\Code Shesh\update.log")
        );
        assert_eq!(
            boot_marker_path(Path::new(r"C:\Code Shesh\shesh_desktop.exe")),
            PathBuf::from(r"C:\Code Shesh\.update-pending")
        );
    }

    #[cfg(windows)]
    #[test]
    fn log_path_falls_back_to_the_data_dir_when_the_exe_dir_is_unwritable() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("shesh_desktop.exe");
        let data = tmp.path().join("data");
        std::fs::create_dir_all(&data).unwrap();
        assert_eq!(resolve_log_path(&exe, &data), tmp.path().join("update.log"));
        let missing = Path::new(r"Z:\definitely\not\here\shesh_desktop.exe");
        assert_eq!(resolve_log_path(missing, &data), data.join("update.log"));
    }

    #[test]
    fn log_lines_are_timestamped_and_appended() {
        let tmp = tempfile::tempdir().unwrap();
        let log = tmp.path().join("update.log");
        log_line(&log, "first");
        log_line(&log, "second");
        let body = std::fs::read_to_string(&log).unwrap();
        assert!(body.contains("first"));
        assert!(body.contains("second"));
        assert_eq!(body.lines().count(), 2);
        assert!(body.starts_with('['));
    }

    #[test]
    #[cfg(windows)]
    fn a_log_line_waits_out_another_writer_instead_of_vanishing() {
        use std::os::windows::fs::OpenOptionsExt;
        const FILE_SHARE_READ: u32 = 0x0000_0001;

        let tmp = tempfile::tempdir().unwrap();
        let log = tmp.path().join("update.log");
        std::fs::write(&log, "").unwrap();

        let holder = std::fs::OpenOptions::new()
            .write(true)
            .share_mode(FILE_SHARE_READ)
            .open(&log)
            .unwrap();
        let releaser = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(250));
            drop(holder);
        });

        log_line(&log, "helper confirmed running");
        releaser.join().unwrap();

        assert!(
            std::fs::read_to_string(&log)
                .unwrap()
                .contains("helper confirmed running"),
            "a line written while another process held the log must still land"
        );
    }

    #[test]
    fn an_impossible_log_path_is_given_up_on_at_once() {
        let tmp = tempfile::tempdir().unwrap();
        let blocker = tmp.path().join("not-a-dir");
        std::fs::write(&blocker, b"x").unwrap();
        let log = blocker.join("update.log");

        let started = std::time::Instant::now();
        log_line(&log, "nowhere to write this");
        assert!(
            started.elapsed() < Duration::from_millis(500),
            "a permanent failure must not be retried"
        );
        assert!(!log.exists());
    }

    #[test]
    fn formats_utc_timestamps() {
        assert_eq!(format_log_line(0, "boot"), "[1970-01-01T00:00:00Z] boot");
        assert_eq!(
            format_log_line(1_785_085_445, "swap"),
            "[2026-07-26T17:04:05Z] swap"
        );
    }

    #[test]
    fn boot_swap_decisions() {
        let stamp = staged_stamp(4096, 1_785_000_000);
        assert_eq!(staged_stamp(4096, 1_785_000_000), "4096:1785000000");

        assert_eq!(
            boot_swap_decision(false, 0, &stamp, None),
            BootSwapDecision::Nothing
        );
        assert_eq!(
            boot_swap_decision(true, 4096, &stamp, None),
            BootSwapDecision::Swap
        );
        assert_eq!(
            boot_swap_decision(true, 4096, &stamp, Some("999:1")),
            BootSwapDecision::Swap
        );
        assert_eq!(
            boot_swap_decision(true, 4096, &stamp, Some(&stamp)),
            BootSwapDecision::Discard
        );
        assert_eq!(
            boot_swap_decision(true, 0, &stamp, None),
            BootSwapDecision::Discard
        );
    }

    #[test]
    fn stage_update_verifies_and_writes_next_to_the_exe() {
        const PAYLOAD: &[u8] = include_bytes!("../tests/fixtures/signed-artifact.bin");
        let (pubkey, signature) = updater_signing::sign(PAYLOAD);

        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("Code Shesh Portable");
        std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("shesh_desktop.exe");
        std::fs::write(&exe, b"OLD").unwrap();
        let log = update_log_path(&exe);

        let staged = stage_update(PAYLOAD, &signature, &pubkey, false, &exe, &log).unwrap();
        assert_eq!(staged, dir.join("shesh_desktop.new.exe"));
        assert_eq!(std::fs::read(&staged).unwrap(), PAYLOAD);
        assert!(std::fs::read_to_string(&log)
            .unwrap()
            .contains("signature verified"));

        let package = staged_package_path(&exe);
        let sig_path = staged_signature_path(&exe);
        assert_eq!(package, dir.join("shesh_desktop.new.pkg"));
        assert_eq!(sig_path, dir.join("shesh_desktop.new.pkg.sig"));
        assert_eq!(std::fs::read(&package).unwrap(), PAYLOAD);
        assert_eq!(std::fs::read_to_string(&sig_path).unwrap(), signature);

        std::fs::remove_file(&staged).unwrap();
        let mut bad = PAYLOAD.to_vec();
        bad.push(b'X');
        assert_eq!(
            stage_update(&bad, &signature, &pubkey, false, &exe, &log).unwrap_err(),
            "update_signature_invalid"
        );
        assert!(!staged.exists());

        const ZIP: &[u8] = include_bytes!("../tests/fixtures/signed-portable.zip");
        let (zip_pubkey, zip_signature) = updater_signing::sign(ZIP);
        let staged = stage_update(ZIP, &zip_signature, &zip_pubkey, true, &exe, &log).unwrap();
        assert_eq!(std::fs::read(&staged).unwrap().len(), 2048);
        assert_eq!(std::fs::read(&package).unwrap(), ZIP);
    }

    #[test]
    fn boot_swap_only_trusts_a_correctly_signed_staged_build() {
        const ZIP: &[u8] = include_bytes!("../tests/fixtures/signed-portable.zip");
        let (pubkey, zip_signature) = updater_signing::sign(ZIP);
        let (other_pubkey, _) = updater_signing::sign(ZIP);

        let tmp = tempfile::tempdir().unwrap();
        let dir = tmp.path().join("Code Shesh Portable");
        std::fs::create_dir_all(&dir).unwrap();
        let exe = dir.join("shesh_desktop.exe");
        std::fs::write(&exe, b"OLD").unwrap();
        let log = update_log_path(&exe);
        let staged = staged_exe_path(&exe);

        stage_update(ZIP, &zip_signature, &pubkey, true, &exe, &log).unwrap();
        staged_build_is_trusted(&exe, &pubkey)
            .expect("a correctly staged build must be installable");
        assert_eq!(
            staged_build_is_trusted(&exe, &other_pubkey).unwrap_err(),
            "update_signature_invalid"
        );
        let trusted = verified_staged_exe_bytes(&exe, &pubkey).unwrap();
        assert_eq!(trusted.len(), 2048);
        assert_eq!(trusted, std::fs::read(&staged).unwrap());

        std::fs::write(&staged, b"MZ an attacker's build").unwrap();
        assert_eq!(
            staged_build_is_trusted(&exe, &pubkey).unwrap_err(),
            "update_staged_mismatch"
        );

        let mut tampered = ZIP.to_vec();
        tampered.push(b'X');
        std::fs::write(staged_package_path(&exe), &tampered).unwrap();
        assert_eq!(
            staged_build_is_trusted(&exe, &pubkey).unwrap_err(),
            "update_signature_invalid"
        );

        clear_staged_update(&exe);
        std::fs::write(&staged, b"MZ an attacker's build").unwrap();
        assert_eq!(
            staged_build_is_trusted(&exe, &pubkey).unwrap_err(),
            "update_package_missing"
        );
    }

    #[test]
    fn clearing_a_staged_update_removes_every_artifact() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("shesh_desktop.exe");
        std::fs::write(&exe, b"OLD").unwrap();
        let artifacts = [
            staged_exe_path(&exe),
            staged_package_path(&exe),
            staged_signature_path(&exe),
            boot_marker_path(&exe),
        ];
        for path in &artifacts {
            std::fs::write(path, b"x").unwrap();
        }

        clear_staged_update(&exe);

        for path in &artifacts {
            assert!(!path.exists(), "{} must be gone", path.display());
        }
        assert_eq!(std::fs::read(&exe).unwrap(), b"OLD");
        clear_staged_update(&exe);
    }
}
