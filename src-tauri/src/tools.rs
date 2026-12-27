use std::env;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use tauri::{AppHandle, Manager};
use tokio::process::Command;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
pub const CREATE_NO_WINDOW: u32 = 0x08000000;

pub fn configure_no_window(cmd: &mut Command) {
    #[cfg(target_os = "windows")]
    {
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let _ = cmd;
}

pub fn app_support_dir() -> PathBuf {
    let base = dirs::data_local_dir()
        .or_else(dirs::data_dir)
        .unwrap_or_else(env::temp_dir);
    base.join("PlaylistGrab")
}

pub fn installed_bin_dir() -> PathBuf {
    app_support_dir().join("bin")
}

pub fn bundled_bin_dir(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .resource_dir()
        .ok()
        .map(|p| p.join("resources").join("bin"))
        .filter(|p| p.exists())
        .or_else(|| {
            app.path()
                .resource_dir()
                .ok()
                .map(|p| p.join("bin"))
                .filter(|p| p.exists())
        })
}

fn exe_name(base: &str) -> String {
    if cfg!(target_os = "windows") {
        format!("{base}.exe")
    } else {
        base.to_string()
    }
}

fn is_executable(path: &Path) -> bool {
    path.is_file()
}

pub fn find_tool(app: &AppHandle, base_name: &str) -> Option<PathBuf> {
    let name = exe_name(base_name);
    let mut dirs_to_check: Vec<PathBuf> = Vec::new();

    if base_name == "yt-dlp" {
        dirs_to_check.push(installed_bin_dir());
    }
    if let Some(bundled) = bundled_bin_dir(app) {
        dirs_to_check.push(bundled);
    }

    if let Ok(path_env) = env::var("PATH") {
        for p in env::split_paths(&path_env) {
            dirs_to_check.push(p);
        }
    }

    #[cfg(target_os = "macos")]
    {
        dirs_to_check.push(PathBuf::from("/opt/homebrew/bin"));
        dirs_to_check.push(PathBuf::from("/usr/local/bin"));
    }

    for dir in dirs_to_check {
        let candidate = dir.join(&name);
        if is_executable(&candidate) {
            return Some(candidate);
        }
    }
    None
}

pub fn find_ffmpeg_dir(app: &AppHandle) -> Option<PathBuf> {
    let ff = exe_name("ffmpeg");
    let fp = exe_name("ffprobe");

    let mut dirs_to_check: Vec<PathBuf> = Vec::new();
    if let Some(bundled) = bundled_bin_dir(app) {
        dirs_to_check.push(bundled);
    }
    if let Ok(path_env) = env::var("PATH") {
        for p in env::split_paths(&path_env) {
            dirs_to_check.push(p);
        }
    }
    #[cfg(target_os = "macos")]
    {
        dirs_to_check.push(PathBuf::from("/opt/homebrew/bin"));
        dirs_to_check.push(PathBuf::from("/usr/local/bin"));
    }

    for dir in dirs_to_check {
        if is_executable(&dir.join(&ff)) && is_executable(&dir.join(&fp)) {
            return Some(dir);
        }
    }
    None
}

pub fn install_bundled_ytdlp_if_needed(app: &AppHandle) {
    let dest = installed_bin_dir().join(exe_name("yt-dlp"));
    if is_executable(&dest) {
        return;
    }
    let Some(bundled) = bundled_bin_dir(app) else {
        return;
    };
    let source = bundled.join(exe_name("yt-dlp"));
    if !is_executable(&source) {
        return;
    }

    let _ = fs::create_dir_all(installed_bin_dir());
    let temp = installed_bin_dir().join(exe_name("yt-dlp.copying"));
    let _ = fs::remove_file(&temp);
    if fs::copy(&source, &temp).is_ok() {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = fs::set_permissions(&temp, fs::Permissions::from_mode(0o755));
        }
        let _ = fs::remove_file(&dest);
        let _ = fs::rename(&temp, &dest);
    }
}

pub fn reset_installed_ytdlp(app: &AppHandle) {
    let dest = installed_bin_dir().join(exe_name("yt-dlp"));
    let _ = fs::remove_file(dest);
    install_bundled_ytdlp_if_needed(app);
}

pub fn build_process_path(app: &AppHandle) -> String {
    let mut parts: Vec<PathBuf> = Vec::new();
    if let Some(deno) = find_tool(app, "deno") {
        if let Some(parent) = deno.parent() {
            parts.push(parent.to_path_buf());
        }
    }
    if let Some(ff) = find_ffmpeg_dir(app) {
        parts.push(ff);
    }
    if let Ok(existing) = env::var("PATH") {
        for p in env::split_paths(&existing) {
            parts.push(p);
        }
    }
    #[cfg(target_os = "macos")]
    {
        parts.push(PathBuf::from("/opt/homebrew/bin"));
        parts.push(PathBuf::from("/usr/local/bin"));
    }
    env::join_paths(parts)
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_default()
}

pub async fn run_capture(app: &AppHandle, exe: &Path, args: &[String]) -> (i32, String, String) {
    let mut cmd = Command::new(exe);
    cmd.args(args)
        .env("PATH", build_process_path(app))
        .env("PYTHONIOENCODING", "utf-8")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    #[cfg(target_os = "macos")]
    cmd.env("LC_ALL", "en_US.UTF-8");

    configure_no_window(&mut cmd);

    match cmd.output().await {
        Ok(out) => (
            out.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&out.stdout).into_owned(),
            String::from_utf8_lossy(&out.stderr).into_owned(),
        ),
        Err(e) => (
            -1,
            String::new(),
            format!("Could not start {}: {}", exe.display(), e),
        ),
    }
}
