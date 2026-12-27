import React, { useMemo, useState } from "react";
import {
  ArrowDownCircle,
  CheckCircle2,
  Clock,
  Film,
  FolderOpen,
  Plus,
  RotateCw,
  ShieldAlert,
  Trash2,
  AudioWaveform,
  X,
  XCircle,
  Captions,
  AlertTriangle,
} from "lucide-react";
import { DownloadJob, SettingsTab } from "../types";
import { isBotOrAuthError } from "../utils/parsers";

type JobFilter = "All" | "Active" | "Completed" | "Failed";

interface DownloadsViewProps {
  jobs: DownloadJob[];
  activeBaseFolder: string;
  onCancel: (id: string) => void;
  onRetry: (id: string) => void;
  onRetryAllFailed: () => void;
  onClearFinished: () => void;
  onOpenFolder: (path: string) => void;
  onRevealFile: (filePath: string, fallbackDir: string) => void;
  onOpenSettings: (tab: SettingsTab) => void;
  onGoToNew: () => void;
}

export const DownloadsView: React.FC<DownloadsViewProps> = ({
  jobs,
  activeBaseFolder,
  onCancel,
  onRetry,
  onRetryAllFailed,
  onClearFinished,
  onOpenFolder,
  onRevealFile,
  onOpenSettings,
  onGoToNew,
}) => {
  const [filter, setFilter] = useState<JobFilter>("All");

  const counts = useMemo(
    () => ({
      All: jobs.length,
      Active: jobs.filter((j) => j.state === "running" || j.state === "processing" || j.state === "queued").length,
      Completed: jobs.filter((j) => j.state === "done").length,
      Failed: jobs.filter((j) => j.state === "failed" || j.state === "cancelled").length,
    }),
    [jobs]
  );

  const filtered = useMemo(() => {
    switch (filter) {
      case "Active":
        return jobs.filter((j) => j.state === "running" || j.state === "processing" || j.state === "queued");
      case "Completed":
        return jobs.filter((j) => j.state === "done");
      case "Failed":
        return jobs.filter((j) => j.state === "failed" || j.state === "cancelled");
      default:
        return jobs;
    }
  }, [jobs, filter]);

  const failedCount = jobs.filter((j) => j.state === "failed").length;
  const hasFinished = jobs.some((j) => j.state === "done" || j.state === "failed" || j.state === "cancelled");
  const hasBotFailure = jobs.some((j) => j.state === "failed" && isBotOrAuthError(j.errorText ?? ""));

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="topbar-title">
        <span>Downloads</span>
        <div style={{ display: "flex", gap: 8 }}>
          {failedCount > 0 && (
            <button className="pill-btn" onClick={onRetryAllFailed}>
              <RotateCw size={12} />
              <span>Retry Failed ({failedCount})</span>
            </button>
          )}
          <button className="pill-btn" onClick={() => onOpenFolder(activeBaseFolder)}>
            <FolderOpen size={12} />
            <span>Open Folder</span>
          </button>
          <button className="pill-btn" onClick={onClearFinished} disabled={!hasFinished}>
            <Trash2 size={12} />
            <span>Clear Finished</span>
          </button>
        </div>
      </div>

      {jobs.length === 0 ? (
        <div className="center-state">
          <div
            className="hero-circle"
            style={{ background: "rgba(46, 128, 255, 0.12)", color: "var(--accent-blue)" }}
          >
            <ArrowDownCircle size={36} />
          </div>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>No Downloads in Queue</h2>
            <p style={{ color: "var(--text-secondary)", maxWidth: 380 }}>
              Videos, playlists, audio, and subtitles you download will appear here with live speed and progress.
            </p>
          </div>
          <button className="primary-btn" onClick={onGoToNew}>
            <Plus size={14} />
            <span>Start a New Download</span>
          </button>
        </div>
      ) : (
        <>
          <div className="sub-header">
            <div className="segmented">
              {(["All", "Active", "Completed", "Failed"] as JobFilter[]).map((f) => (
                <button
                  key={f}
                  className={`seg-btn ${filter === f ? "active" : ""}`}
                  onClick={() => setFilter(f)}
                >
                  {f} ({counts[f]})
                </button>
              ))}
            </div>
            {counts.Active > 0 && (
              <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "var(--text-secondary)" }}>
                <div className="spinner" style={{ width: 12, height: 12 }} />
                <span>{counts.Active} active</span>
              </div>
            )}
          </div>

          <div className="scroll-content">
            {hasBotFailure && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: 12,
                  borderRadius: 10,
                  background: "rgba(217, 119, 6, 0.1)",
                  border: "1px solid rgba(217, 119, 6, 0.3)",
                  marginBottom: 12,
                }}
              >
                <ShieldAlert size={20} style={{ color: "var(--amber)", flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>YouTube Bot Verification Blocked Download</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                    Select your browser or import cookies.txt in Settings → Cookies &amp; Auth.
                  </div>
                </div>
                <button
                  className="pill-btn"
                  style={{ background: "var(--amber)", color: "#fff", border: "none" }}
                  onClick={() => onOpenSettings("cookies")}
                >
                  Open Cookie Settings
                </button>
                <button className="pill-btn" onClick={onRetryAllFailed}>
                  <RotateCw size={11} />
                  <span>Retry</span>
                </button>
              </div>
            )}

            {!hasBotFailure && failedCount > 0 && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 12,
                  padding: 12,
                  borderRadius: 10,
                  background: "rgba(220, 38, 38, 0.08)",
                  border: "1px solid rgba(220, 38, 38, 0.25)",
                  marginBottom: 12,
                }}
              >
                <AlertTriangle size={18} style={{ color: "var(--red)", flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>
                    {failedCount} download{failedCount === 1 ? "" : "s"} failed
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                    Click Retry Failed to resume downloads.
                  </div>
                </div>
                <button
                  className="pill-btn"
                  style={{ background: "var(--red)", color: "#fff", border: "none" }}
                  onClick={onRetryAllFailed}
                >
                  <RotateCw size={11} />
                  <span>Retry Failed</span>
                </button>
              </div>
            )}

            {filtered.map((job) => {
              const badgeColor =
                job.mode === "audio"
                  ? "var(--accent)"
                  : job.mode === "subtitles"
                  ? "var(--accent-teal)"
                  : "var(--accent-blue)";
              const badgeLabel =
                job.mode === "audio"
                  ? job.audioQuality === "0"
                    ? "320k"
                    : `${job.audioQuality}k`
                  : job.mode === "subtitles"
                  ? "SRT"
                  : job.videoQuality === "best"
                  ? "Best"
                  : job.videoQuality;

              const progressColor =
                job.state === "done"
                  ? "var(--green)"
                  : job.state === "failed"
                  ? "var(--red)"
                  : "var(--accent-blue)";

              return (
                <div key={job.id} className="job-card">
                  <div
                    style={{
                      width: 38,
                      height: 38,
                      borderRadius: 8,
                      background: "rgba(128, 128, 128, 0.1)",
                      display: "flex",
                      flexDirection: "column",
                      alignItems: "center",
                      justifyContent: "center",
                      color: badgeColor,
                      flexShrink: 0,
                    }}
                  >
                    {job.mode === "audio" ? (
                      <AudioWaveform size={14} />
                    ) : job.mode === "subtitles" ? (
                      <Captions size={14} />
                    ) : (
                      <Film size={14} />
                    )}
                    <span className="mono" style={{ fontSize: 8, fontWeight: 700 }}>
                      {badgeLabel}
                    </span>
                  </div>

                  <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 6 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                      <span
                        style={{
                          fontWeight: 600,
                          overflow: "hidden",
                          textOverflow: "ellipsis",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {job.entry.title}
                      </span>

                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 600,
                          padding: "2px 7px",
                          borderRadius: 999,
                          background: "rgba(128, 128, 128, 0.1)",
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                          flexShrink: 0,
                          color:
                            job.state === "done"
                              ? "var(--green)"
                              : job.state === "failed"
                              ? "var(--red)"
                              : job.state === "running" || job.state === "processing"
                              ? "var(--accent-blue)"
                              : "var(--text-secondary)",
                        }}
                      >
                        {job.state === "done" && <CheckCircle2 size={11} />}
                        {job.state === "failed" && <AlertTriangle size={11} />}
                        {job.state === "queued" && <Clock size={11} />}
                        {job.state === "cancelled" && <XCircle size={11} />}
                        {(job.state === "running" || job.state === "processing") && (
                          <div className="spinner" style={{ width: 9, height: 9 }} />
                        )}
                        {job.state === "running"
                          ? `${Math.round(job.progress * 100)}%`
                          : job.state === "processing"
                          ? "Processing"
                          : job.state === "done"
                          ? "Done"
                          : job.state === "failed"
                          ? "Failed"
                          : job.state === "cancelled"
                          ? "Cancelled"
                          : "Queued"}
                      </span>
                    </div>

                    {(job.state === "running" || job.state === "processing" || job.state === "done") && (
                      <div className="progress-track">
                        <div
                          className="progress-fill"
                          style={{
                            width: `${Math.max(0, Math.min(100, job.progress * 100))}%`,
                            background: progressColor,
                          }}
                        />
                      </div>
                    )}

                    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 11, color: "var(--text-secondary)" }}>
                      <span
                        style={{
                          color:
                            job.state === "done"
                              ? "var(--green)"
                              : job.state === "failed"
                              ? "var(--red)"
                              : "var(--text-secondary)",
                        }}
                      >
                        {job.statusText}
                      </span>
                      {job.speedText && <span>• {job.speedText}</span>}
                    </div>

                    {job.errorText && (
                      <div
                        style={{
                          fontSize: 11,
                          color: "var(--red)",
                          padding: 7,
                          borderRadius: 6,
                          background: "rgba(220, 38, 38, 0.08)",
                          userSelect: "text",
                        }}
                      >
                        {job.errorText}
                      </div>
                    )}
                  </div>

                  {job.state === "queued" || job.state === "running" || job.state === "processing" ? (
                    <button
                      className="pill-btn"
                      style={{ borderRadius: "50%", width: 28, height: 28, justifyContent: "center", padding: 0 }}
                      onClick={() => onCancel(job.id)}
                      title="Cancel"
                    >
                      <X size={13} />
                    </button>
                  ) : job.state === "failed" || job.state === "cancelled" ? (
                    <button
                      className="pill-btn"
                      style={{
                        borderRadius: "50%",
                        width: 28,
                        height: 28,
                        justifyContent: "center",
                        padding: 0,
                        color: "var(--accent)",
                      }}
                      onClick={() => onRetry(job.id)}
                      title="Retry"
                    >
                      <RotateCw size={13} />
                    </button>
                  ) : (
                    <button
                      className="pill-btn"
                      style={{ borderRadius: "50%", width: 28, height: 28, justifyContent: "center", padding: 0 }}
                      onClick={() => onRevealFile(job.outputPath ?? "", job.directory)}
                      title="Reveal in folder"
                    >
                      <FolderOpen size={13} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
