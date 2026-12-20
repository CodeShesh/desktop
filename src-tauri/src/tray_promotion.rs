pub const NOTIFY_ICON_SETTINGS_KEY: &str = r"Control Panel\NotifyIconSettings";

pub const EXECUTABLE_PATH_VALUE: &str = "ExecutablePath";

pub const IS_PROMOTED_VALUE: &str = "IsPromoted";

pub const MAX_ATTEMPTS: u32 = 10;

pub const RETRY_DELAY: std::time::Duration = std::time::Duration::from_secs(1);

fn normalize(path: &str) -> String {
    path.trim()
        .trim_matches('"')
        .replace('/', "\\")
        .to_lowercase()
}

fn parse_guid(text: &str) -> Option<u128> {
    let inner = text.strip_prefix('{')?.strip_suffix('}')?;
    let groups: Vec<&str> = inner.split('-').collect();
    let lengths = [8, 4, 4, 4, 12];
    if groups.len() != lengths.len()
        || groups
            .iter()
            .zip(lengths)
            .any(|(group, len)| group.len() != len || !group.chars().all(|c| c.is_ascii_hexdigit()))
    {
        return None;
    }
    u128::from_str_radix(&groups.concat(), 16).ok()
}

pub fn split_known_folder(stored: &str) -> Option<(u128, &str)> {
    if !stored.starts_with('{') {
        return None;
    }
    let close = stored.find('}')?;
    let id = parse_guid(&stored[..=close])?;
    Some((id, stored[close + 1..].trim_start_matches('\\')))
}

pub fn matches<F>(stored: &str, process: &str, resolve_known_folder: F) -> bool
where
    F: Fn(u128) -> Option<String>,
{
    let stored = normalize(stored);
    let process = normalize(process);
    if stored.is_empty() || process.is_empty() {
        return false;
    }
    let Some((folder_id, remainder)) = split_known_folder(&stored) else {
        return stored == process;
    };
    if remainder.is_empty() {
        return false;
    }
    match resolve_known_folder(folder_id).filter(|folder| !folder.trim().is_empty()) {
        Some(folder) => {
            let resolved = format!(
                "{}\\{}",
                normalize(&folder).trim_end_matches('\\'),
                remainder
            );
            resolved == process
        }
        None => process.ends_with(&format!("\\{remainder}")),
    }
}

#[cfg(all(windows, feature = "tauri-app"))]
mod reg {
    use super::{matches, EXECUTABLE_PATH_VALUE, IS_PROMOTED_VALUE, NOTIFY_ICON_SETTINGS_KEY};
    use std::ffi::c_void;
    use windows_sys::core::GUID;
    use windows_sys::Win32::Foundation::{ERROR_NO_MORE_ITEMS, ERROR_SUCCESS};
    use windows_sys::Win32::System::Com::CoTaskMemFree;
    use windows_sys::Win32::System::Registry::{
        RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, RegSetKeyValueW, HKEY,
        HKEY_CURRENT_USER, KEY_READ, KEY_SET_VALUE, REG_DWORD, RRF_RT_ANY, RRF_RT_REG_SZ,
    };
    use windows_sys::Win32::UI::Shell::SHGetKnownFolderPath;

    const MAX_KEY_NAME_CHARS: u32 = 256;

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn from_wide(buf: &[u16]) -> String {
        let end = buf.iter().position(|c| *c == 0).unwrap_or(buf.len());
        String::from_utf16_lossy(&buf[..end])
    }

    struct Key(HKEY);

    impl Drop for Key {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { RegCloseKey(self.0) };
            }
        }
    }

    fn open_settings() -> Option<Key> {
        let subkey = wide(NOTIFY_ICON_SETTINGS_KEY);
        let mut hkey: HKEY = std::ptr::null_mut();
        let rc = unsafe {
            RegOpenKeyExW(
                HKEY_CURRENT_USER,
                subkey.as_ptr(),
                0,
                KEY_READ | KEY_SET_VALUE,
                &mut hkey as *mut HKEY,
            )
        };
        (rc == ERROR_SUCCESS).then_some(Key(hkey))
    }

    fn subkey_names(key: &Key) -> Vec<Vec<u16>> {
        let mut names = Vec::new();
        for index in 0.. {
            let mut buf = vec![0u16; MAX_KEY_NAME_CHARS as usize];
            let mut len = MAX_KEY_NAME_CHARS;
            let rc = unsafe {
                RegEnumKeyExW(
                    key.0,
                    index,
                    buf.as_mut_ptr(),
                    &mut len as *mut u32,
                    std::ptr::null(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                    std::ptr::null_mut(),
                )
            };
            if rc == ERROR_NO_MORE_ITEMS {
                break;
            }
            if rc == ERROR_SUCCESS {
                buf.truncate(len as usize);
                buf.push(0);
                names.push(buf);
            }
        }
        names
    }

    fn read_string(key: &Key, subkey: &[u16], value: &str) -> Option<String> {
        let name = wide(value);
        let mut size: u32 = 0;
        let rc = unsafe {
            RegGetValueW(
                key.0,
                subkey.as_ptr(),
                name.as_ptr(),
                RRF_RT_REG_SZ,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                &mut size as *mut u32,
            )
        };
        if rc != ERROR_SUCCESS || size == 0 {
            return None;
        }
        let mut buf = vec![0u16; (size as usize).div_ceil(2)];
        let mut size2 = (buf.len() * 2) as u32;
        let rc = unsafe {
            RegGetValueW(
                key.0,
                subkey.as_ptr(),
                name.as_ptr(),
                RRF_RT_REG_SZ,
                std::ptr::null_mut(),
                buf.as_mut_ptr() as *mut c_void,
                &mut size2 as *mut u32,
            )
        };
        (rc == ERROR_SUCCESS).then(|| from_wide(&buf))
    }

    fn has_value(key: &Key, subkey: &[u16], value: &str) -> bool {
        let name = wide(value);
        let rc = unsafe {
            RegGetValueW(
                key.0,
                subkey.as_ptr(),
                name.as_ptr(),
                RRF_RT_ANY,
                std::ptr::null_mut(),
                std::ptr::null_mut(),
                std::ptr::null_mut(),
            )
        };
        rc == ERROR_SUCCESS
    }

    fn set_dword(key: &Key, subkey: &[u16], value: &str, data: u32) {
        let name = wide(value);
        unsafe {
            RegSetKeyValueW(
                key.0,
                subkey.as_ptr(),
                name.as_ptr(),
                REG_DWORD,
                &data as *const u32 as *const c_void,
                std::mem::size_of::<u32>() as u32,
            )
        };
    }

    fn known_folder(id: u128) -> Option<String> {
        let guid = GUID::from_u128(id);
        let mut path: *mut u16 = std::ptr::null_mut();
        let hr = unsafe { SHGetKnownFolderPath(&guid, 0, std::ptr::null_mut(), &mut path) };
        if path.is_null() {
            return None;
        }
        let resolved = (hr == 0).then(|| {
            let len = (0..).take_while(|&i| unsafe { *path.add(i) } != 0).count();
            String::from_utf16_lossy(unsafe { std::slice::from_raw_parts(path, len) })
        });
        unsafe { CoTaskMemFree(path as *const c_void) };
        resolved
    }

    pub fn promote(process: &str) -> bool {
        let Some(settings) = open_settings() else {
            return false;
        };
        let mut found = false;
        for subkey in subkey_names(&settings) {
            let Some(stored) = read_string(&settings, &subkey, EXECUTABLE_PATH_VALUE) else {
                continue;
            };
            if !matches(&stored, process, known_folder) {
                continue;
            }
            found = true;
            if !has_value(&settings, &subkey, IS_PROMOTED_VALUE) {
                set_dword(&settings, &subkey, IS_PROMOTED_VALUE, 1);
            }
        }
        found
    }
}

#[cfg(all(windows, feature = "tauri-app"))]
pub fn promote_in_background() {
    let Ok(exe) = std::env::current_exe() else {
        return;
    };
    let process = exe.to_string_lossy().into_owned();
    std::thread::spawn(move || {
        for _ in 0..MAX_ATTEMPTS {
            if reg::promote(&process) {
                return;
            }
            std::thread::sleep(RETRY_DELAY);
        }
    });
}

#[cfg(not(all(windows, feature = "tauri-app")))]
pub fn promote_in_background() {}

#[cfg(test)]
mod tests {
    use super::*;

    const EXE: &str = r"C:\Users\me\AppData\Local\Code Shesh\shesh_desktop.exe";
    const LOCAL_APP_DATA: u128 = 0xF1B327856FBA4FCF9D557B8E7F157091;
    const PROGRAM_FILES: u128 = 0x6D8093776AF0444B8957A3773F02200E;

    fn resolve(id: u128) -> Option<String> {
        match id {
            LOCAL_APP_DATA => Some(r"C:\Users\me\AppData\Local".to_string()),
            PROGRAM_FILES => Some(r"C:\Program Files".to_string()),
            _ => None,
        }
    }

    fn resolve_nothing(_: u128) -> Option<String> {
        None
    }

    #[test]
    fn a_plain_path_matches_ignoring_case_slashes_and_quotes() {
        for stored in [
            EXE,
            r"c:\users\ME\appdata\local\code shesh\SHESH_DESKTOP.EXE",
            "C:/Users/me/AppData/Local/Code Shesh/shesh_desktop.exe",
            r#""C:\Users\me\AppData\Local\Code Shesh\shesh_desktop.exe""#,
        ] {
            assert!(matches(stored, EXE, resolve), "{stored}");
        }
    }

    #[test]
    fn a_known_folder_prefix_is_resolved() {
        assert!(matches(
            r"{F1B32785-6FBA-4FCF-9D55-7B8E7F157091}\Code Shesh\shesh_desktop.exe",
            EXE,
            resolve
        ));
        assert!(matches(
            r"{6d809377-6af0-444b-8957-a3773f02200e}\Code Shesh\shesh_desktop.exe",
            r"C:\Program Files\Code Shesh\shesh_desktop.exe",
            resolve
        ));
    }

    #[test]
    fn a_resolved_known_folder_must_match_the_whole_path() {
        assert!(!matches(
            r"{6D809377-6AF0-444B-8957-A3773F02200E}\Code Shesh\shesh_desktop.exe",
            EXE,
            resolve
        ));
    }

    #[test]
    fn an_unresolvable_known_folder_falls_back_to_the_path_tail() {
        assert!(matches(
            r"{F1B32785-6FBA-4FCF-9D55-7B8E7F157091}\Code Shesh\shesh_desktop.exe",
            EXE,
            resolve_nothing
        ));
    }

    #[test]
    fn the_tail_fallback_needs_a_folder_boundary() {
        assert!(!matches(
            r"{F1B32785-6FBA-4FCF-9D55-7B8E7F157091}\shesh_desktop.exe",
            r"C:\Tools\xshesh_desktop.exe",
            resolve_nothing
        ));
    }

    #[test]
    fn other_paths_do_not_match() {
        for stored in [
            r"C:\Program Files\Other\Other.exe",
            r"C:\Users\me\Desktop\Code-Shesh-Portable-0.2.0\shesh_desktop.exe",
            r"{F1B32785-6FBA-4FCF-9D55-7B8E7F157091}\Other\Other.exe",
            r"{F1B32785-6FBA-4FCF-9D55-7B8E7F157091}",
            r"{not-a-guid}\Code Shesh\shesh_desktop.exe",
            "",
            "   ",
        ] {
            assert!(!matches(stored, EXE, resolve), "{stored}");
        }
    }

    #[test]
    fn an_empty_process_path_never_matches() {
        assert!(!matches(EXE, "", resolve));
    }

    #[test]
    fn a_guid_is_read_in_its_written_order() {
        assert_eq!(
            split_known_folder(r"{F1B32785-6FBA-4FCF-9D55-7B8E7F157091}\a\b.exe"),
            Some((LOCAL_APP_DATA, r"a\b.exe"))
        );
        assert_eq!(split_known_folder(r"{F1B32785-6FBA-4FCF-9D55}\a.exe"), None);
        assert_eq!(
            split_known_folder(r"{G1B32785-6FBA-4FCF-9D55-7B8E7F157091}\a.exe"),
            None
        );
        assert_eq!(split_known_folder(r"C:\a.exe"), None);
    }

    #[test]
    fn the_settings_key_is_the_one_explorer_writes() {
        assert_eq!(
            NOTIFY_ICON_SETTINGS_KEY,
            r"Control Panel\NotifyIconSettings"
        );
        assert_eq!(EXECUTABLE_PATH_VALUE, "ExecutablePath");
        assert_eq!(IS_PROMOTED_VALUE, "IsPromoted");
    }
}
