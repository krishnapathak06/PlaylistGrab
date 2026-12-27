use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VideoEntry {
    pub index: usize,
    pub title: String,
    pub duration: Option<f64>,
    pub url: String,
    pub video_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FetchedSource {
    pub title: String,
    pub is_playlist: bool,
    pub entries: Vec<VideoEntry>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    pub ytdlp_version: String,
    pub has_ffmpeg: bool,
    pub has_deno: bool,
    pub default_download_folder: String,
    pub platform: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CookieConfig {
    pub source: String, // "None" | "Browser" | "File" | "Text"
    pub browser: String,
    pub file_path: String,
    pub manual_text: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GoogleDriveAccount {
    pub email: String,
    pub root_path: String,
    pub preferred_start_path: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadRequest {
    pub job_id: String,
    pub entry: VideoEntry,
    pub mode: String, // "video" | "audio" | "subtitles"
    pub directory: String,
    pub file_prefix: String,
    pub subtitle_language: Option<String>,
    pub format_preference: String, // "compatibleMP4" | "highestQuality"
    pub video_quality: String,     // "best" | "2160p" | "1440p" | "1080p" | "720p" | "480p" | "360p"
    pub audio_quality: String,     // "0" | "192" | "128"
    pub cookies: CookieConfig,
    pub save_to_google_drive: bool,
    pub evict_local_after_drive_upload: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct JobEventPayload {
    pub job_id: String,
    pub state: String, // "running" | "processing" | "done" | "failed" | "cancelled"
    pub progress: f64,
    pub status_text: String,
    pub speed_text: String,
    pub error_text: Option<String>,
    pub output_path: Option<String>,
}
