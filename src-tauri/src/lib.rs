pub mod autolock;
pub mod autostart;
pub mod install;
pub mod legacy_ids;
pub mod paths;
pub mod policy;
pub mod portable;
pub mod qr;
pub mod selfupdate;
pub mod sync;
pub mod totp;
pub mod transport;
pub mod updater;
pub mod vault;

#[cfg(feature = "tauri-app")]
pub mod commands;

#[cfg(feature = "tauri-app")]
pub fn is_local_app_url(url: &tauri::Url, dev_url: Option<&tauri::Url>) -> bool {
    if let Some(dev_url) = dev_url {
        if url.origin() == dev_url.origin() {
            return true;
        }
    }

    match url.scheme() {
        "tauri" => true,
        "http" | "https" => url.host_str() == Some("tauri.localhost"),
        "about" => url.path() == "blank",
        _ => false,
    }
}

#[cfg(feature = "tauri-app")]
pub fn run() {
    use std::sync::Mutex;

    let exe = std::env::current_exe().expect("cannot resolve current exe path");

    let background = autostart::wants_background(std::env::args().skip(1));

    let mode = paths::resolve_data_dir(&exe);
    let data_dir = mode.path().to_path_buf();
    let portable = matches!(mode, paths::DataDirMode::Portable(_));
    std::fs::create_dir_all(&data_dir).expect("cannot create data directory");
    let vault_path = data_dir.join("shesh.vault");

    let install_key = install::folder_key(&data_dir.to_string_lossy());

    let mut context = tauri::generate_context!();
    let shared_webview_dir = dirs::data_local_dir().map(|d| d.join(&context.config().identifier));

    {
        let log = selfupdate::resolve_log_path(&exe, &data_dir);
        selfupdate::log_line(
            &log,
            &format!(
                "boot: {} v{} (portable={portable}, background={background})",
                exe.display(),
                env!("CARGO_PKG_VERSION")
            ),
        );
        if selfupdate::run_pending_boot_swap(&exe, &log, background, selfupdate::UPDATER_PUBKEY_B64)
        {
            std::process::exit(0);
        }

        if let Some(cmd) = autostart::self_heal(&exe) {
            selfupdate::log_line(&log, &format!("autostart entry repaired: {cmd}"));
        }
    }

    {
        use std::time::{SystemTime, UNIX_EPOCH};
        let crash_dir = data_dir.clone();
        std::panic::set_hook(Box::new(move |info| {
            let ts = SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let backtrace = std::backtrace::Backtrace::force_capture();
            let body = format!(
                "Code Shesh desktop crash\nunix_time: {ts}\n{info}\n\nbacktrace:\n{backtrace}\n"
            );
            let _ = std::fs::write(crash_dir.join(format!("crash-{ts}.log")), body);
        }));
    }

    let state = commands::AppState {
        vault: Mutex::new(None),
        data_dir,
        vault_path,
        portable,
        background,
        pending_link: Mutex::new(None),
        needs_reauth: Mutex::new(false),
        close_to_tray: Mutex::new(true),
        update_base: Mutex::new(None),
        install: Mutex::new(None),
        last_server_contact: Mutex::new(0),
        autotype_target: Mutex::new(0),
        net: Mutex::new(commands::NetState::default()),
        server_update_required: Mutex::new(false),
        last_activity: Mutex::new(None),
    };

    const DEFAULT_HOTKEY: &str = "Ctrl+Shift+6";

    if portable {
        let scoped = format!("{}.p{}", context.config().identifier, install_key);
        context.config_mut().identifier = scoped;
    }

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            use tauri::Manager;
            if autostart::wants_background(argv.iter().skip(1)) {
                return;
            }
            if let Some(window) = app.get_webview_window("main") {
                let _ = window.show();
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }))
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_denylist(&["palette"])
                // Restoring VISIBLE would show the window that a background launch built hidden.
                .with_state_flags(
                    tauri_plugin_window_state::StateFlags::all()
                        .difference(tauri_plugin_window_state::StateFlags::VISIBLE),
                )
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_global_shortcut::Builder::new().build())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(state)
        .setup(move |app| {
            use tauri::menu::{MenuBuilder, MenuItemBuilder};
            use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
            use tauri::Manager;

            let dev_url = app.config().build.dev_url.clone();
            for cfg in app.config().app.windows.clone() {
                let mut builder = tauri::WebviewWindowBuilder::from_config(app.handle(), &cfg)?;
                if let Some(dir) = shared_webview_dir.clone() {
                    builder = builder.data_directory(dir);
                }
                if background && cfg.label == "main" {
                    builder = builder.visible(false);
                }
                let dev_url = dev_url.clone();
                builder = builder.on_navigation(move |url| is_local_app_url(url, dev_url.as_ref()));
                builder.build()?;
            }

            // Without this fallback the tray has no Quit item until the webview boots.
            let default_menu = match (
                MenuItemBuilder::with_id("tray_open", "Open").build(app),
                MenuItemBuilder::with_id("tray_quit", "Quit").build(app),
            ) {
                (Ok(open_i), Ok(quit_i)) => MenuBuilder::new(app)
                    .item(&open_i)
                    .separator()
                    .item(&quit_i)
                    .build()
                    .ok(),
                _ => None,
            };

            commands::remember_main_thread();

            let mut builder = TrayIconBuilder::with_id(commands::TRAY_ID)
                .show_menu_on_left_click(false)
                .tooltip("Code Shesh")
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        use tauri::Emitter;
                        let app = tray.app_handle();
                        let _ = app.emit_to("main", "tray-action", "open");
                        commands::show_main(app);
                    }
                })
                .on_menu_event(|app, event| {
                    use tauri::Emitter;
                    match event.id().as_ref() {
                        "tray_open" => {
                            let _ = app.emit_to("main", "tray-action", "open");
                            commands::show_main(app);
                        }
                        "tray_lock" => {
                            let _ = app.emit_to("main", "tray-action", "lock");
                            commands::show_main(app);
                        }
                        "tray_sync" => {
                            let _ = app.emit_to("main", "tray-action", "sync");
                            commands::show_main(app);
                        }
                        "tray_quit" => {
                            commands::shutdown_tray(app);
                            app.exit(0);
                        }
                        _ => {}
                    }
                });
            if let Some(menu) = default_menu.as_ref() {
                builder = builder.menu(menu);
            }
            if let Some(icon) = app.default_window_icon() {
                builder = builder.icon(icon.clone());
            }
            let tray = builder.build(app.handle())?;
            app.manage(commands::TrayState {
                tray: std::sync::Mutex::new(Some(tray)),
            });

            let _ = commands::register_hotkey(app.handle(), DEFAULT_HOTKEY);

            {
                let handle = app.handle().clone();
                std::thread::spawn(move || loop {
                    std::thread::sleep(std::time::Duration::from_secs(
                        commands::BACKGROUND_TICK_SECONDS,
                    ));
                    use tauri::Emitter;
                    let _ = handle.emit_to("main", "background-tick", ());
                    commands::autolock_watchdog_tick(&handle);
                    let hb = handle.clone();
                    std::thread::spawn(move || commands::heartbeat_tick(&hb));
                });
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            use tauri::Manager;
            if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                match window.label() {
                    "main" => {
                        let handle = window.app_handle();
                        let state = handle.state::<commands::AppState>();
                        let enabled = state.close_to_tray.lock().map(|g| *g).unwrap_or(true);
                        let hide = enabled && state.vault_path.exists();
                        if hide {
                            api.prevent_close();
                            use tauri::Emitter;
                            let _ = window.emit("tray-action", "close-to-tray");
                        } else {
                            commands::shutdown_tray(window.app_handle());
                            window.app_handle().exit(0);
                        }
                    }
                    "palette" => {
                        api.prevent_close();
                        let _ = window.hide();
                    }
                    _ => {}
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::vault_status,
            commands::vault_create,
            commands::vault_unlock,
            commands::vault_lock,
            commands::list_data,
            commands::codes_now,
            commands::credential_add,
            commands::credential_update,
            commands::credential_delete,
            commands::credential_reveal,
            commands::credentials_bulk_folder,
            commands::credentials_bulk_delete,
            commands::folder_add,
            commands::folder_rename,
            commands::folder_delete,
            commands::change_master_password,
            commands::policy_status,
            commands::autolock_get,
            commands::autolock_set,
            commands::activity_ping,
            commands::vault_export,
            commands::import_parse_text,
            commands::otpauth_link_fields,
            commands::import_parse_file,
            commands::import_parse_encrypted_file,
            commands::vault_import,
            commands::clipboard_read_text,
            commands::clipboard_write_text,
            commands::clipboard_clear_if_matches,
            commands::qr_from_image_path,
            commands::qr_scan_screens,
            commands::qr_from_clipboard_image,
            commands::link_start,
            commands::link_poll,
            commands::link_status,
            commands::link_finalize,
            commands::link_disconnect,
            commands::sync_now,
            commands::phones_list,
            commands::account_info,
            commands::phone_update_pin,
            commands::phone_reveal_pin,
            commands::phone_set_credentials,
            commands::pending_crash_reports,
            commands::submit_crash_report,
            commands::discard_crash_report,
            commands::submit_analytics_event,
            commands::app_runtime_info,
            commands::os_locale,
            commands::install_id,
            commands::forced_update_skips,
            commands::forced_update_skip,
            commands::tray_update,
            commands::set_titlebar_rtl,
            commands::set_hotkey,
            commands::set_close_to_tray,
            commands::autostart_status,
            commands::autostart_set,
            commands::hide_to_tray,
            commands::palette_hide,
            commands::quit_app,
            commands::auto_type,
            commands::autotype_target,
            commands::check_for_update,
            commands::install_update,
            commands::fetch_desktop_config,
        ])
        .build(context)
        .expect("error while building tauri application")
        .run(|app, event| {
            if let tauri::RunEvent::Exit = event {
                commands::shutdown_tray(app);
            }
        });
}

#[cfg(all(test, feature = "tauri-app"))]
mod navigation_tests {
    use super::is_local_app_url;
    use tauri::Url;

    fn allows(raw: &str) -> bool {
        is_local_app_url(&Url::parse(raw).unwrap(), None)
    }

    fn allows_from(raw: &str, dev_url: &str) -> bool {
        is_local_app_url(
            &Url::parse(raw).unwrap(),
            Some(&Url::parse(dev_url).unwrap()),
        )
    }

    #[test]
    fn allows_only_the_bundled_frontend() {
        assert!(allows("http://tauri.localhost/index.html"));
        assert!(allows("http://tauri.localhost/palette.html"));
        assert!(allows("https://tauri.localhost/index.html"));
        assert!(allows("tauri://localhost/palette.html"));
        assert!(allows("about:blank"));

        assert!(!allows("https://shesh.net/"));
        assert!(!allows("http://evil.tauri.localhost/"));
        assert!(!allows("http://tauri.localhost.evil.com/"));
        assert!(!allows("file:///C:/Windows/System32/drivers/etc/hosts"));
        assert!(!allows("javascript:alert(1)"));
        assert!(!allows("data:text/html,<script>alert(1)</script>"));
    }

    #[test]
    fn allows_only_the_configured_development_origin() {
        let dev_url = "http://127.0.0.1:1430";

        assert!(allows_from("http://127.0.0.1:1430/", dev_url));
        assert!(allows_from("http://127.0.0.1:1430/palette.html", dev_url));

        assert!(!allows_from("http://127.0.0.1:1431/", dev_url));
        assert!(!allows_from("https://127.0.0.1:1430/", dev_url));
        assert!(!allows_from("http://localhost:1430/", dev_url));
        assert!(!allows_from("https://shesh.net/", dev_url));
    }
}
