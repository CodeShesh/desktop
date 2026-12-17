#![cfg(windows)]

use shesh_desktop::selfupdate;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

#[path = "support/updater_signing.rs"]
mod updater_signing;

const STUB_EXE: &str = r"C:\Windows\System32\rundll32.exe";

fn spaced_install(tmp: &Path) -> (PathBuf, PathBuf, PathBuf, usize) {
    let dir = tmp.join("Code Shesh Portable");
    std::fs::create_dir_all(&dir).unwrap();

    let stub = std::fs::read(STUB_EXE).expect("rundll32 must be readable");
    let current = dir.join("shesh_desktop.exe");
    std::fs::write(&current, &stub).unwrap();

    let mut newer = stub.clone();
    newer.extend_from_slice(&[0u8; 4096]);
    let staged = selfupdate::staged_exe_path(&current);
    std::fs::write(&staged, &newer).unwrap();

    let log = selfupdate::update_log_path(&current);
    (current, staged, log, newer.len())
}

fn stage_signed_update(current: &Path, log: &Path) -> (usize, String) {
    const ZIP: &[u8] = include_bytes!("fixtures/signed-portable.zip");
    let (pubkey, signature) = updater_signing::sign(ZIP);

    let staged = selfupdate::stage_update(ZIP, &signature, &pubkey, true, current, log)
        .expect("the signed fixture must stage");
    (std::fs::read(&staged).unwrap().len(), pubkey)
}

fn wait_for_swap(current: &Path, staged: &Path, expect_len: usize) -> bool {
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let swapped = !staged.exists()
            && std::fs::metadata(current)
                .map(|m| m.len() as usize == expect_len)
                .unwrap_or(false);
        if swapped {
            return true;
        }
        if Instant::now() >= deadline {
            return false;
        }
        std::thread::sleep(Duration::from_millis(200));
    }
}

fn wait_for_log_line(log: &Path, marker: &str) -> String {
    let deadline = Instant::now() + Duration::from_secs(30);
    loop {
        let body = std::fs::read_to_string(log).unwrap_or_default();
        if body.contains(marker) || Instant::now() >= deadline {
            return body;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
}

#[test]
fn helper_swaps_the_exe_in_a_path_with_spaces_and_logs_it() {
    let tmp = tempfile::tempdir().unwrap();
    let (current, staged, log, new_len) = spaced_install(tmp.path());
    assert!(current.to_string_lossy().contains("Code Shesh Portable"));

    let pid = selfupdate::spawn_swap_helper(&staged, &current, &log, false)
        .expect("the helper must start and report in");
    assert!(pid > 0);

    assert!(
        wait_for_swap(&current, &staged, new_len),
        "the exe was not replaced; update.log:\n{}",
        std::fs::read_to_string(&log).unwrap_or_default()
    );

    let body = wait_for_log_line(&log, "helper finished");
    assert!(body.contains("helper spawned"), "log:\n{body}");
    assert!(body.contains("helper confirmed running"), "log:\n{body}");
    assert!(body.contains("] start"), "log:\n{body}");
    assert!(body.contains("swap ok"), "log:\n{body}");
    assert!(body.contains("relaunched"), "log:\n{body}");
    assert!(body.contains("helper finished"), "log:\n{body}");
    assert!(!body.contains("FAILED"), "log:\n{body}");
    assert!(body.starts_with('['), "log:\n{body}");
}

#[test]
fn boot_swap_completes_an_interrupted_update() {
    let tmp = tempfile::tempdir().unwrap();
    let (current, staged, log, _) = spaced_install(tmp.path());
    let (new_len, pubkey) = stage_signed_update(&current, &log);
    let marker = selfupdate::boot_marker_path(&current);

    assert!(
        selfupdate::run_pending_boot_swap(&current, &log, false, &pubkey),
        "boot must take over the pending swap"
    );
    assert!(marker.exists());

    assert!(
        wait_for_swap(&current, &staged, new_len),
        "boot swap did not replace the exe; update.log:\n{}",
        std::fs::read_to_string(&log).unwrap_or_default()
    );
    let body = std::fs::read_to_string(&log).unwrap();
    assert!(
        body.contains("verified against the embedded pubkey"),
        "the boot swap must say it re-verified; log:\n{body}"
    );
    assert!(
        body.contains("completing the interrupted update"),
        "log:\n{body}"
    );
    assert!(body.contains("swap ok"), "log:\n{body}");
}

#[test]
fn boot_swap_discards_a_staged_build_that_is_not_signed() {
    let tmp = tempfile::tempdir().unwrap();
    let (current, staged, log, _) = spaced_install(tmp.path());
    let marker = selfupdate::boot_marker_path(&current);
    let app_before = std::fs::read(&current).unwrap();

    assert!(
        !selfupdate::run_pending_boot_swap(&current, &log, false, selfupdate::UPDATER_PUBKEY_B64),
        "an unsigned staged build must never take over the boot"
    );
    assert!(!staged.exists(), "it must be deleted, not left to retry");
    assert!(!marker.exists());
    assert_eq!(
        std::fs::read(&current).unwrap(),
        app_before,
        "the app itself must be untouched"
    );
    let body = std::fs::read_to_string(&log).unwrap();
    assert!(body.contains("REFUSING the staged build"), "log:\n{body}");
    assert!(body.contains("update_package_missing"), "log:\n{body}");
}

#[test]
fn boot_swap_discards_a_staged_build_that_was_tampered_with() {
    let tmp = tempfile::tempdir().unwrap();
    let (current, staged, log, _) = spaced_install(tmp.path());
    let (_, pubkey) = stage_signed_update(&current, &log);
    std::fs::write(&staged, b"MZ an attacker's build").unwrap();

    assert!(!selfupdate::run_pending_boot_swap(
        &current, &log, false, &pubkey
    ));
    assert!(!staged.exists());
    assert!(!selfupdate::staged_package_path(&current).exists());
    assert!(!selfupdate::staged_signature_path(&current).exists());
    let body = std::fs::read_to_string(&log).unwrap();
    assert!(body.contains("update_staged_mismatch"), "log:\n{body}");
}

#[test]
fn boot_swap_is_a_no_op_without_a_staged_build() {
    let tmp = tempfile::tempdir().unwrap();
    let (current, staged, log, _) = spaced_install(tmp.path());
    std::fs::remove_file(&staged).unwrap();
    let marker = selfupdate::boot_marker_path(&current);
    let package = selfupdate::staged_package_path(&current);
    let signature = selfupdate::staged_signature_path(&current);
    std::fs::write(&marker, "stale").unwrap();
    std::fs::write(&package, b"leftover").unwrap();
    std::fs::write(&signature, b"leftover").unwrap();

    assert!(!selfupdate::run_pending_boot_swap(
        &current,
        &log,
        false,
        selfupdate::UPDATER_PUBKEY_B64
    ));
    assert!(!marker.exists(), "a stale marker must be cleared");
    assert!(!package.exists(), "the installed package must be cleared");
    assert!(!signature.exists(), "its signature must be cleared too");
}

#[test]
fn boot_swap_discards_a_staged_build_it_already_failed_on() {
    let tmp = tempfile::tempdir().unwrap();
    let (current, staged, log, _) = spaced_install(tmp.path());
    let (_, pubkey) = stage_signed_update(&current, &log);
    let marker = selfupdate::boot_marker_path(&current);

    let meta = std::fs::metadata(&staged).unwrap();
    let mtime = meta
        .modified()
        .unwrap()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs();
    std::fs::write(&marker, selfupdate::staged_stamp(meta.len(), mtime)).unwrap();

    assert!(!selfupdate::run_pending_boot_swap(
        &current, &log, false, &pubkey
    ));
    assert!(
        !staged.exists(),
        "the unusable staged build must be deleted"
    );
    assert!(!marker.exists());
    assert!(!selfupdate::staged_package_path(&current).exists());
    assert!(std::fs::read_to_string(&log)
        .unwrap()
        .contains("discarding unusable staged build"));
}
