use serde::{Deserialize, Serialize};

pub const MAX_FORCED_SKIPS: u32 = 3;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstallState {
    #[serde(default)]
    pub install_id: String,
    #[serde(default)]
    pub exe_dir: String,
    #[serde(default)]
    pub forced_skip_version: String,
    #[serde(default)]
    pub forced_skips_used: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum InstallOrigin {
    Existing,
    Relocated,
    Recreated,
    Created,
}

impl InstallOrigin {
    pub fn needs_save(self) -> bool {
        !matches!(self, InstallOrigin::Existing)
    }
}

fn normalize_dir(dir: &str) -> String {
    let unified: String = dir
        .trim()
        .chars()
        .map(|c| if c == '/' { '\\' } else { c })
        .collect();
    unified.trim_end_matches('\\').to_lowercase()
}

fn without_volume(normalized: &str) -> Option<&str> {
    let bytes = normalized.as_bytes();
    if bytes.len() >= 2 && bytes[1] == b':' && (bytes[0] as char).is_ascii_alphabetic() {
        Some(&normalized[2..])
    } else {
        None
    }
}

pub fn same_installation(stored: &str, current: &str) -> bool {
    let (a, b) = (normalize_dir(stored), normalize_dir(current));
    if a.is_empty() || b.is_empty() {
        return false;
    }
    if a == b {
        return true;
    }
    match (without_volume(&a), without_volume(&b)) {
        (Some(ra), Some(rb)) => !ra.is_empty() && ra.len() > 1 && ra == rb,
        _ => false,
    }
}

pub fn resolve_install(
    stored: Option<InstallState>,
    exe_dir: &str,
    mint: impl FnOnce() -> String,
) -> (InstallState, InstallOrigin) {
    if let Some(mut state) = stored.filter(|s| !s.install_id.trim().is_empty()) {
        if normalize_dir(&state.exe_dir) == normalize_dir(exe_dir) {
            return (state, InstallOrigin::Existing);
        }
        if same_installation(&state.exe_dir, exe_dir) {
            state.exe_dir = exe_dir.to_string();
            return (state, InstallOrigin::Relocated);
        }
        return (
            InstallState {
                install_id: mint(),
                exe_dir: exe_dir.to_string(),
                ..InstallState::default()
            },
            InstallOrigin::Recreated,
        );
    }

    (
        InstallState {
            install_id: mint(),
            exe_dir: exe_dir.to_string(),
            ..InstallState::default()
        },
        InstallOrigin::Created,
    )
}

pub fn folder_key(dir: &str) -> String {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for byte in normalize_dir(dir).as_bytes() {
        hash ^= *byte as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    format!("{:08x}", (hash >> 32) as u32 ^ hash as u32)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct SkipState {
    pub used: u32,
    pub remaining: u32,
    pub blocked: bool,
}

pub fn skip_state(state: &InstallState, target_version: &str) -> SkipState {
    let target = target_version.trim();
    let used = if target.is_empty() || state.forced_skip_version != target {
        0
    } else {
        state.forced_skips_used.min(MAX_FORCED_SKIPS)
    };
    SkipState {
        used,
        remaining: MAX_FORCED_SKIPS.saturating_sub(used),
        blocked: used >= MAX_FORCED_SKIPS,
    }
}

pub fn record_skip(state: &mut InstallState, target_version: &str) -> SkipState {
    let target = target_version.trim();
    if target.is_empty() {
        return skip_state(state, target);
    }
    if state.forced_skip_version != target {
        state.forced_skip_version = target.to_string();
        state.forced_skips_used = 0;
    }
    state.forced_skips_used = (state.forced_skips_used + 1).min(MAX_FORCED_SKIPS);
    skip_state(state, target)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(id: &str, dir: &str) -> InstallState {
        InstallState {
            install_id: id.to_string(),
            exe_dir: dir.to_string(),
            ..InstallState::default()
        }
    }

    #[test]
    fn keeps_the_id_when_the_directory_is_unchanged() {
        let (out, origin) = resolve_install(
            Some(state("id-1", r"C:\Apps\Shesh")),
            r"C:\Apps\Shesh",
            || "minted".to_string(),
        );
        assert_eq!(out.install_id, "id-1");
        assert_eq!(origin, InstallOrigin::Existing);
        assert!(!origin.needs_save());
    }

    #[test]
    fn directory_comparison_ignores_case_and_trailing_separators() {
        let (_, origin) = resolve_install(
            Some(state("id-1", r"C:\Apps\Shesh\")),
            r"c:/APPS/shesh",
            || "minted".to_string(),
        );
        assert_eq!(origin, InstallOrigin::Existing);
    }

    #[test]
    fn a_copied_folder_mints_a_new_id() {
        let copied = state("id-1", r"D:\Portable\Shesh");
        let (out, origin) = resolve_install(Some(copied), r"D:\Portable\Shesh-copy", || {
            "minted".to_string()
        });
        assert_eq!(out.install_id, "minted");
        assert_eq!(out.exe_dir, r"D:\Portable\Shesh-copy");
        assert_eq!(origin, InstallOrigin::Recreated);
        assert!(origin.needs_save());
    }

    #[test]
    fn a_copied_folder_resets_the_skip_budget() {
        let mut used = state("id-1", r"D:\Shesh");
        used.forced_skip_version = "9.9.9".to_string();
        used.forced_skips_used = 3;
        let (out, _) = resolve_install(Some(used), r"E:\Elsewhere\Shesh", || "minted".to_string());
        assert_eq!(out.forced_skips_used, 0);
        assert_eq!(out.forced_skip_version, "");
    }

    #[test]
    fn a_drive_letter_change_keeps_the_id() {
        let (out, origin) = resolve_install(
            Some(state("id-usb", r"E:\Tools\Shesh")),
            r"F:\Tools\Shesh",
            || "minted".to_string(),
        );
        assert_eq!(out.install_id, "id-usb");
        assert_eq!(out.exe_dir, r"F:\Tools\Shesh");
        assert_eq!(origin, InstallOrigin::Relocated);
        assert!(origin.needs_save(), "the new path must be written back");
    }

    #[test]
    fn same_installation_rejects_different_folders() {
        assert!(same_installation(r"E:\Tools\Shesh", r"F:\Tools\Shesh"));
        assert!(same_installation(r"C:\A\B", r"C:\a\b\"));
        assert!(!same_installation(r"E:\Tools\Shesh", r"F:\Tools\Shesh2"));
        assert!(!same_installation(r"C:\Apps\Shesh", r"C:\Apps\Shesh copy"));
        assert!(!same_installation(r"E:\", r"F:\"));
        assert!(!same_installation(r"E:\x", r"F:\y"));
        assert!(!same_installation("", r"C:\Apps"));
        assert!(!same_installation(r"C:\Apps", ""));
        assert!(same_installation(
            r"\\srv\share\Shesh",
            r"\\SRV\share\shesh"
        ));
        assert!(!same_installation(
            r"\\srv\share\Shesh",
            r"\\srv\other\Shesh"
        ));
    }

    #[test]
    fn a_first_run_mints_a_fresh_id() {
        let (out, origin) = resolve_install(None, r"C:\Apps", || "minted".to_string());
        assert_eq!(out.install_id, "minted");
        assert_eq!(origin, InstallOrigin::Created);
    }

    #[test]
    fn an_empty_id_in_the_file_is_treated_as_missing() {
        let (out, origin) = resolve_install(Some(state("   ", r"C:\Apps")), r"C:\Apps", || {
            "minted".to_string()
        });
        assert_eq!(out.install_id, "minted");
        assert_eq!(origin, InstallOrigin::Created);
    }

    #[test]
    fn folder_key_is_stable_per_folder_and_differs_between_folders() {
        let a = folder_key(r"D:\Portable\Shesh");
        assert_eq!(a.len(), 8);
        assert!(a.chars().all(|c| c.is_ascii_hexdigit()));
        assert_eq!(a, folder_key(r"d:/portable/shesh\"));
        assert_ne!(a, folder_key(r"D:\Portable\Shesh-copy"));
        assert_ne!(a, folder_key(r"C:\Portable\Shesh"));
    }

    #[test]
    fn three_skips_then_blocked() {
        let mut s = state("id", r"C:\Apps");
        assert_eq!(
            skip_state(&s, "2.0.0"),
            SkipState {
                used: 0,
                remaining: 3,
                blocked: false
            }
        );
        assert_eq!(
            record_skip(&mut s, "2.0.0"),
            SkipState {
                used: 1,
                remaining: 2,
                blocked: false
            }
        );
        assert_eq!(
            record_skip(&mut s, "2.0.0"),
            SkipState {
                used: 2,
                remaining: 1,
                blocked: false
            }
        );
        assert_eq!(
            record_skip(&mut s, "2.0.0"),
            SkipState {
                used: 3,
                remaining: 0,
                blocked: true
            }
        );
        assert!(skip_state(&s, "2.0.0").blocked);
        assert_eq!(
            record_skip(&mut s, "2.0.0"),
            SkipState {
                used: 3,
                remaining: 0,
                blocked: true
            }
        );
    }

    #[test]
    fn a_new_target_version_resets_the_counter() {
        let mut s = state("id", r"C:\Apps");
        record_skip(&mut s, "2.0.0");
        record_skip(&mut s, "2.0.0");
        record_skip(&mut s, "2.0.0");
        assert!(skip_state(&s, "2.0.0").blocked);
        assert_eq!(
            skip_state(&s, "2.1.0"),
            SkipState {
                used: 0,
                remaining: 3,
                blocked: false
            }
        );
        assert_eq!(
            record_skip(&mut s, "2.1.0"),
            SkipState {
                used: 1,
                remaining: 2,
                blocked: false
            }
        );
        assert_eq!(s.forced_skip_version, "2.1.0");
        assert_eq!(skip_state(&s, "2.0.0").used, 0);
    }

    #[test]
    fn an_empty_target_version_is_inert() {
        let mut s = state("id", r"C:\Apps");
        assert_eq!(record_skip(&mut s, "  ").used, 0);
        assert_eq!(s.forced_skips_used, 0);
        assert_eq!(s.forced_skip_version, "");
    }

    #[test]
    fn an_out_of_range_stored_count_is_clamped() {
        let mut s = state("id", r"C:\Apps");
        s.forced_skip_version = "2.0.0".to_string();
        s.forced_skips_used = 99;
        assert_eq!(
            skip_state(&s, "2.0.0"),
            SkipState {
                used: 3,
                remaining: 0,
                blocked: true
            }
        );
    }
}
