use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DataDirMode {
    Portable(PathBuf),
    Installed(PathBuf),
}

impl DataDirMode {
    pub fn path(&self) -> &Path {
        match self {
            DataDirMode::Portable(p) => p.as_path(),
            DataDirMode::Installed(p) => p.as_path(),
        }
    }
}

const PORTABLE_MARKERS: [&str; 2] = ["portable", "portable.txt"];

const APP_DIR_NAME: &str = "CodeShesh";

pub fn resolve_data_dir(exe_path: &Path) -> DataDirMode {
    let exe_dir = exe_path.parent().unwrap_or_else(|| Path::new("."));

    for marker in PORTABLE_MARKERS {
        if exe_dir.join(marker).exists() {
            return DataDirMode::Portable(exe_dir.to_path_buf());
        }
    }

    let base = dirs::config_dir().unwrap_or_else(|| exe_dir.to_path_buf());
    DataDirMode::Installed(base.join(APP_DIR_NAME))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn portable_marker_present_selects_portable() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("CodeShesh.exe");
        fs::write(&exe, b"fake").unwrap();
        fs::write(tmp.path().join("portable"), b"").unwrap();

        let mode = resolve_data_dir(&exe);
        assert_eq!(mode, DataDirMode::Portable(tmp.path().to_path_buf()));
        assert_eq!(mode.path(), tmp.path());
    }

    #[test]
    fn portable_txt_marker_present_selects_portable() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("CodeShesh.exe");
        fs::write(&exe, b"fake").unwrap();
        fs::write(tmp.path().join("portable.txt"), b"").unwrap();

        let mode = resolve_data_dir(&exe);
        assert_eq!(mode, DataDirMode::Portable(tmp.path().to_path_buf()));
    }

    #[test]
    fn no_marker_selects_installed() {
        let tmp = tempfile::tempdir().unwrap();
        let exe = tmp.path().join("CodeShesh.exe");
        fs::write(&exe, b"fake").unwrap();

        let mode = resolve_data_dir(&exe);
        match mode {
            DataDirMode::Installed(p) => {
                assert!(p.ends_with(APP_DIR_NAME));
                assert_ne!(p, tmp.path());
            }
            DataDirMode::Portable(_) => panic!("expected Installed mode"),
        }
    }
}
