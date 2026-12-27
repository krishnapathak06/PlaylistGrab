use std::fs;
use std::path::Path;

use crate::models::CookieConfig;
use crate::tools::app_support_dir;

pub fn build_cookie_args(config: &CookieConfig) -> Vec<String> {
    match config.source.as_str() {
        "Browser" => {
            let browser = config.browser.trim();
            if browser.is_empty() {
                vec![]
            } else {
                vec!["--cookies-from-browser".into(), browser.into()]
            }
        }
        "File" => {
            let p = config.file_path.trim();
            if !p.is_empty() && Path::new(p).exists() {
                vec!["--cookies".into(), p.into()]
            } else {
                vec![]
            }
        }
        "Text" => {
            let text = config.manual_text.trim();
            if text.is_empty() {
                return vec![];
            }
            let file_path = app_support_dir().join("cookies.txt");
            if let Some(parent) = file_path.parent() {
                let _ = fs::create_dir_all(parent);
            }
            if fs::write(&file_path, text).is_ok() {
                vec!["--cookies".into(), file_path.to_string_lossy().into_owned()]
            } else {
                vec![]
            }
        }
        _ => vec![],
    }
}

pub fn is_bot_or_auth_error(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("sign in to confirm you’re not a bot")
        || lower.contains("sign in to confirm you're not a bot")
        || lower.contains("--cookies-from-browser")
        || lower.contains("--cookies")
        || lower.contains("bot detection")
        || lower.contains("confirm you're not a bot")
        || lower.contains("confirm your age")
}
