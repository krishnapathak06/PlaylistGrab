use std::collections::HashMap;
use std::fs;
use std::path::Path;
use std::process::Stdio;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncReadExt;
use tokio::process::Command;
use tokio::sync::{oneshot, Mutex};

use crate::cookies::{build_cookie_args, is_bot_or_auth_error};
use crate::gdrive::{is_cloud_storage_path, wait_for_upload_and_evict, EvictionResult};
use crate::models::{DownloadRequest, JobEventPayload};
use crate::tools::{build_process_path, configure_no_window, find_ffmpeg_dir, find_tool, install_bundled_ytdlp_if_needed};

#[derive(Default)]
pub struct DownloadRegistry {
    pub cancel_senders: Mutex<HashMap<String, oneshot::Sender<()>>>,
}

impl DownloadRegistry {
    pub async fn cancel_job(&self, job_id: &str) {
        let mut guard = self.cancel_senders.lock().await;
        if let Some(tx) = guard.remove(job_id) {
            let _ = tx.send(());
        }
    }

    pub async fn cancel_all(&self) {
        let mut guard = self.cancel_senders.lock().await;
        for (_, tx) in guard.drain() {
            let _ = tx.send(());
        }
    }
}

pub async fn execute_download(
    app: AppHandle,
    registry: Arc<DownloadRegistry>,
    req: DownloadRequest,
) {
    install_bundled_ytdlp_if_needed(&app);
    let Some(exe) = find_tool(&app, "yt-dlp") else {
        emit_event(
            &app,
            JobEventPayload {
                job_id: req.job_id,
                state: "failed".into(),
                progress: 0.0,
                status_text: "Failed".into(),
                speed_text: String::new(),
                error_text: Some("The download engine (yt-dlp) wasn't found.".into()),
                output_path: None,
            },
        );
        return;
    };

    let _ = fs::create_dir_all(&req.directory);

    let args = build_arguments(&app, &req);
    let mut cmd = Command::new(&exe);
    cmd.args(&args)
        .env("PATH", build_process_path(&app))
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "macos")]
    cmd.env("LC_ALL", "en_US.UTF-8");

    configure_no_window(&mut cmd);

    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => {
            emit_event(
                &app,
                JobEventPayload {
                    job_id: req.job_id,
                    state: "failed".into(),
                    progress: 0.0,
                    status_text: "Failed".into(),
                    speed_text: String::new(),
                    error_text: Some(format!("Could not start yt-dlp: {e}")),
                    output_path: None,
                },
            );
            return;
        }
    };

    let (cancel_tx, mut cancel_rx) = oneshot::channel::<()>();
    {
        let mut guard = registry.cancel_senders.lock().await;
        guard.insert(req.job_id.clone(), cancel_tx);
    }

    let stdout = child.stdout.take();
    let stderr = child.stderr.take();

    let (line_tx, mut line_rx) = tokio::sync::mpsc::unbounded_channel::<String>();

    if let Some(out) = stdout {
        let tx = line_tx.clone();
        tokio::spawn(async move {
            stream_lines(out, tx).await;
        });
    }
    if let Some(err) = stderr {
        let tx = line_tx.clone();
        tokio::spawn(async move {
            stream_lines(err, tx).await;
        });
    }
    drop(line_tx);

    let mut state = "running".to_string();
    let mut progress: f64 = 0.0;
    let mut stages_done: usize = 0;
    let mut last_error: Option<String> = None;
    let mut output_path: Option<String> = None;
    let mut cancelled = false;

    loop {
        tokio::select! {
            _ = &mut cancel_rx => {
                cancelled = true;
                let _ = child.kill().await;
                break;
            }
            maybe_line = line_rx.recv() => {
                match maybe_line {
                    Some(line) => {
                        if line.starts_with("PGP|") {
                            let parts: Vec<&str> = line.split('|').collect();
                            if parts.len() >= 7 {
                                if parts[1] == "finished" {
                                    stages_done += 1;
                                } else if parts[1] == "downloading" {
                                    let expected_stages = if req.mode == "video" { 2.0 } else { 1.0 };
                                    let mut fraction = 0.0;
                                    if let Ok(dl) = parts[2].parse::<f64>() {
                                        let total = parts[3].parse::<f64>().or_else(|_| parts[4].parse::<f64>()).unwrap_or(0.0);
                                        if total > 0.0 {
                                            fraction = (dl / total).min(1.0);
                                        }
                                    }
                                    let overall = ((stages_done as f64 + fraction) / expected_stages).min(0.96);
                                    if overall > progress {
                                        progress = overall;
                                    }
                                    state = "running".into();
                                    let speed_text = if let Ok(spd) = parts[5].parse::<f64>() {
                                        let mut t = format_speed(spd);
                                        if let Ok(eta) = parts[6].parse::<f64>() {
                                            t.push_str(" · ");
                                            t.push_str(&format_eta(eta as i64));
                                        }
                                        t
                                    } else {
                                        String::new()
                                    };
                                    emit_event(&app, JobEventPayload {
                                        job_id: req.job_id.clone(),
                                        state: state.clone(),
                                        progress,
                                        status_text: "Downloading".into(),
                                        speed_text,
                                        error_text: None,
                                        output_path: output_path.clone(),
                                    });
                                }
                            }
                            continue;
                        }

                        if let Some(msg) = line.strip_prefix("ERROR:") {
                            let trimmed = msg.trim();
                            let truncated: String = if trimmed.chars().count() > 300 {
                                format!("{}…", trimmed.chars().take(300).collect::<String>())
                            } else {
                                trimmed.to_string()
                            };
                            last_error = Some(truncated);
                        }

                        if let Some(path) = extract_path(&line, &req.mode) {
                            output_path = Some(path);
                        }

                        let processing_msg = if line.starts_with("[Merger]") {
                            Some("Merging video and audio…")
                        } else if line.starts_with("[ExtractAudio]") {
                            Some("Converting to MP3…")
                        } else if line.starts_with("[SubtitlesConvertor]") || line.starts_with("[FFmpegSubtitlesConvertor]") {
                            Some("Converting subtitles…")
                        } else if line.starts_with("[VideoConvertor]") {
                            Some("Converting video…")
                        } else {
                            None
                        };

                        if let Some(p_msg) = processing_msg {
                            state = "processing".into();
                            if progress < 0.97 {
                                progress = 0.97;
                            }
                            emit_event(&app, JobEventPayload {
                                job_id: req.job_id.clone(),
                                state: state.clone(),
                                progress,
                                status_text: p_msg.into(),
                                speed_text: String::new(),
                                error_text: None,
                                output_path: output_path.clone(),
                            });
                        }
                    }
                    None => break,
                }
            }
        }
    }

    let exit_code = match child.wait().await {
        Ok(s) => s.code().unwrap_or(-1),
        Err(_) => -1,
    };

    {
        let mut guard = registry.cancel_senders.lock().await;
        guard.remove(&req.job_id);
    }

    if cancelled {
        emit_event(
            &app,
            JobEventPayload {
                job_id: req.job_id,
                state: "cancelled".into(),
                progress,
                status_text: "Cancelled".into(),
                speed_text: String::new(),
                error_text: None,
                output_path,
            },
        );
        return;
    }

    if exit_code == 0 {
        if req.mode == "subtitles" {
            if let Some(ref p) = output_path {
                if p.ends_with(".vtt") {
                    let srt = format!("{}.srt", &p[..p.len() - 4]);
                    if Path::new(&srt).exists() {
                        output_path = Some(srt);
                    }
                }
            }
        }

        let should_evict = req.save_to_google_drive
            && req.evict_local_after_drive_upload
            && output_path
                .as_deref()
                .map(is_cloud_storage_path)
                .unwrap_or(false);

        emit_event(
            &app,
            JobEventPayload {
                job_id: req.job_id.clone(),
                state: "done".into(),
                progress: 1.0,
                status_text: if should_evict {
                    "Done · Uploading to Drive…".into()
                } else {
                    "Done".into()
                },
                speed_text: String::new(),
                error_text: None,
                output_path: output_path.clone(),
            },
        );

        if should_evict {
            if let Some(path) = output_path {
                let app_clone = app.clone();
                let job_id = req.job_id.clone();
                tokio::spawn(async move {
                    let res = wait_for_upload_and_evict(&path).await;
                    let text = match res {
                        EvictionResult::Evicted => "Online only (0 KB local)",
                        EvictionResult::NotCloudItem => "Done",
                        EvictionResult::TimedOut => "Done (Drive sync still pending)",
                        EvictionResult::Failed => "Uploaded to Drive (kept local)",
                    };
                    emit_event(
                        &app_clone,
                        JobEventPayload {
                            job_id,
                            state: "done".into(),
                            progress: 1.0,
                            status_text: text.into(),
                            speed_text: String::new(),
                            error_text: None,
                            output_path: Some(path),
                        },
                    );
                });
            }
        }
    } else {
        let raw_err = last_error
            .unwrap_or_else(|| format!("The download failed (yt-dlp exited with code {exit_code})."));
        let err_msg = if is_bot_or_auth_error(&raw_err) {
            "YouTube bot check: 'Sign in to confirm you’re not a bot.' Open Settings → Cookies & Auth to pass browser cookies.".into()
        } else {
            raw_err
        };

        emit_event(
            &app,
            JobEventPayload {
                job_id: req.job_id,
                state: "failed".into(),
                progress,
                status_text: "Failed".into(),
                speed_text: String::new(),
                error_text: Some(err_msg),
                output_path,
            },
        );
    }
}

fn emit_event(app: &AppHandle, payload: JobEventPayload) {
    let _ = app.emit("job-event", payload);
}

async fn stream_lines<R: tokio::io::AsyncRead + Unpin>(
    mut reader: R,
    tx: tokio::sync::mpsc::UnboundedSender<String>,
) {
    let mut buf = [0u8; 4096];
    let mut pending: Vec<u8> = Vec::new();

    loop {
        match reader.read(&mut buf).await {
            Ok(0) | Err(_) => break,
            Ok(n) => {
                pending.extend_from_slice(&buf[..n]);
                while let Some(pos) = pending.iter().position(|&b| b == b'\n' || b == b'\r') {
                    let line_bytes: Vec<u8> = pending.drain(..pos).collect();
                    pending.drain(..1);
                    if !line_bytes.is_empty() {
                        let line = String::from_utf8_lossy(&line_bytes).into_owned();
                        let _ = tx.send(line);
                    }
                }
            }
        }
    }
    if !pending.is_empty() {
        let _ = tx.send(String::from_utf8_lossy(&pending).into_owned());
    }
}

fn build_arguments(app: &AppHandle, req: &DownloadRequest) -> Vec<String> {
    let mut args: Vec<String> = vec![
        "--ignore-config".into(),
        "--no-playlist".into(),
        "--newline".into(),
        "--no-colors".into(),
        "--no-mtime".into(),
        "--no-overwrites".into(),
        "--retries".into(),
        "10".into(),
        "--fragment-retries".into(),
        "10".into(),
        "--concurrent-fragments".into(),
        "4".into(),
        "--trim-filenames".into(),
        "180".into(),
        "--progress-template".into(),
        "download:PGP|%(progress.status)s|%(progress.downloaded_bytes)s|%(progress.total_bytes)s|%(progress.total_bytes_estimate)s|%(progress.speed)s|%(progress.eta)s".into(),
    ];

    if let Some(deno) = find_tool(app, "deno") {
        args.push("--js-runtimes".into());
        args.push(format!("deno:{}", deno.to_string_lossy()));
    }
    if let Some(ff) = find_ffmpeg_dir(app) {
        args.push("--ffmpeg-location".into());
        args.push(ff.to_string_lossy().into_owned());
    }
    args.extend(build_cookie_args(&req.cookies));

    match req.mode.as_str() {
        "audio" => {
            args.extend([
                "-f".into(),
                "bestaudio/best".into(),
                "-x".into(),
                "--audio-format".into(),
                "mp3".into(),
                "--audio-quality".into(),
                req.audio_quality.clone(),
            ]);
        }
        "subtitles" => {
            let lang = req.subtitle_language.as_deref().unwrap_or("en");
            args.extend([
                "--skip-download".into(),
                "--write-subs".into(),
                "--write-auto-subs".into(),
                "--sub-langs".into(),
                lang.into(),
                "--convert-subs".into(),
                "srt".into(),
            ]);
        }
        _ => {
            let max_h: Option<u32> = match req.video_quality.as_str() {
                "2160p" => Some(2160),
                "1440p" => Some(1440),
                "1080p" => Some(1080),
                "720p" => Some(720),
                "480p" => Some(480),
                "360p" => Some(360),
                _ => None,
            };

            if let Some(h) = max_h {
                if req.format_preference == "highestQuality" {
                    args.extend([
                        "-f".into(),
                        format!("bv*[height<={h}]+ba/b[height<={h}]/b"),
                        "--merge-output-format".into(),
                        if h > 1080 { "mkv".into() } else { "mp4".into() },
                    ]);
                } else {
                    args.extend([
                        "-f".into(),
                        format!("bv*[vcodec^=avc1][height<={h}]+ba[ext=m4a]/bv*[height<={h}]+ba/b[height<={h}]/b"),
                        "--merge-output-format".into(),
                        "mp4".into(),
                    ]);
                }
            } else if req.format_preference == "highestQuality" {
                args.extend([
                    "-f".into(),
                    "bv*+ba/b".into(),
                    "--merge-output-format".into(),
                    "mkv".into(),
                ]);
            } else {
                args.extend([
                    "-f".into(),
                    "bv*[vcodec^=avc1]+ba[ext=m4a]/b[ext=mp4]/bv*+ba/b".into(),
                    "--merge-output-format".into(),
                    "mp4".into(),
                ]);
            }

            if let Some(lang) = &req.subtitle_language {
                args.extend([
                    "--write-subs".into(),
                    "--write-auto-subs".into(),
                    "--sub-langs".into(),
                    lang.clone(),
                    "--convert-subs".into(),
                    "srt".into(),
                ]);
            }
        }
    }

    let safe_dir = req.directory.replace('%', "%%");
    let safe_prefix = req.file_prefix.replace('%', "%%");
    let sep = if safe_dir.ends_with('/') || safe_dir.ends_with('\\') {
        ""
    } else {
        "/"
    };
    args.push("-o".into());
    args.push(format!("{safe_dir}{sep}{safe_prefix}%(title)s.%(ext)s"));
    args.push(req.entry.url.clone());
    args
}

fn extract_path(line: &str, mode: &str) -> Option<String> {
    if line.starts_with("[Merger] Merging formats into \"") {
        if let (Some(first), Some(last)) = (line.find('"'), line.rfind('"')) {
            if first < last {
                return Some(line[first + 1..last].to_string());
            }
        }
    }
    if mode == "subtitles" {
        if let Some(p) = line.strip_prefix("[info] Writing video subtitles to: ") {
            return Some(p.trim().to_string());
        }
    }
    for prefix in ["[ExtractAudio] Destination: ", "[download] Destination: "] {
        if let Some(path) = line.strip_prefix(prefix) {
            if mode != "subtitles" && (path.ends_with(".vtt") || path.ends_with(".srt")) {
                return None;
            }
            return Some(path.to_string());
        }
    }
    let suffix = " has already been downloaded";
    if let Some(rest) = line.strip_prefix("[download] ") {
        if let Some(path) = rest.strip_suffix(suffix) {
            return Some(path.to_string());
        }
    }
    None
}

fn format_speed(bps: f64) -> String {
    if bps >= 1_000_000_000.0 {
        format!("{:.2} GB/s", bps / 1_000_000_000.0)
    } else if bps >= 1_000_000.0 {
        format!("{:.1} MB/s", bps / 1_000_000.0)
    } else if bps >= 1_000.0 {
        format!("{:.0} KB/s", bps / 1_000.0)
    } else {
        format!("{:.0} B/s", bps)
    }
}

fn format_eta(seconds: i64) -> String {
    let s = seconds.max(0);
    let m = s / 60;
    let sec = s % 60;
    if m >= 60 {
        format!("{}:{:02}:{:02} left", m / 60, m % 60, sec)
    } else {
        format!("{}:{:02} left", m, sec)
    }
}
