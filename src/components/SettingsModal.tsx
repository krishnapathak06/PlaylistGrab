import React, { useEffect, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import {
  Cloud,
  Cpu,
  Folder,
  Info,
  Play,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  AUDIO_QUALITIES,
  AppSettings,
  AudioQuality,
  CookieSourceType,
  GoogleDriveAccount,
  SUPPORTED_BROWSERS,
  SettingsTab,
  ToolStatus,
  VIDEO_QUALITIES,
  VideoFormatPref,
  VideoQuality,
} from "../types";
import { friendlyCloudPath } from "../utils/parsers";

interface SettingsModalProps {
  initialTab: SettingsTab;
  settings: AppSettings;
  toolStatus: ToolStatus;
  isUpdatingTools: boolean;
  updateStatusText: string;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onUpdateYTDLP: () => void;
  onResetYTDLP: () => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  initialTab,
  settings,
  toolStatus,
  isUpdatingTools,
  updateStatusText,
  onUpdateSettings,
  onUpdateYTDLP,
  onResetYTDLP,
  onClose,
}) => {
  const [tab, setTab] = useState<SettingsTab>(initialTab);
  const [driveAccounts, setDriveAccounts] = useState<GoogleDriveAccount[]>([]);
  const [manualSaved, setManualSaved] = useState(false);

  useEffect(() => {
    invoke<GoogleDriveAccount[]>("detect_gdrive_accounts")
      .then(setDriveAccounts)
      .catch(() => setDriveAccounts([]));
  }, []);

  const chooseFolder = async (defaultPath?: string) => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: defaultPath || undefined,
    });
    return typeof selected === "string" ? selected : null;
  };

  const chooseCookieFile = async () => {
    const selected = await openDialog({
      directory: false,
      multiple: false,
      filters: [{ name: "Cookies", extensions: ["txt", "cookies"] }],
    });
    if (typeof selected === "string") {
      onUpdateSettings({
        cookies: { ...settings.cookies, filePath: selected },
      });
    }
  };

  const isMac = toolStatus.platform === "macos";

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "14px 18px 8px",
          }}
        >
          <span style={{ fontSize: 16, fontWeight: 700 }}>Settings</span>
          <button
            onClick={onClose}
            style={{
              border: "none",
              background: "transparent",
              cursor: "pointer",
              color: "var(--text-secondary)",
              display: "flex",
            }}
          >
            <X size={18} />
          </button>
        </div>

        <div style={{ padding: "0 18px 12px" }}>
          <div className="segmented" style={{ width: "100%", display: "grid", gridTemplateColumns: "repeat(4, 1fr)" }}>
            <button className={`seg-btn ${tab === "general" ? "active" : ""}`} style={{ justifyContent: "center" }} onClick={() => setTab("general")}>
              <SlidersHorizontal size={12} />
              <span>General</span>
            </button>
            <button className={`seg-btn ${tab === "cookies" ? "active" : ""}`} style={{ justifyContent: "center" }} onClick={() => setTab("cookies")}>
              <ShieldCheck size={12} />
              <span>Cookies &amp; Auth</span>
            </button>
            <button className={`seg-btn ${tab === "engine" ? "active" : ""}`} style={{ justifyContent: "center" }} onClick={() => setTab("engine")}>
              <Cpu size={12} />
              <span>Engine</span>
            </button>
            <button className={`seg-btn ${tab === "about" ? "active" : ""}`} style={{ justifyContent: "center" }} onClick={() => setTab("about")}>
              <Info size={12} />
              <span>About</span>
            </button>
          </div>
        </div>

        <div style={{ borderTop: "1px solid var(--border)", padding: 18, overflowY: "auto", flex: 1, display: "flex", flexDirection: "column", gap: 16 }}>
          {tab === "general" && (
            <>
              <div style={{ opacity: settings.saveToGoogleDrive ? 0.5 : 1 }}>
                <div style={{ fontWeight: 600, marginBottom: 6 }}>Default Download Location</div>
                <div className="select-pill" style={{ width: "100%", justifyContent: "space-between", padding: "8px 10px" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
                    <Folder size={14} style={{ color: "var(--accent-blue)", flexShrink: 0 }} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text-secondary)" }}>
                      {settings.downloadFolder}
                    </span>
                  </div>
                  <button
                    className="pill-btn"
                    onClick={async () => {
                      const chosen = await chooseFolder(settings.downloadFolder);
                      if (chosen) onUpdateSettings({ downloadFolder: chosen });
                    }}
                  >
                    Choose Folder…
                  </button>
                </div>
              </div>

              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: "var(--bg-card)",
                  border: "1px solid var(--border)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 8,
                }}
              >
                <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
                    <Cloud size={15} style={{ color: "var(--green)" }} />
                    <span>Google Drive Destination</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={settings.saveToGoogleDrive}
                    onChange={(e) => onUpdateSettings({ saveToGoogleDrive: e.target.checked })}
                    style={{ width: 16, height: 16, cursor: "pointer" }}
                  />
                </div>
                <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                  When enabled, downloads are saved directly into a chosen folder inside Google Drive instead of your local Downloads folder. Each playlist still gets its own subfolder.
                </div>

                {settings.saveToGoogleDrive && (
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 8,
                      background: "var(--bg-input)",
                      border: "1px solid rgba(22, 163, 74, 0.3)",
                      display: "flex",
                      flexDirection: "column",
                      gap: 8,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span
                        style={{
                          fontSize: 12,
                          color: settings.googleDriveFolder ? "var(--text)" : "var(--amber)",
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {settings.googleDriveFolder
                          ? friendlyCloudPath(settings.googleDriveFolder)
                          : "No Google Drive folder selected"}
                      </span>
                      <button
                        className="pill-btn"
                        onClick={async () => {
                          const start =
                            settings.googleDriveFolder ||
                            driveAccounts[0]?.preferredStartPath ||
                            undefined;
                          const chosen = await chooseFolder(start);
                          if (chosen) onUpdateSettings({ googleDriveFolder: chosen });
                        }}
                      >
                        Choose Drive Folder…
                      </button>
                    </div>

                    {driveAccounts.length > 0 && (
                      <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                        <span style={{ fontSize: 10, color: "var(--text-secondary)" }}>Detected:</span>
                        {driveAccounts.map((acc) => (
                          <button
                            key={acc.rootPath}
                            className="pill-btn"
                            style={{ fontSize: 10, padding: "3px 7px" }}
                            onClick={async () => {
                              const chosen = await chooseFolder(acc.preferredStartPath);
                              if (chosen) onUpdateSettings({ googleDriveFolder: chosen });
                            }}
                          >
                            {acc.email}
                          </button>
                        ))}
                      </div>
                    )}

                    {isMac && (
                      <label style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 11, cursor: "pointer", paddingTop: 4, borderTop: "1px solid var(--border)" }}>
                        <input
                          type="checkbox"
                          checked={settings.evictLocalAfterDriveUpload}
                          onChange={(e) => onUpdateSettings({ evictLocalAfterDriveUpload: e.target.checked })}
                          style={{ marginTop: 2 }}
                        />
                        <span>
                          <strong>Free local disk space after Drive upload (0 KB)</strong>
                          <br />
                          <span style={{ color: "var(--text-secondary)", fontSize: 10 }}>
                            Evicts each individual video from local disk as soon as Google Drive finishes uploading it (Stream mode).
                          </span>
                        </span>
                      </label>
                    )}
                  </div>
                )}
              </div>

              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
                <div>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Concurrent Downloads</div>
                  <div className="select-pill" style={{ width: "100%", justifyContent: "space-between", padding: "6px 10px" }}>
                    <span>{settings.maxParallel} parallel</span>
                    <input
                      type="range"
                      min={1}
                      max={8}
                      value={settings.maxParallel}
                      onChange={(e) => onUpdateSettings({ maxParallel: Number(e.target.value) })}
                    />
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Preferred Video Format</div>
                  <div className="select-pill" style={{ width: "100%", padding: "6px 10px" }}>
                    <select
                      style={{ width: "100%" }}
                      value={settings.videoFormat}
                      onChange={(e) => onUpdateSettings({ videoFormat: e.target.value as VideoFormatPref })}
                    >
                      <option value="compatibleMP4">Most compatible (MP4, up to 1080p)</option>
                      <option value="highestQuality">Highest quality (MKV, up to 4K+)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Default Video Quality</div>
                  <div className="select-pill" style={{ width: "100%", padding: "6px 10px" }}>
                    <select
                      style={{ width: "100%" }}
                      value={settings.videoQuality}
                      onChange={(e) => onUpdateSettings({ videoQuality: e.target.value as VideoQuality })}
                    >
                      {VIDEO_QUALITIES.map((q) => (
                        <option key={q.value} value={q.value}>
                          {q.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <div style={{ fontWeight: 600, marginBottom: 6 }}>Default Audio Quality</div>
                  <div className="select-pill" style={{ width: "100%", padding: "6px 10px" }}>
                    <select
                      style={{ width: "100%" }}
                      value={settings.audioQuality}
                      onChange={(e) => onUpdateSettings({ audioQuality: e.target.value as AudioQuality })}
                    >
                      {AUDIO_QUALITIES.map((q) => (
                        <option key={q.value} value={q.value}>
                          {q.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === "cookies" && (
            <>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: 12,
                  borderRadius: 10,
                  background: "var(--bg-card)",
                  border: "1px solid var(--border)",
                }}
              >
                <ShieldCheck size={22} style={{ color: "var(--accent)", flexShrink: 0 }} />
                <div>
                  <div style={{ fontWeight: 700 }}>YouTube Bot &amp; Sign-in Protection</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                    Fixes the &lsquo;Sign in to confirm you&rsquo;re not a bot&rsquo; error by passing your YouTube session.
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                <div style={{ fontWeight: 600 }}>Authentication Method</div>
                {(
                  [
                    { value: "None", label: "Disabled (Anonymous)" },
                    { value: "Browser", label: "Use Browser Cookies (Recommended)" },
                    { value: "File", label: "Import cookies.txt File" },
                    { value: "Text", label: "Paste Raw Cookies" },
                  ] as { value: CookieSourceType; label: string }[]
                ).map((opt) => (
                  <label key={opt.value} style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                    <input
                      type="radio"
                      name="cookieSource"
                      checked={settings.cookies.source === opt.value}
                      onChange={() =>
                        onUpdateSettings({ cookies: { ...settings.cookies, source: opt.value } })
                      }
                    />
                    <span>{opt.label}</span>
                  </label>
                ))}
              </div>

              {settings.cookies.source === "Browser" && (
                <div style={{ padding: 12, borderRadius: 8, background: "var(--bg-card)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontWeight: 500 }}>Select Web Browser:</div>
                  <div className="select-pill" style={{ width: 220, padding: "6px 10px" }}>
                    <select
                      style={{ width: "100%" }}
                      value={settings.cookies.browser}
                      onChange={(e) =>
                        onUpdateSettings({ cookies: { ...settings.cookies, browser: e.target.value } })
                      }
                    >
                      {SUPPORTED_BROWSERS.filter((b) => isMac || b.value !== "safari").map((b) => (
                        <option key={b.value} value={b.value}>
                          {b.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                    Make sure you are logged into YouTube in this browser. (Note: On Windows, Chrome/Edge may need to be closed or use cookies.txt if DPAPI locks cookies.)
                  </div>
                </div>
              )}

              {settings.cookies.source === "File" && (
                <div style={{ padding: 12, borderRadius: 8, background: "var(--bg-card)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ fontWeight: 500 }}>Select Netscape cookies.txt file:</div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontSize: 12, color: settings.cookies.filePath ? "var(--text)" : "var(--text-secondary)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {settings.cookies.filePath || "No file selected"}
                    </span>
                    <button className="pill-btn" onClick={chooseCookieFile}>
                      Browse…
                    </button>
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                    Export cookies using extensions like &lsquo;Get cookies.txt LOCALLY&rsquo;.
                  </div>
                </div>
              )}

              {settings.cookies.source === "Text" && (
                <div style={{ padding: 12, borderRadius: 8, background: "var(--bg-card)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
                  <div style={{ display: "flex", justifyContent: "space-between" }}>
                    <span style={{ fontWeight: 500 }}>Paste Netscape / Raw Cookies:</span>
                    {manualSaved && <span style={{ color: "var(--green)", fontWeight: 600, fontSize: 11 }}>Saved!</span>}
                  </div>
                  <textarea
                    className="mono"
                    rows={6}
                    value={settings.cookies.manualText}
                    onChange={(e) =>
                      onUpdateSettings({ cookies: { ...settings.cookies, manualText: e.target.value } })
                    }
                    style={{
                      width: "100%",
                      padding: 8,
                      fontSize: 11,
                      borderRadius: 6,
                      border: "1px solid var(--border)",
                      background: "var(--bg-input)",
                      resize: "vertical",
                    }}
                  />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button
                      className="pill-btn"
                      onClick={() => {
                        setManualSaved(true);
                        setTimeout(() => setManualSaved(false), 2000);
                      }}
                    >
                      Save Cookies
                    </button>
                    {settings.cookies.manualText && (
                      <button
                        className="pill-btn"
                        onClick={() =>
                          onUpdateSettings({ cookies: { ...settings.cookies, manualText: "" } })
                        }
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          {tab === "engine" && (
            <>
              <div style={{ padding: 12, borderRadius: 8, background: "var(--bg-card)", border: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontWeight: 600, marginBottom: 4 }}>Core Tools Status</div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>yt-dlp</span>
                  <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>{toolStatus.ytdlpVersion}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>ffmpeg &amp; ffprobe</span>
                  <span className="mono" style={{ fontSize: 11, color: toolStatus.hasFfmpeg ? "var(--green)" : "var(--amber)" }}>
                    {toolStatus.hasFfmpeg ? "Found" : "Missing"}
                  </span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between" }}>
                  <span>Deno JS Engine</span>
                  <span className="mono" style={{ fontSize: 11, color: toolStatus.hasDeno ? "var(--green)" : "var(--amber)" }}>
                    {toolStatus.hasDeno ? "Found" : "Missing"}
                  </span>
                </div>
              </div>

              <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={settings.autoUpdateYTDLP}
                  onChange={(e) => onUpdateSettings({ autoUpdateYTDLP: e.target.checked })}
                />
                <span>Automatically check for yt-dlp updates on launch</span>
              </label>

              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <button className="pill-btn" onClick={onUpdateYTDLP} disabled={isUpdatingTools}>
                  Check for Updates Now
                </button>
                <button className="pill-btn" onClick={onResetYTDLP} disabled={isUpdatingTools}>
                  Reset to Bundled Version
                </button>
                {isUpdatingTools && <div className="spinner" />}
              </div>

              {updateStatusText && (
                <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>{updateStatusText}</div>
              )}
            </>
          )}

          {tab === "about" && (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "16px 0", textAlign: "center" }}>
              <div className="brand-icon" style={{ width: 56, height: 56, borderRadius: 14 }}>
                <Play size={26} fill="currentColor" />
              </div>
              <div>
                <div style={{ fontSize: 18, fontWeight: 700 }}>PlaylistGrab</div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                  Cross-Platform YouTube, Playlist, Audio &amp; Subtitle Downloader
                </div>
              </div>
              <p style={{ fontSize: 11, color: "var(--text-secondary)", maxWidth: 420 }}>
                PlaylistGrab is free and open-source software (MIT License) powered by Tauri, yt-dlp, Deno, and ffmpeg. Only download content you own or have permission to save.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
