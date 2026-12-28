use serde_json::Value;
use tauri::AppHandle;

use crate::cookies::{build_cookie_args, is_bot_or_auth_error};
use crate::models::{CookieConfig, FetchedSource, VideoEntry};
use crate::tools::{find_tool, install_bundled_ytdlp_if_needed, run_capture};

pub async fn fetch_source(
    app: &AppHandle,
    url: &str,
    cookies: &CookieConfig,
) -> Result<FetchedSource, String> {
    install_bundled_ytdlp_if_needed(app);
    let exe = find_tool(app, "yt-dlp")
        .ok_or_else(|| "The download engine (yt-dlp) wasn't found.".to_string())?;

    let mut args: Vec<String> = vec![
        "--ignore-config".into(),
        "--flat-playlist".into(),
        "-J".into(),
        "--no-warnings".into(),
    ];

    if let Some(deno) = find_tool(app, "deno") {
        args.push("--js-runtimes".into());
        args.push(format!("deno:{}", deno.to_string_lossy()));
    }

    args.extend(build_cookie_args(cookies));
    args.push(url.to_string());

    let (status, stdout, stderr) = run_capture(app, &exe, &args).await;
    if status != 0 {
        return Err(friendly_error(&stderr));
    }

    let json: Value = serde_json::from_str(&stdout)
        .map_err(|_| "Couldn't understand the response for this link.".to_string())?;

    if json.get("_type").and_then(|v| v.as_str()) == Some("playlist") {
        if let Some(raw_entries) = json.get("entries").and_then(|v| v.as_array()) {
            let mut list: Vec<VideoEntry> = Vec::with_capacity(raw_entries.len());
            for (offset, raw) in raw_entries.iter().enumerate() {
                let Some(entry) = raw.as_object() else {
                    continue;
                };
                let id = entry
                    .get("id")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                let title = entry
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Untitled video")
                    .to_string();
                let duration = entry.get("duration").and_then(|v| v.as_f64());
                let entry_url = video_url(entry, &id);

                list.push(VideoEntry {
                    index: offset + 1,
                    title,
                    duration,
                    url: entry_url,
                    video_id: if id.is_empty() { None } else { Some(id) },
                });
            }

            if list.is_empty() {
                return Err("This playlist doesn't contain any videos that can be listed.".into());
            }

            let raw_title = json
                .get("title")
                .and_then(|v| v.as_str())
                .unwrap_or("Playlist")
                .trim();

            let channel = json
                .get("channel")
                .or_else(|| json.get("uploader"))
                .or_else(|| json.get("playlist_channel"))
                .or_else(|| json.get("playlist_uploader"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());

            let playlist_id = json
                .get("playlist_id")
                .or_else(|| json.get("id"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty());

            let title = resolve_playlist_title(raw_title, channel, playlist_id, url);
            return Ok(FetchedSource {
                title,
                is_playlist: true,
                entries: list,
            });
        }
    }

    // Single video
    let title = json
        .get("title")
        .and_then(|v| v.as_str())
        .unwrap_or("Video")
        .to_string();
    let duration = json.get("duration").and_then(|v| v.as_f64());
    let webpage_url = json
        .get("webpage_url")
        .and_then(|v| v.as_str())
        .unwrap_or(url)
        .to_string();
    let id = json
        .get("id")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .filter(|s| !s.is_empty());

    Ok(FetchedSource {
        title: title.clone(),
        is_playlist: false,
        entries: vec![VideoEntry {
            index: 1,
            title,
            duration,
            url: webpage_url,
            video_id: id,
        }],
    })
}

fn video_url(entry: &serde_json::Map<String, Value>, id: &str) -> String {
    if let Some(u) = entry.get("url").and_then(|v| v.as_str()) {
        if u.starts_with("http") {
            return u.to_string();
        }
    }
    if let Some(u) = entry.get("webpage_url").and_then(|v| v.as_str()) {
        if u.starts_with("http") {
            return u.to_string();
        }
    }
    format!("https://www.youtube.com/watch?v={id}")
}

fn fnv1a_short_hex(input: &str) -> String {
    let mut hash: u64 = 0xcbf29ce484222325;
    for b in input.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x100000001b3);
    }
    format!("{:08x}", (hash & 0xffff_ffff) as u32)
}

fn extract_watch_videos_tag(url: &str) -> Option<String> {
    let query = url.split('?').nth(1)?;
    for pair in query.split('&') {
        if let Some(ids) = pair.strip_prefix("video_ids=") {
            let trimmed = ids.trim();
            if !trimmed.is_empty() {
                return Some(format!("WatchList-{}", fnv1a_short_hex(trimmed)));
            }
        }
    }
    None
}

fn resolve_playlist_title(raw_title: &str, channel: Option<&str>, id: Option<&str>, url: &str) -> String {
    let lower = raw_title.to_lowercase();
    let generic = matches!(
        lower.as_str(),
        "" | "videos"
            | "shorts"
            | "live"
            | "streams"
            | "playlists"
            | "releases"
            | "featured"
            | "playlist"
            | "uploads"
            | "untitled"
            | "untitled list"
            | "watch videos"
            | "watch_videos"
    );

    if generic {
        if let Some(watch_tag) = extract_watch_videos_tag(url) {
            return watch_tag;
        }
        if let Some(ch) = channel {
            return if raw_title.is_empty() {
                ch.to_string()
            } else {
                format!("{ch} - {raw_title}")
            };
        }
        if let Some(pid) = id {
            return if raw_title.is_empty() {
                format!("Playlist ({pid})")
            } else {
                format!("{raw_title} ({pid})")
            };
        }
    }

    if raw_title.is_empty() {
        "Playlist".to_string()
    } else {
        raw_title.to_string()
    }
}

pub fn friendly_error(stderr: &str) -> String {
    if is_bot_or_auth_error(stderr) {
        return "YouTube bot verification triggered: 'Sign in to confirm you’re not a bot.' Please enable browser cookies or import a cookies.txt file in Settings → Cookies & Auth.".into();
    }
    let lines: Vec<&str> = stderr
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    let mut msg = lines
        .iter()
        .rev()
        .find(|l| l.starts_with("ERROR:"))
        .copied()
        .or_else(|| lines.last().copied())
        .unwrap_or("Something went wrong reading that link.");
    if let Some(stripped) = msg.strip_prefix("ERROR:") {
        msg = stripped.trim();
    }
    if msg.chars().count() > 300 {
        let truncated: String = msg.chars().take(300).collect();
        format!("{truncated}…")
    } else {
        msg.to_string()
    }
}
