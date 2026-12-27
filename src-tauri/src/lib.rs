mod checker;
mod cookies;
mod downloader;
mod fetcher;
mod gdrive;
mod models;
mod tools;

use std::sync::Arc;
use tauri::{AppHandle, State};
use tokio::sync::RwLock;

use crate::checker::{check_existing_entries, open_folder_in_os, resolve_destination, reveal_file_in_os};
use crate::downloader::{execute_download, DownloadRegistry};
use crate::fetcher::fetch_source;
use crate::gdrive::detect_google_drive_accounts;
use crate::models::{CookieConfig, DownloadRequest, FetchedSource, GoogleDriveAccount, ToolStatus, VideoEntry};
use crate::tools::{find_ffmpeg_dir, find_tool, install_bundled_ytdlp_if_needed, reset_installed_ytdlp, run_capture};

pub struct ToolUpdateLock(pub Arc<RwLock<()>>);

#[tauri::command]
async fn get_tool_status(app: AppHandle, lock: State<'_, ToolUpdateLock>) -> Result<ToolStatus, String> {
    let _guard = lock.0.read().await;
    install_bundled_ytdlp_if_needed(&app);
    let version = if let Some(exe) = find_tool(&app, "yt-dlp") {
        let (status, stdout, _) = run_capture(&app, &exe, &["--version".into()]).await;
        if status == 0 {
            let v = stdout.trim();
            if v.is_empty() { "unknown".into() } else { v.to_string() }
        } else {
            "error".into()
        }
    } else {
        "not found".into()
    };

    let default_dl = dirs::download_dir()
        .or_else(dirs::home_dir)
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_else(|| ".".into());

    Ok(ToolStatus {
        ytdlp_version: version,
        has_ffmpeg: find_ffmpeg_dir(&app).is_some(),
        has_deno: find_tool(&app, "deno").is_some(),
        default_download_folder: default_dl,
        platform: std::env::consts::OS.to_string(),
    })
}

#[tauri::command]
async fn update_ytdlp(app: AppHandle, lock: State<'_, ToolUpdateLock>) -> Result<String, String> {
    let _guard = lock.0.write().await;
    install_bundled_ytdlp_if_needed(&app);
    let exe = find_tool(&app, "yt-dlp").ok_or_else(|| "yt-dlp not found".to_string())?;
    let (status, stdout, stderr) = run_capture(&app, &exe, &["--ignore-config".into(), "-U".into()]).await;
    let combined = format!("{stdout}\n{stderr}");
    let last_line = combined
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .last()
        .unwrap_or("")
        .to_string();
    if status == 0 {
        Ok(if last_line.is_empty() { "Up to date.".into() } else { last_line })
    } else {
        Err(format!("Couldn't update: {last_line}"))
    }
}

#[tauri::command]
async fn reset_ytdlp(app: AppHandle, lock: State<'_, ToolUpdateLock>) -> Result<String, String> {
    let _guard = lock.0.write().await;
    reset_installed_ytdlp(&app);
    Ok("Reset to the version bundled with the app.".into())
}

#[tauri::command]
async fn fetch_media(
    app: AppHandle,
    lock: State<'_, ToolUpdateLock>,
    url: String,
    cookies: CookieConfig,
) -> Result<FetchedSource, String> {
    let _guard = lock.0.read().await;
    fetch_source(&app, &url, &cookies).await
}

#[tauri::command]
fn resolve_dest_folder(base_folder: String, playlist_folder: String, is_playlist: bool) -> String {
    resolve_destination(&base_folder, &playlist_folder, is_playlist)
        .to_string_lossy()
        .into_owned()
}

#[tauri::command]
fn check_existing_downloads(
    base_folder: String,
    playlist_folder: String,
    is_playlist: bool,
    entries: Vec<VideoEntry>,
    subtitles_only: bool,
) -> Vec<usize> {
    let dest = resolve_destination(&base_folder, &playlist_folder, is_playlist);
    check_existing_entries(&dest, &entries, is_playlist, subtitles_only)
}

#[tauri::command]
fn detect_gdrive_accounts() -> Vec<GoogleDriveAccount> {
    detect_google_drive_accounts()
}

#[tauri::command]
async fn start_download(
    app: AppHandle,
    registry: State<'_, Arc<DownloadRegistry>>,
    lock: State<'_, ToolUpdateLock>,
    request: DownloadRequest,
) -> Result<(), String> {
    let reg = Arc::clone(&registry);
    let update_lock = Arc::clone(&lock.0);
    tokio::spawn(async move {
        let _guard = update_lock.read().await;
        execute_download(app, reg, request).await;
    });
    Ok(())
}

#[tauri::command]
async fn cancel_download(
    registry: State<'_, Arc<DownloadRegistry>>,
    job_id: String,
) -> Result<(), String> {
    registry.cancel_job(&job_id).await;
    Ok(())
}

#[tauri::command]
fn open_folder(path: String) -> Result<(), String> {
    open_folder_in_os(&path)
}

#[tauri::command]
fn reveal_file(file_path: String, fallback_dir: String) -> Result<(), String> {
    reveal_file_in_os(&file_path, &fallback_dir)
}

#[tauri::command]
fn read_text_file(path: String) -> Result<String, String> {
    std::fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let registry = Arc::new(DownloadRegistry::default());
    let reg_for_exit = Arc::clone(&registry);
    let update_lock = ToolUpdateLock(Arc::new(RwLock::new(())));

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .manage(registry)
        .manage(update_lock)
        .invoke_handler(tauri::generate_handler![
            get_tool_status,
            update_ytdlp,
            reset_ytdlp,
            fetch_media,
            resolve_dest_folder,
            check_existing_downloads,
            detect_gdrive_accounts,
            start_download,
            cancel_download,
            open_folder,
            reveal_file,
            read_text_file,
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application")
        .run(move |_app, event| {
            if let tauri::RunEvent::Exit = event {
                let reg = Arc::clone(&reg_for_exit);
                tauri::async_runtime::block_on(async move {
                    reg.cancel_all().await;
                });
            }
        });
}
