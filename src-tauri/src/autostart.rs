use std::path::{Path, PathBuf};

pub const RUN_KEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";

pub const RUN_VALUE_NAME: &str = "Code Shesh";

pub const BACKGROUND_FLAG: &str = "--background";

pub fn run_command(exe: &Path) -> String {
    format!("\"{}\" {}", exe.display(), BACKGROUND_FLAG)
}

pub fn wants_background<I, S>(args: I) -> bool
where
    I: IntoIterator<Item = S>,
    S: AsRef<str>,
{
    args.into_iter().any(|a| {
        let a = a.as_ref().trim().to_ascii_lowercase();
        a == BACKGROUND_FLAG
    })
}

pub fn parse_exe(command: &str) -> Option<PathBuf> {
    let raw = command.trim();
    if raw.is_empty() {
        return None;
    }
    if let Some(rest) = raw.strip_prefix('"') {
        let end = rest.find('"')?;
        let path = rest[..end].trim();
        return (!path.is_empty()).then(|| PathBuf::from(path));
    }
    let lower = raw.to_ascii_lowercase();
    match lower.find(".exe") {
        Some(i) => Some(PathBuf::from(raw[..i + 4].trim())),
        None => Some(PathBuf::from(raw)),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum EntryState {
    Absent,
    Ours,
    Stale,
    Foreign,
}

impl EntryState {
    pub fn is_enabled(self) -> bool {
        matches!(self, EntryState::Ours | EntryState::Stale)
    }
}

fn normalize(path: &Path) -> String {
    path.to_string_lossy()
        .trim()
        .replace('/', "\\")
        .trim_end_matches('\\')
        .to_lowercase()
}

pub fn classify(stored: Option<&str>, current_exe: &Path, stored_exe_exists: bool) -> EntryState {
    let Some(raw) = stored.map(str::trim).filter(|s| !s.is_empty()) else {
        return EntryState::Absent;
    };
    if raw == run_command(current_exe) {
        return EntryState::Ours;
    }
    let Some(stored_exe) = parse_exe(raw) else {
        return EntryState::Stale;
    };
    if normalize(&stored_exe) == normalize(current_exe) {
        return EntryState::Stale;
    }
    if !stored_exe_exists {
        return EntryState::Stale;
    }
    let stored_dir = stored_exe.parent().unwrap_or(Path::new(""));
    let current_dir = current_exe.parent().unwrap_or(Path::new(""));
    if crate::install::same_installation(
        &stored_dir.to_string_lossy(),
        &current_dir.to_string_lossy(),
    ) {
        return EntryState::Stale;
    }
    EntryState::Foreign
}

#[cfg(all(windows, feature = "tauri-app"))]
pub mod reg {
    use super::{RUN_KEY, RUN_VALUE_NAME};
    use windows_sys::Win32::Foundation::ERROR_SUCCESS;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegCreateKeyExW, RegDeleteValueW, RegOpenKeyExW, RegQueryValueExW,
        RegSetValueExW, HKEY, HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE, REG_OPTION_NON_VOLATILE,
        REG_SZ,
    };

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    struct Key(HKEY);

    impl Drop for Key {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { RegCloseKey(self.0) };
            }
        }
    }

    pub fn read() -> Option<String> {
        let subkey = wide(RUN_KEY);
        let name = wide(RUN_VALUE_NAME);
        let mut hkey: HKEY = std::ptr::null_mut();
        let rc = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                0,
                KEY_READ,
                &mut hkey as *mut HKEY,
            )
        };
        if rc != ERROR_SUCCESS {
            return None;
        }
        let key = Key(hkey);

        let mut size: u32 = 0;
        let rc = unsafe {
            RegQueryValueExW(
                key.0,
                name.as_ptr(),
                std::ptr::null(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                &mut size as *mut u32,
            )
        };
        if rc != ERROR_SUCCESS || size == 0 {
            return None;
        }
        let mut buf = vec![0u16; (size as usize).div_ceil(2) + 1];
        let mut size2 = (buf.len() * 2) as u32;
        let rc = unsafe {
            RegQueryValueExW(
                key.0,
                name.as_ptr(),
                std::ptr::null(),
                std::ptr::null_mut(),
                buf.as_mut_ptr() as *mut u8,
                &mut size2 as *mut u32,
            )
        };
        if rc != ERROR_SUCCESS {
            return None;
        }
        let chars = (size2 as usize) / 2;
        let slice = &buf[..chars.min(buf.len())];
        let end = slice.iter().position(|c| *c == 0).unwrap_or(slice.len());
        let out = String::from_utf16_lossy(&slice[..end]).trim().to_string();
        (!out.is_empty()).then_some(out)
    }

    pub fn write(command: &str) -> Result<(), String> {
        let subkey = wide(RUN_KEY);
        let name = wide(RUN_VALUE_NAME);
        let mut hkey: HKEY = std::ptr::null_mut();
        let rc = unsafe {
            RegCreateKeyExW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                0,
                std::ptr::null(),
                REG_OPTION_NON_VOLATILE,
                KEY_SET_VALUE,
                std::ptr::null(),
                &mut hkey as *mut HKEY,
                std::ptr::null_mut(),
            )
        };
        if rc != ERROR_SUCCESS {
            return Err("autostart_write_failed".to_string());
        }
        let key = Key(hkey);
        let data = wide(command);
        let rc = unsafe {
            RegSetValueExW(
                key.0,
                name.as_ptr(),
                0,
                REG_SZ,
                data.as_ptr() as *const u8,
                (data.len() * 2) as u32,
            )
        };
        if rc != ERROR_SUCCESS {
            return Err("autostart_write_failed".to_string());
        }
        Ok(())
    }

    pub fn delete() -> Result<(), String> {
        let subkey = wide(RUN_KEY);
        let name = wide(RUN_VALUE_NAME);
        let mut hkey: HKEY = std::ptr::null_mut();
        let rc = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                0,
                KEY_SET_VALUE,
                &mut hkey as *mut HKEY,
            )
        };
        if rc != ERROR_SUCCESS {
            return Ok(());
        }
        let key = Key(hkey);
        let rc = unsafe { RegDeleteValueW(key.0, name.as_ptr()) };
        if rc != ERROR_SUCCESS && rc != 2 {
            return Err("autostart_write_failed".to_string());
        }
        Ok(())
    }
}

#[cfg(all(windows, feature = "tauri-app"))]
pub fn is_enabled(current_exe: &Path) -> bool {
    let stored = reg::read();
    let exists = stored
        .as_deref()
        .and_then(parse_exe)
        .map(|p| p.exists())
        .unwrap_or(false);
    classify(stored.as_deref(), current_exe, exists).is_enabled()
}

#[cfg(all(windows, feature = "tauri-app"))]
pub fn set_enabled(current_exe: &Path, enabled: bool) -> Result<(), String> {
    if enabled {
        reg::write(&run_command(current_exe))
    } else {
        reg::delete()
    }
}

#[cfg(all(windows, feature = "tauri-app"))]
pub fn self_heal(current_exe: &Path) -> Option<String> {
    let stored = reg::read();
    let exists = stored
        .as_deref()
        .and_then(parse_exe)
        .map(|p| p.exists())
        .unwrap_or(false);
    if classify(stored.as_deref(), current_exe, exists) != EntryState::Stale {
        return None;
    }
    let cmd = run_command(current_exe);
    reg::write(&cmd).ok().map(|_| cmd)
}

#[cfg(not(all(windows, feature = "tauri-app")))]
pub fn is_enabled(_current_exe: &Path) -> bool {
    false
}

#[cfg(not(all(windows, feature = "tauri-app")))]
pub fn set_enabled(_current_exe: &Path, _enabled: bool) -> Result<(), String> {
    Err("autostart_unsupported".to_string())
}

#[cfg(not(all(windows, feature = "tauri-app")))]
pub fn self_heal(_current_exe: &Path) -> Option<String> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    const EXE: &str = r"C:\Users\me\AppData\Local\Code Shesh\Code Shesh.exe";

    #[test]
    fn the_command_quotes_the_path_and_carries_the_flag() {
        let cmd = run_command(Path::new(EXE));
        assert_eq!(cmd, format!("\"{EXE}\" --background"));
        assert!(cmd.starts_with('"'));
        assert!(cmd.ends_with("--background"));
    }

    #[test]
    fn the_background_flag_is_recognised() {
        assert!(wants_background(["--background"]));
        assert!(wants_background(["--BACKGROUND"]));
        assert!(wants_background([" --background "]));
        assert!(wants_background(["--some-flag", "--background"]));
        assert!(!wants_background(Vec::<String>::new()));
        assert!(!wants_background(["--backgrounds"]));
        assert!(!wants_background(["background"]));
    }

    #[test]
    fn the_exe_path_is_read_back_out_of_the_command() {
        assert_eq!(
            parse_exe(&run_command(Path::new(EXE))),
            Some(PathBuf::from(EXE))
        );
        assert_eq!(
            parse_exe(r"C:\Apps\Shesh\Code Shesh.exe --background"),
            Some(PathBuf::from(r"C:\Apps\Shesh\Code Shesh.exe"))
        );
        assert_eq!(
            parse_exe(r"C:\Apps\Shesh\Code Shesh.exe"),
            Some(PathBuf::from(r"C:\Apps\Shesh\Code Shesh.exe"))
        );
        assert_eq!(parse_exe(""), None);
        assert_eq!(parse_exe("   "), None);
        assert_eq!(parse_exe("\"C:\\Apps\\Shesh.exe --background"), None);
    }

    #[test]
    fn a_missing_entry_is_off() {
        assert_eq!(classify(None, Path::new(EXE), false), EntryState::Absent);
        assert_eq!(
            classify(Some("   "), Path::new(EXE), false),
            EntryState::Absent
        );
        assert!(!EntryState::Absent.is_enabled());
    }

    #[test]
    fn our_own_entry_is_on_and_needs_no_repair() {
        let cmd = run_command(Path::new(EXE));
        assert_eq!(classify(Some(&cmd), Path::new(EXE), true), EntryState::Ours);
        assert!(EntryState::Ours.is_enabled());
    }

    #[test]
    fn a_moved_portable_folder_is_stale_and_still_on() {
        let old = run_command(Path::new(r"D:\Portable\Shesh\Code Shesh.exe"));
        let now = Path::new(r"D:\Tools\Shesh\Code Shesh.exe");
        assert_eq!(classify(Some(&old), now, false), EntryState::Stale);
        assert!(EntryState::Stale.is_enabled());
    }

    #[cfg(windows)]
    #[test]
    fn a_drive_letter_change_is_stale_not_foreign() {
        let old = run_command(Path::new(r"E:\Tools\Shesh\Code Shesh.exe"));
        let now = Path::new(r"F:\Tools\Shesh\Code Shesh.exe");
        assert_eq!(classify(Some(&old), now, true), EntryState::Stale);
    }

    #[test]
    fn the_same_exe_without_the_flag_is_stale() {
        assert_eq!(
            classify(Some(&format!("\"{EXE}\"")), Path::new(EXE), true),
            EntryState::Stale
        );
        let odd = format!("\"{}\" --background", EXE.to_uppercase().replace('\\', "/"));
        assert_eq!(
            classify(Some(&odd), Path::new(EXE), true),
            EntryState::Stale
        );
    }

    #[test]
    fn another_live_installation_is_foreign() {
        let other = run_command(Path::new(r"D:\Other\Shesh\Code Shesh.exe"));
        let now = Path::new(r"C:\Apps\Shesh\Code Shesh.exe");
        assert_eq!(classify(Some(&other), now, true), EntryState::Foreign);
        assert!(!EntryState::Foreign.is_enabled());
    }

    #[test]
    fn an_unparsable_entry_is_stale() {
        assert_eq!(
            classify(Some("\"unterminated --background"), Path::new(EXE), false),
            EntryState::Stale
        );
    }

    #[test]
    fn the_value_name_matches_the_installer_and_the_key_is_per_user() {
        assert_eq!(RUN_VALUE_NAME, "Code Shesh");
        assert_eq!(RUN_KEY, r"Software\Microsoft\Windows\CurrentVersion\Run");
    }
}
