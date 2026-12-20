#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpdateChannel {
    Stable,
    Beta,
}

impl UpdateChannel {
    pub fn as_str(self) -> &'static str {
        match self {
            UpdateChannel::Stable => "stable",
            UpdateChannel::Beta => "beta",
        }
    }

    pub fn parse(s: &str) -> UpdateChannel {
        if s.trim().eq_ignore_ascii_case("beta") {
            UpdateChannel::Beta
        } else {
            UpdateChannel::Stable
        }
    }
}

pub fn normalize_lang(lang: &str) -> &'static str {
    if lang.trim().eq_ignore_ascii_case("en") {
        "en"
    } else {
        "he"
    }
}

pub fn encode_param(value: &str) -> String {
    let mut out = String::with_capacity(value.len());
    for byte in value.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

#[allow(clippy::too_many_arguments)]
pub fn build_update_url(
    base: &str,
    version: &str,
    portable: bool,
    channel: UpdateChannel,
    arch: &str,
    lang: &str,
    install_id: &str,
    os: &str,
) -> String {
    let base = base.trim_end_matches('/');
    let mut url = format!(
        "{base}/api/v1/desktop/update?version={version}&portable={portable}&channel={channel}&arch={arch}&lang={lang}",
        base = base,
        version = version,
        portable = portable,
        channel = channel.as_str(),
        arch = arch,
        lang = normalize_lang(lang),
    );
    let install_id = install_id.trim();
    if !install_id.is_empty() {
        url.push_str(&format!("&install_id={}", encode_param(install_id)));
    }
    let os = os.trim();
    if !os.is_empty() {
        url.push_str(&format!("&os={}", encode_param(os)));
    }
    url
}

pub fn build_config_url(base: &str) -> String {
    format!("{}/api/v1/desktop/config", base.trim_end_matches('/'))
}

pub fn offers_portable_artifact(download_url: &str) -> bool {
    download_url
        .split_once('?')
        .is_some_and(|(_, query)| query.split('&').any(|pair| pair == "kind=portable"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_portable_download_counts_as_a_portable_artifact() {
        assert!(offers_portable_artifact(
            "https://shesh.net/api/v1/desktop/download/7?kind=portable&source=updater"
        ));
        assert!(!offers_portable_artifact(
            "https://shesh.net/api/v1/desktop/download/7?kind=setup&source=updater"
        ));
        assert!(!offers_portable_artifact(
            "https://shesh.net/api/v1/desktop/download/7"
        ));
    }

    #[test]
    fn builds_the_config_url_from_the_update_origin() {
        assert_eq!(
            build_config_url("https://shesh.net"),
            "https://shesh.net/api/v1/desktop/config"
        );
        assert_eq!(
            build_config_url("https://dev.example.com/"),
            "https://dev.example.com/api/v1/desktop/config"
        );
        assert_eq!(
            build_config_url("http://localhost:8091"),
            "http://localhost:8091/api/v1/desktop/config"
        );
    }

    #[test]
    fn channel_parse_and_str() {
        assert_eq!(UpdateChannel::parse("beta"), UpdateChannel::Beta);
        assert_eq!(UpdateChannel::parse("BETA"), UpdateChannel::Beta);
        assert_eq!(UpdateChannel::parse("stable"), UpdateChannel::Stable);
        assert_eq!(UpdateChannel::parse(""), UpdateChannel::Stable);
        assert_eq!(UpdateChannel::parse("nonsense"), UpdateChannel::Stable);
        assert_eq!(UpdateChannel::Stable.as_str(), "stable");
        assert_eq!(UpdateChannel::Beta.as_str(), "beta");
    }

    #[test]
    fn normalizes_language_tokens() {
        assert_eq!(normalize_lang("en"), "en");
        assert_eq!(normalize_lang("EN"), "en");
        assert_eq!(normalize_lang(" en "), "en");
        assert_eq!(normalize_lang("he"), "he");
        assert_eq!(normalize_lang(""), "he");
        assert_eq!(normalize_lang("he&admin=1"), "he");
    }

    #[test]
    fn builds_stable_installed_url() {
        let url = build_update_url(
            "https://shesh.net",
            "0.1.0",
            false,
            UpdateChannel::Stable,
            "x64",
            "he",
            "",
            "",
        );
        assert_eq!(
            url,
            "https://shesh.net/api/v1/desktop/update?version=0.1.0&portable=false&channel=stable&arch=x64&lang=he"
        );
    }

    #[test]
    fn builds_url_for_a_dev_build() {
        let url = build_update_url(
            "https://shesh.net",
            "0.3.1-dev.47",
            false,
            UpdateChannel::Stable,
            "x64",
            "en",
            "",
            "",
        );
        assert_eq!(
            url,
            "https://shesh.net/api/v1/desktop/update?version=0.3.1-dev.47&portable=false&channel=stable&arch=x64&lang=en"
        );
    }

    fn is_offered(current: &str, release: &str) -> bool {
        semver::Version::parse(release).unwrap() > semver::Version::parse(current).unwrap()
    }

    #[test]
    fn a_dev_build_is_offered_the_release_and_newer_dev_builds() {
        assert!(is_offered("0.3.1-dev.47", "0.3.1"));
        assert!(is_offered("0.3.1-dev.47", "0.3.2"));
        assert!(is_offered("0.3.1-dev.47", "0.3.1-dev.48"));
        assert!(is_offered("0.3.1-dev.99", "0.3.1-dev.100"));
        assert!(is_offered("0.3.0", "0.3.1-dev.47"));
    }

    #[test]
    fn a_dev_build_is_not_offered_itself_or_anything_older() {
        assert!(!is_offered("0.3.1-dev.47", "0.3.1-dev.47"));
        assert!(!is_offered("0.3.1-dev.47", "0.3.1-dev.46"));
        assert!(!is_offered("0.3.1-dev.47", "0.3.0"));
        assert!(!is_offered("0.3.1", "0.3.1-dev.48"));
    }

    #[test]
    fn builds_beta_portable_url_for_linked_dev_server() {
        let url = build_update_url(
            "https://dev.example.com",
            "1.2.3",
            true,
            UpdateChannel::Beta,
            "x64",
            "en",
            "",
            "",
        );
        assert_eq!(
            url,
            "https://dev.example.com/api/v1/desktop/update?version=1.2.3&portable=true&channel=beta&arch=x64&lang=en"
        );
    }

    #[test]
    fn language_selects_the_changelog_language() {
        let he = build_update_url(
            "https://shesh.net",
            "0.1.2",
            true,
            UpdateChannel::Stable,
            "x64",
            "he",
            "",
            "",
        );
        let en = build_update_url(
            "https://shesh.net",
            "0.1.2",
            true,
            UpdateChannel::Stable,
            "x64",
            "en",
            "",
            "",
        );
        assert!(he.ends_with("&lang=he"));
        assert!(en.ends_with("&lang=en"));
        let junk = build_update_url(
            "https://shesh.net",
            "0.1.2",
            true,
            UpdateChannel::Stable,
            "x64",
            "fr",
            "",
            "",
        );
        assert!(junk.ends_with("&lang=he"));
    }

    #[test]
    fn trailing_slash_on_base_is_trimmed() {
        let url = build_update_url(
            "https://shesh.net/",
            "0.1.0",
            false,
            UpdateChannel::Stable,
            "x64",
            "he",
            "",
            "",
        );
        assert_eq!(
            url,
            "https://shesh.net/api/v1/desktop/update?version=0.1.0&portable=false&channel=stable&arch=x64&lang=he"
        );
    }

    #[test]
    fn appends_install_id_and_os_when_known() {
        let url = build_update_url(
            "https://shesh.net",
            "0.1.5",
            true,
            UpdateChannel::Stable,
            "x64",
            "he",
            "3f2a9c10-6b1e-4a77-9d2f-0e5c8b1a4d33",
            "Windows 10 (19045) (x86_64)",
        );
        assert_eq!(
            url,
            "https://shesh.net/api/v1/desktop/update?version=0.1.5&portable=true&channel=stable&arch=x64&lang=he\
             &install_id=3f2a9c10-6b1e-4a77-9d2f-0e5c8b1a4d33\
             &os=Windows%2010%20%2819045%29%20%28x86_64%29"
        );
    }

    #[test]
    fn omits_empty_telemetry_params() {
        let only_id = build_update_url(
            "https://shesh.net",
            "0.1.5",
            false,
            UpdateChannel::Stable,
            "x64",
            "en",
            "abc123",
            "   ",
        );
        assert!(only_id.ends_with("&install_id=abc123"), "got {only_id}");
        let only_os = build_update_url(
            "https://shesh.net",
            "0.1.5",
            false,
            UpdateChannel::Stable,
            "x64",
            "en",
            "  ",
            "macOS 15",
        );
        assert!(only_os.ends_with("&os=macOS%2015"), "got {only_os}");
        assert!(!only_os.contains("install_id"));
    }

    #[test]
    fn encodes_query_unsafe_characters() {
        assert_eq!(encode_param("a b"), "a%20b");
        assert_eq!(encode_param("x&admin=1"), "x%26admin%3D1");
        assert_eq!(encode_param("ok-id_1.0~"), "ok-id_1.0~");
        assert_eq!(encode_param("חלון"), "%D7%97%D7%9C%D7%95%D7%9F");
        let url = build_update_url(
            "https://shesh.net",
            "0.1.5",
            false,
            UpdateChannel::Stable,
            "x64",
            "he",
            "id&forced=true",
            "",
        );
        assert!(url.ends_with("&install_id=id%26forced%3Dtrue"), "got {url}");
    }

    #[cfg(feature = "tauri-app")]
    #[test]
    fn updates_must_carry_the_version_they_were_signed_for() {
        let conf: serde_json::Value =
            serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
        let updater: tauri_plugin_updater::Config =
            serde_json::from_value(conf["plugins"]["updater"].clone()).unwrap();
        assert!(updater.require_signed_version);
    }

    #[test]
    fn the_main_window_cannot_call_the_updater() {
        let capability: serde_json::Value =
            serde_json::from_str(include_str!("../capabilities/main.json")).unwrap();
        let granted: Vec<&str> = capability["permissions"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|p| p.as_str())
            .collect();
        assert!(
            !granted.iter().any(|p| p.starts_with("updater:")),
            "{granted:?}"
        );
    }
}
