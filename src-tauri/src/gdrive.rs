#[cfg(target_os = "macos")]
use std::fs;
use std::path::{Path, PathBuf};
use tokio::time::{sleep, Duration};

use crate::models::GoogleDriveAccount;

#[cfg(target_os = "macos")]
extern "C" {
    fn pg_check_ubiquitous_uploaded(path: *const std::os::raw::c_char) -> i32;
    fn pg_evict_ubiquitous_item(path: *const std::os::raw::c_char) -> i32;
}

pub fn cloud_storage_root() -> Option<PathBuf> {
    #[cfg(target_os = "macos")]
    {
        dirs::home_dir().map(|h| h.join("Library").join("CloudStorage"))
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

pub fn detect_google_drive_accounts() -> Vec<GoogleDriveAccount> {
    let mut accounts = Vec::new();

    #[cfg(target_os = "macos")]
    {
        if let Some(root) = cloud_storage_root() {
            if let Ok(entries) = fs::read_dir(&root) {
                for entry in entries.flatten() {
                    let name = entry.file_name().to_string_lossy().into_owned();
                    if let Some(email) = name.strip_prefix("GoogleDrive-") {
                        let path = entry.path();
                        let my_drive = path.join("My Drive");
                        let preferred = if my_drive.exists() {
                            my_drive
                        } else {
                            path.clone()
                        };
                        accounts.push(GoogleDriveAccount {
                            email: if email.is_empty() {
                                name.clone()
                            } else {
                                email.to_string()
                            },
                            root_path: path.to_string_lossy().into_owned(),
                            preferred_start_path: preferred.to_string_lossy().into_owned(),
                        });
                    }
                }
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        // Google Drive for Desktop on Windows typically mounts as G:\My Drive (or any drive letter D..Z)
        for letter in b'D'..=b'Z' {
            let drive = format!("{}:\\", letter as char);
            let my_drive = PathBuf::from(&drive).join("My Drive");
            if my_drive.exists() {
                accounts.push(GoogleDriveAccount {
                    email: format!("Google Drive ({}:)", letter as char),
                    root_path: drive,
                    preferred_start_path: my_drive.to_string_lossy().into_owned(),
                });
            }
        }
        if let Some(home) = dirs::home_dir() {
            let legacy = home.join("Google Drive");
            if legacy.exists() {
                accounts.push(GoogleDriveAccount {
                    email: "Google Drive (Home)".into(),
                    root_path: legacy.to_string_lossy().into_owned(),
                    preferred_start_path: legacy.to_string_lossy().into_owned(),
                });
            }
        }
    }

    accounts.sort_by(|a, b| a.email.to_lowercase().cmp(&b.email.to_lowercase()));
    accounts
}

pub fn is_cloud_storage_path(path: &str) -> bool {
    #[cfg(target_os = "macos")]
    {
        if let Some(root) = cloud_storage_root() {
            return path.starts_with(&format!("{}/", root.to_string_lossy()));
        }
    }
    let _ = path;
    false
}

pub enum EvictionResult {
    Evicted,
    NotCloudItem,
    TimedOut,
    Failed,
}

pub async fn wait_for_upload_and_evict(file_path: &str) -> EvictionResult {
    #[cfg(target_os = "macos")]
    {
        use std::ffi::CString;

        if !is_cloud_storage_path(file_path) || !Path::new(file_path).exists() {
            return EvictionResult::NotCloudItem;
        }

        let Ok(c_path) = CString::new(file_path) else {
            return EvictionResult::Failed;
        };

        let mut non_ubiq = 0;
        for _ in 0..900 {
            let status = unsafe { pg_check_ubiquitous_uploaded(c_path.as_ptr()) };
            if status == -1 {
                non_ubiq += 1;
                if non_ubiq > 10 {
                    return EvictionResult::NotCloudItem;
                }
            } else if status == 1 {
                let res = unsafe { pg_evict_ubiquitous_item(c_path.as_ptr()) };
                if res == 0 {
                    evict_matching_subtitles(Path::new(file_path));
                    return EvictionResult::Evicted;
                } else {
                    return EvictionResult::Failed;
                }
            }
            sleep(Duration::from_secs(2)).await;
        }
        return EvictionResult::TimedOut;
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (file_path, sleep, Duration::from_secs(0), Path::new(""));
        EvictionResult::NotCloudItem
    }
}

#[cfg(target_os = "macos")]
fn evict_matching_subtitles(video_path: &Path) {
    use std::ffi::CString;

    let Some(dir) = video_path.parent() else {
        return;
    };
    let Some(base) = video_path.file_stem().and_then(|s| s.to_str()) else {
        return;
    };

    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };

    for item in entries.flatten() {
        let p = item.path();
        let Some(ext) = p.extension().and_then(|e| e.to_str()) else {
            continue;
        };
        let lower_ext = ext.to_lowercase();
        if lower_ext != "srt" && lower_ext != "vtt" {
            continue;
        }
        let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("");
        if stem == base || stem.starts_with(&format!("{base}.")) {
            if let Ok(c_sub) = CString::new(p.to_string_lossy().as_ref()) {
                unsafe {
                    if pg_check_ubiquitous_uploaded(c_sub.as_ptr()) == 1 {
                        let _ = pg_evict_ubiquitous_item(c_sub.as_ptr());
                    }
                }
            }
        }
    }
}
