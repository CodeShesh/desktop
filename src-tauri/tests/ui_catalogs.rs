use serde_json::Value;
use std::collections::{BTreeMap, BTreeSet};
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

fn catalog(lang: &str) -> Value {
    let path = desktop_dir()
        .join("ui")
        .join("i18n")
        .join(format!("{lang}.json"));
    serde_json::from_str(&read(&path)).unwrap_or_else(|e| panic!("{}: {e}", path.display()))
}

fn flatten(value: &Value, prefix: &str, out: &mut BTreeMap<String, Value>) {
    match value {
        Value::Object(map) => {
            for (key, child) in map {
                let path = if prefix.is_empty() {
                    key.clone()
                } else {
                    format!("{prefix}.{key}")
                };
                flatten(child, &path, out);
            }
        }
        leaf => {
            out.insert(prefix.to_string(), leaf.clone());
        }
    }
}

fn leaves(lang: &str) -> BTreeMap<String, Value> {
    let mut out = BTreeMap::new();
    flatten(&catalog(lang), "", &mut out);
    out
}

fn short(items: &[String]) -> String {
    if items.len() <= 20 {
        return items.join(", ");
    }
    format!("{} (+{} more)", items[..20].join(", "), items.len() - 20)
}

#[test]
fn the_two_catalogs_have_identical_key_sets() {
    let he: BTreeSet<String> = leaves("he").into_keys().collect();
    let en: BTreeSet<String> = leaves("en").into_keys().collect();

    let only_he: Vec<String> = he.difference(&en).cloned().collect();
    let only_en: Vec<String> = en.difference(&he).cloned().collect();
    assert!(
        only_he.is_empty(),
        "keys in he.json with no en.json counterpart: {}",
        short(&only_he)
    );
    assert!(
        only_en.is_empty(),
        "keys in en.json with no he.json counterpart: {}",
        short(&only_en)
    );
}

#[test]
fn every_leaf_is_a_string() {
    for lang in ["he", "en"] {
        let offenders: Vec<String> = leaves(lang)
            .iter()
            .filter(|(_, v)| !v.is_string())
            .map(|(k, _)| k.clone())
            .collect();
        assert!(
            offenders.is_empty(),
            "non-string leaves in {lang}.json: {}",
            short(&offenders)
        );
    }
}

fn is_dash_like(ch: char) -> bool {
    matches!(
        ch as u32,
        0x2010..=0x2015 | 0x2043 | 0x2212 | 0xFE58 | 0xFE63 | 0xFF0D
    )
}

#[test]
fn no_dash_like_character_anywhere_in_the_catalogs() {
    for lang in ["he", "en"] {
        let mut offenders = Vec::new();
        for (key, value) in leaves(lang) {
            let Some(text) = value.as_str() else { continue };
            let found: BTreeSet<String> = text
                .chars()
                .filter(|c| is_dash_like(*c))
                .map(|c| format!("U+{:04X}", c as u32))
                .collect();
            if !found.is_empty() {
                offenders.push(format!(
                    "{key} [{}]",
                    found.into_iter().collect::<Vec<_>>().join(", ")
                ));
            }
        }
        assert!(
            offenders.is_empty(),
            "dash-like characters in {lang}.json (a user must never see one): {}",
            short(&offenders)
        );
    }
}

fn uses_a_retired_name(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("secret")
        || text.contains("סודי")
        || lower
            .split(|c: char| !c.is_alphanumeric())
            .any(|word| word == "pin")
}

#[test]
fn no_text_calls_the_setup_key_a_secret_or_the_personal_code_a_pin() {
    for lang in ["he", "en"] {
        let offenders: Vec<String> = leaves(lang)
            .iter()
            .filter(|(_, v)| v.as_str().is_some_and(uses_a_retired_name))
            .map(|(k, _)| k.clone())
            .collect();
        assert!(
            offenders.is_empty(),
            "{lang}.json names the setup key or the personal code by a retired word: {}",
            short(&offenders)
        );
    }
}

fn dash_like_lines(name: &str, text: &str, first_line: usize) -> Vec<String> {
    text.lines()
        .enumerate()
        .filter(|(_, line)| line.chars().any(is_dash_like))
        .map(|(index, _)| format!("{name}:{}", first_line + index))
        .collect()
}

#[test]
fn no_dash_like_character_in_the_installer_text() {
    let installer = desktop_dir().join("src-tauri").join("installer");
    let mut offenders = Vec::new();
    for name in ["installer.nsi", "hebrew.nsh"] {
        let script = read(&installer.join(name));
        let without_comments: String = script
            .lines()
            .map(|line| {
                if line.trim_start().starts_with([';', '#']) {
                    ""
                } else {
                    line
                }
            })
            .collect::<Vec<_>>()
            .join("\n");
        offenders.extend(dash_like_lines(name, &without_comments, 1));
    }
    assert!(
        offenders.is_empty(),
        "dash-like characters in installer text (a user must never see one): {}",
        short(&offenders)
    );
}

#[test]
fn no_dash_like_character_in_the_portable_readme() {
    let script = read(&desktop_dir().join("scripts").join("package-portable.ps1"));
    let start = script
        .find("$readme = @\"")
        .expect("package-portable.ps1 must build the README from a here-string");
    let readme = &script[start..];
    let end = readme
        .find("\n\"@")
        .expect("the README here-string must be closed");
    let first_line = script[..start].matches('\n').count() + 1;
    let offenders = dash_like_lines("package-portable.ps1", &readme[..end], first_line);
    assert!(
        offenders.is_empty(),
        "dash-like characters in the portable README (a user must never see one): {}",
        short(&offenders)
    );
}

#[test]
fn placeholders_agree_between_the_two_languages() {
    fn placeholders(text: &str) -> BTreeSet<String> {
        let mut out = BTreeSet::new();
        let mut rest = text;
        while let Some(open) = rest.find('{') {
            let after = &rest[open + 1..];
            match after.find('}') {
                Some(close) => {
                    out.insert(after[..close].to_string());
                    rest = &after[close + 1..];
                }
                None => break,
            }
        }
        out
    }

    let he = leaves("he");
    let en = leaves("en");
    let mut offenders = Vec::new();
    for (key, value) in &he {
        let (Some(hebrew), Some(english)) = (value.as_str(), en.get(key).and_then(|v| v.as_str()))
        else {
            continue;
        };
        if placeholders(hebrew) != placeholders(english) {
            offenders.push(key.clone());
        }
    }
    assert!(
        offenders.is_empty(),
        "keys whose two languages use different placeholders: {}",
        short(&offenders)
    );
}

fn i18n_attribute_keys(html: &str) -> Vec<String> {
    let bytes = html.as_bytes();
    let mut keys = Vec::new();
    let mut from = 0;
    while let Some(hit) = html[from..].find("data-i18n") {
        let mut cursor = from + hit + "data-i18n".len();
        while cursor < bytes.len() && (bytes[cursor].is_ascii_lowercase() || bytes[cursor] == b'-')
        {
            cursor += 1;
        }
        from = cursor;
        if cursor >= bytes.len() || bytes[cursor] != b'=' {
            continue;
        }
        let rest = &html[cursor + 1..];
        if !rest.starts_with('"') {
            continue;
        }
        if let Some(end) = rest[1..].find('"') {
            keys.push(rest[1..=end].to_string());
            from = cursor + end + 3;
        }
    }
    keys
}

#[test]
fn every_key_the_markup_asks_for_exists_in_both_catalogs() {
    let he = leaves("he");
    let en = leaves("en");
    let mut checked = 0;
    for file in ["index.html", "palette.html"] {
        let path = desktop_dir().join("ui").join(file);
        let keys: BTreeSet<String> = i18n_attribute_keys(&read(&path)).into_iter().collect();
        let missing: Vec<String> = keys
            .iter()
            .filter(|k| !he.contains_key(*k) || !en.contains_key(*k))
            .cloned()
            .collect();
        assert!(
            missing.is_empty(),
            "{file} asks for keys that are not in both catalogs: {}",
            short(&missing)
        );
        checked += keys.len();
    }
    assert!(checked > 100, "only {checked} i18n attributes were found");
}

fn literal_after(haystack: &str, needle: &str) -> String {
    let tail = haystack
        .split_once(needle)
        .unwrap_or_else(|| panic!("`{needle}` is gone; this check needs updating"))
        .1;
    let open = tail.find('"').expect("a quoted value must follow");
    let rest = &tail[open + 1..];
    let close = rest.find('"').expect("the value must be closed");
    rest[..close].to_string()
}

fn element_with_id<'a>(html: &'a str, id: &str) -> &'a str {
    let at = html
        .find(&format!("id=\"{id}\""))
        .unwrap_or_else(|| panic!("#{id} is gone from index.html"));
    let open = html[..at].rfind('<').expect("the id sits inside a tag");
    let close = at + html[at..].find('>').expect("the tag is closed");
    &html[open..=close]
}

#[test]
fn the_period_field_accepts_every_period_a_stored_code_can_have() {
    let html = read(&desktop_dir().join("ui").join("index.html"));
    let field = element_with_id(&html, "f-period");
    assert_eq!(
        literal_after(field, "min="),
        "1",
        "the lowest period every path accepts is 1 second: {field}"
    );
    assert!(
        !field.contains("max="),
        "a stored period above the ceiling must still allow a rename: {field}"
    );
}

#[test]
fn the_digits_field_offers_every_length_the_app_accepts() {
    let html = read(&desktop_dir().join("ui").join("index.html"));
    let open = element_with_id(&html, "f-digits");
    let start = html.find(open).expect("the field is in the page");
    let end = start
        + html[start..]
            .find("</select>")
            .expect("the field is closed");
    let values: Vec<&str> = html[start..end]
        .split("<option value=\"")
        .skip(1)
        .map(|rest| &rest[..rest.find('"').expect("the value is quoted")])
        .collect();
    assert_eq!(
        values,
        ["6", "7", "8"],
        "validate_secret accepts 6 to 8 digits"
    );
}
