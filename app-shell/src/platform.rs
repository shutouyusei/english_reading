use std::collections::HashMap;
use std::path::{Path, PathBuf};

/// Returns `TOEFL_REPO_ROOT` if it is set, otherwise the current directory at startup.
pub fn resolve_repo_root(env: &HashMap<String, String>, current_dir: &Path) -> PathBuf {
    match env.get("TOEFL_REPO_ROOT") {
        Some(value) if !value.is_empty() => PathBuf::from(value),
        _ => current_dir.to_path_buf(),
    }
}

/// The default data directory for each OS. The Windows branch is not built or verified
/// in this development environment
/// (see docs/superpowers/specs/2026-09-03-cross-platform-shell-design.md).
#[cfg(target_os = "macos")]
pub fn default_data_dir(home: &Path) -> PathBuf {
    home.join("Documents/TOEFLReading")
}

#[cfg(target_os = "linux")]
pub fn default_data_dir(home: &Path) -> PathBuf {
    home.join(".local/share/toefl-reading")
}

#[cfg(target_os = "windows")]
pub fn default_data_dir(home: &Path) -> PathBuf {
    home.join("AppData/Roaming/toefl-reading")
}

/// Installs standard macOS App, Edit, and Window menus so WKWebView responds to
/// Cmd+C, Cmd+V, Cmd+X, Cmd+A, Cmd+Z, Cmd+Shift+Z, Cmd+W, Cmd+M, and Cmd+Q.
#[cfg(target_os = "macos")]
pub fn install_macos_menu() {
    use objc2::{sel, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{NSApplication, NSEventModifierFlags, NSMenu, NSMenuItem};
    use objc2_foundation::NSString;

    let Some(mtm) = MainThreadMarker::new() else {
        return;
    };
    let app = NSApplication::sharedApplication(mtm);
    let main_menu = NSMenu::new(mtm);

    let add_item = |menu: &NSMenu,
                    title: &str,
                    action: objc2::runtime::Sel,
                    key: &str,
                    mods: Option<NSEventModifierFlags>| {
        let item = unsafe {
            NSMenuItem::initWithTitle_action_keyEquivalent(
                NSMenuItem::alloc(mtm),
                &NSString::from_str(title),
                Some(action),
                &NSString::from_str(key),
            )
        };
        if let Some(flags) = mods {
            item.setKeyEquivalentModifierMask(flags);
        }
        menu.addItem(&item);
    };

    // App menu
    let app_menu_item = NSMenuItem::new(mtm);
    let app_menu = NSMenu::initWithTitle(NSMenu::alloc(mtm), &NSString::from_str("TOEFL Study"));
    add_item(&app_menu, "Hide TOEFL Study", sel!(hide:), "h", None);
    add_item(
        &app_menu,
        "Hide Others",
        sel!(hideOtherApplications:),
        "h",
        Some(NSEventModifierFlags::Command | NSEventModifierFlags::Option),
    );
    add_item(&app_menu, "Show All", sel!(unhideAllApplications:), "", None);
    app_menu.addItem(&NSMenuItem::separatorItem(mtm));
    add_item(&app_menu, "Quit TOEFL Study", sel!(terminate:), "q", None);
    app_menu_item.setSubmenu(Some(&app_menu));
    main_menu.addItem(&app_menu_item);

    // Edit menu (enables Cut/Copy/Paste/Select All/Undo/Redo in WKWebView inputs)
    let edit_menu_item = NSMenuItem::new(mtm);
    let edit_menu = NSMenu::initWithTitle(NSMenu::alloc(mtm), &NSString::from_str("Edit"));
    add_item(&edit_menu, "Undo", sel!(undo:), "z", None);
    add_item(
        &edit_menu,
        "Redo",
        sel!(redo:),
        "z",
        Some(NSEventModifierFlags::Command | NSEventModifierFlags::Shift),
    );
    edit_menu.addItem(&NSMenuItem::separatorItem(mtm));
    add_item(&edit_menu, "Cut", sel!(cut:), "x", None);
    add_item(&edit_menu, "Copy", sel!(copy:), "c", None);
    add_item(&edit_menu, "Paste", sel!(paste:), "v", None);
    add_item(&edit_menu, "Select All", sel!(selectAll:), "a", None);
    edit_menu_item.setSubmenu(Some(&edit_menu));
    main_menu.addItem(&edit_menu_item);

    // Window menu
    let window_menu_item = NSMenuItem::new(mtm);
    let window_menu = NSMenu::initWithTitle(NSMenu::alloc(mtm), &NSString::from_str("Window"));
    add_item(&window_menu, "Minimize", sel!(performMiniaturize:), "m", None);
    add_item(&window_menu, "Close", sel!(performClose:), "w", None);
    window_menu_item.setSubmenu(Some(&window_menu));
    main_menu.addItem(&window_menu_item);

    app.setMainMenu(Some(&main_menu));
}

#[cfg(not(target_os = "macos"))]
pub fn install_macos_menu() {}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;
    use std::path::{Path, PathBuf};

    #[test]
    fn falls_back_to_current_dir_when_env_empty() {
        let mut env = HashMap::new();
        env.insert("TOEFL_REPO_ROOT".to_string(), "".to_string());
        let result = resolve_repo_root(&env, Path::new("/tmp/cwd"));
        assert_eq!(result, PathBuf::from("/tmp/cwd"));
    }
}
