use std::fs;
use std::path::{Path, PathBuf};

use crate::models::VideoEntry;

pub fn safe_name(s: &str, fallback: &str) -> String {
    let mut mapped: String = s
        .chars()
        .map(|c| {
            if matches!(c, '/' | ':' | '\\' | '*' | '?' | '"' | '<' | '>' | '|') || (c as u32) < 32 {
                '-'
            } else {
                c
            }
        })
        .collect();
    mapped = mapped.trim().to_string();
    while mapped.starts_with('.') {
        mapped.remove(0);
    }
    if mapped.chars().count() > 120 {
        mapped = mapped.chars().take(120).collect::<String>().trim().to_string();
    }
    if mapped.is_empty() {
        fallback.to_string()
    } else {
        mapped
    }
}

pub fn resolve_destination(base_folder: &str, playlist_folder: &str, is_playlist: bool) -> PathBuf {
    let base = PathBuf::from(base_folder);
    if !is_playlist || playlist_folder.trim().is_empty() {
        return base;
    }
    let safe = safe_name(playlist_folder, "Playlist");
    if let Some(last) = base.file_name().and_then(|n| n.to_str()) {
        if last.eq_ignore_ascii_case(&safe) {
            return base;
        }
    }
    base.join(safe)
}

fn normalize(s: &str) -> String {
    s.to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}

fn strip_index_prefix(s: &str) -> &str {
    let bytes = s.as_bytes();
    let mut i = 0;
    while i < bytes.len() && bytes[i].is_ascii_digit() {
        i += 1;
    }
    if i > 0 && i + 3 <= bytes.len() && &bytes[i..i + 3] == b" - " {
        return &s[i + 3..];
    }
    s
}

fn strip_sub_lang_suffix(s: &str) -> &str {
    // Strip trailing subtitle language tag like ".en", ".hi", ".zh-Hans", ".pt-BR"
    if let Some(dot) = s.rfind('.') {
        let suffix = &s[dot + 1..];
        let valid_lang = !suffix.is_empty()
            && suffix.len() <= 10
            && suffix.chars().all(|c| c.is_ascii_alphanumeric() || c == '-');
        if valid_lang && dot > 0 {
            return &s[..dot];
        }
    }
    s
}

fn collect_media_bases(dir: &Path, valid_exts: &[&str], out: &mut Vec<String>) {
    let Ok(read_dir) = fs::read_dir(dir) else {
        return;
    };
    for item in read_dir.flatten() {
        let name = item.file_name().to_string_lossy().into_owned();
        if name.starts_with('.')
            || name.ends_with(".part")
            || name.ends_with(".ytdl")
            || name.ends_with(".temp")
        {
            continue;
        }
        if let Some(ext) = item.path().extension().and_then(|e| e.to_str()) {
            let lower_ext = ext.to_lowercase();
            if valid_exts.contains(&lower_ext.as_str()) {
                let stem = item
                    .path()
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("")
                    .to_string();
                out.push(stem);
            }
        }
    }
}

pub fn check_existing_entries(
    directory: &Path,
    entries: &[VideoEntry],
    _is_playlist: bool,
    subtitles_only: bool,
) -> Vec<usize> {
    let valid_exts: &[&str] = if subtitles_only {
        &["srt", "vtt", "ass", "lrc"]
    } else {
        &["mp4", "mkv", "webm", "mp3", "m4a", "opus", "flac", "wav", "aac", "mov"]
    };

    let mut media_bases: Vec<String> = Vec::new();
    if directory.exists() {
        collect_media_bases(directory, valid_exts, &mut media_bases);
    }
    // Also check parent base folder in case files were saved directly there
    if let Some(parent) = directory.parent() {
        if parent.exists() {
            collect_media_bases(parent, valid_exts, &mut media_bases);
        }
    }

    if media_bases.is_empty() {
        return vec![];
    }

    let mut downloaded_indices = Vec::new();

    for entry in entries {
        let clean_title = normalize(&entry.title);

        let found = media_bases.iter().any(|base_name| {
            // 1. Match by actual YouTube video ID if present in filename
            if let Some(vid) = &entry.video_id {
                if !vid.is_empty() && base_name.contains(vid) {
                    return true;
                }
            }
            // 2. Match by normalized title (ignoring any leading "01 - " prefix and subtitle ".en" suffix)
            let without_prefix = strip_index_prefix(base_name);
            let cleaned_stem = if subtitles_only {
                strip_sub_lang_suffix(without_prefix)
            } else {
                without_prefix
            };
            let clean_file = normalize(cleaned_stem);
            if !clean_title.is_empty() && !clean_file.is_empty() {
                if clean_file == clean_title {
                    return true;
                }
                if clean_title.len() >= 8
                    && clean_file.len() >= 8
                    && (clean_file.contains(&clean_title) || clean_title.contains(&clean_file))
                {
                    return true;
                }
            }
            false
        });

        if found {
            downloaded_indices.push(entry.index);
        }
    }

    downloaded_indices
}

pub fn open_folder_in_os(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    if !p.exists() {
        let _ = fs::create_dir_all(p);
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        std::process::Command::new("xdg-open")
            .arg(path)
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    Ok(())
}

pub fn reveal_file_in_os(file_path: &str, fallback_dir: &str) -> Result<(), String> {
    let p = Path::new(file_path);
    if !p.exists() {
        return open_folder_in_os(fallback_dir);
    }

    #[cfg(target_os = "macos")]
    {
        std::process::Command::new("open")
            .args(["-R", file_path])
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "windows")]
    {
        std::process::Command::new("explorer")
            .arg(format!("/select,{}", file_path))
            .spawn()
            .map_err(|e| e.to_string())?;
    }

    #[cfg(all(not(target_os = "macos"), not(target_os = "windows")))]
    {
        let _ = file_path;
        open_folder_in_os(fallback_dir)?;
    }

    Ok(())
}
