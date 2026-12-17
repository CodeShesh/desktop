#![cfg_attr(
    all(feature = "tauri-app", not(debug_assertions)),
    windows_subsystem = "windows"
)]

fn main() {
    #[cfg(feature = "tauri-app")]
    shesh_desktop::run();

    #[cfg(not(feature = "tauri-app"))]
    {
        eprintln!("shesh_desktop built without the `tauri-app` feature; nothing to run.");
    }
}
