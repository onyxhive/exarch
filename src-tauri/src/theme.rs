use hive_core::error::AppResult;
use hive_core::hive::Hive;
use hive_core::settings::COLOR_SCHEME_SETTING;
use tauri::{AppHandle, Theme};

fn theme_of(scheme: Option<&str>) -> Option<Theme> {
    match scheme {
        Some("light") => Some(Theme::Light),
        Some("dark") => Some(Theme::Dark),
        _ => None,
    }
}

pub fn apply_stored_color_scheme(app: &AppHandle, hive: &Hive) -> AppResult<()> {
    app.set_theme(theme_of(hive.stored_setting(COLOR_SCHEME_SETTING)?.as_deref()));
    Ok(())
}

pub fn apply_color_scheme_setting(app: &AppHandle, key: &str, value: &str) {
    if key == COLOR_SCHEME_SETTING {
        app.set_theme(theme_of(Some(value)));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_the_color_scheme_to_a_window_theme() {
        assert_eq!(theme_of(Some("light")), Some(Theme::Light));
        assert_eq!(theme_of(Some("dark")), Some(Theme::Dark));
        assert_eq!(theme_of(Some("system")), None);
        assert_eq!(theme_of(None), None);
    }
}
