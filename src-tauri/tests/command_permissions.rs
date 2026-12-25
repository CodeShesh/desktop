use std::collections::BTreeSet;
use std::path::{Path, PathBuf};

fn desktop_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .canonicalize()
        .expect("desktop/ must be reachable from the crate root")
}

fn read(path: &Path) -> String {
    std::fs::read_to_string(path).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn between<'a>(text: &'a str, start: &str, end: &str) -> &'a str {
    let from = text
        .find(start)
        .unwrap_or_else(|| panic!("`{start}` not found"))
        + start.len();
    let to = text[from..]
        .find(end)
        .unwrap_or_else(|| panic!("`{end}` not found after `{start}`"));
    &text[from..from + to]
}

fn identifier_at(text: &str) -> String {
    text.chars()
        .take_while(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || *c == '_')
        .collect()
}

fn scripts_of(page: &str) -> Vec<String> {
    let html = read(&desktop_dir().join("ui").join(page));
    html.split("<script src=\"")
        .skip(1)
        .map(|rest| rest[..rest.find('"').unwrap()].to_string())
        .collect()
}

fn invoked_by(page: &str) -> BTreeSet<String> {
    let mut names = BTreeSet::new();
    for script in scripts_of(page) {
        let source = read(&desktop_dir().join("ui").join(&script));
        for quote in ["invoke(\"", "invoke('"] {
            for rest in source.split(quote).skip(1) {
                let name = identifier_at(rest);
                if !name.is_empty() {
                    names.insert(name);
                }
            }
        }
    }
    names
}

fn allowed_for(permission_file: &str) -> BTreeSet<String> {
    let toml = read(
        &desktop_dir()
            .join("src-tauri")
            .join("permissions")
            .join(permission_file),
    );
    between(&toml, "commands.allow = [", "]")
        .lines()
        .map(str::trim)
        .filter(|line| line.starts_with('"'))
        .map(|line| identifier_at(&line[1..]))
        .collect()
}

fn registered() -> BTreeSet<String> {
    let lib = read(&desktop_dir().join("src-tauri").join("src").join("lib.rs"));
    between(&lib, "generate_handler![", "]")
        .split("commands::")
        .skip(1)
        .map(identifier_at)
        .collect()
}

fn missing(wanted: &BTreeSet<String>, granted: &BTreeSet<String>) -> Vec<String> {
    wanted.difference(granted).cloned().collect()
}

#[test]
fn every_command_the_main_window_invokes_is_granted_to_it() {
    let gaps = missing(&invoked_by("index.html"), &allowed_for("main-window.toml"));
    assert!(
        gaps.is_empty(),
        "denied at runtime in the main window: {gaps:?}"
    );
}

#[test]
fn every_command_the_palette_invokes_is_granted_to_it() {
    let gaps = missing(
        &invoked_by("palette.html"),
        &allowed_for("palette-window.toml"),
    );
    assert!(
        gaps.is_empty(),
        "denied at runtime in the palette: {gaps:?}"
    );
}

#[test]
fn the_palette_cannot_report_the_main_window_ready() {
    assert!(
        !allowed_for("palette-window.toml").contains("main_window_ready"),
        "the palette could show the main window before its page is ready"
    );
}

#[test]
fn every_granted_command_is_registered() {
    let registered = registered();
    for file in ["main-window.toml", "palette-window.toml"] {
        let stale = missing(&allowed_for(file), &registered);
        assert!(
            stale.is_empty(),
            "{file} grants commands lib.rs does not register: {stale:?}"
        );
    }
}

#[test]
fn every_registered_command_is_granted_to_a_window() {
    let mut granted = allowed_for("main-window.toml");
    granted.extend(allowed_for("palette-window.toml"));
    let unreachable = missing(&registered(), &granted);
    assert!(
        unreachable.is_empty(),
        "registered but no window may call: {unreachable:?}"
    );
}
