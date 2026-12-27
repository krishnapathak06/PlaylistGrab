import React from "react";
import {
  Play,
  PlusCircle,
  ArrowDownCircle,
  Settings,
  ShieldCheck,
  ShieldAlert,
  ChevronRight,
  AlertCircle,
} from "lucide-react";
import { CookieConfig, SettingsTab, SidebarSection, ToolStatus } from "../types";

interface SidebarProps {
  section: SidebarSection;
  onSelectSection: (s: SidebarSection) => void;
  activeCount: number;
  hasFailedJobs: boolean;
  cookies: CookieConfig;
  toolStatus: ToolStatus;
  isUpdatingTools: boolean;
  onOpenSettings: (tab: SettingsTab) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  section,
  onSelectSection,
  activeCount,
  hasFailedJobs,
  cookies,
  toolStatus,
  isUpdatingTools,
  onOpenSettings,
}) => {
  const cookieConfigured =
    cookies.source === "Browser" ||
    (cookies.source === "File" && cookies.filePath.trim().length > 0) ||
    (cookies.source === "Text" && cookies.manualText.trim().length > 0);

  const cookieSummary = (() => {
    if (cookies.source === "None") return "Cookies Off";
    if (cookies.source === "Browser") return `${cookies.browser} Cookies`;
    if (cookies.source === "File") {
      if (!cookies.filePath) return "No File Selected";
      const parts = cookies.filePath.split(/[/\\]/);
      return parts[parts.length - 1] || "cookies.txt";
    }
    return cookies.manualText.trim() ? "Custom Cookies" : "No Cookies Pasted";
  })();

  const engineOk =
    toolStatus.ytdlpVersion !== "error" &&
    toolStatus.ytdlpVersion !== "not found" &&
    toolStatus.ytdlpVersion !== "checking…";

  return (
    <aside className="sidebar">
      <div className="brand-header">
        <div className="brand-icon">
          <Play size={15} fill="currentColor" />
        </div>
        <div>
          <div className="brand-title">PlaylistGrab</div>
          <div className="brand-sub">Cross-Platform Downloader</div>
        </div>
      </div>

      <div className="nav-list">
        <button
          className={`nav-btn ${section === "new" ? "active" : ""}`}
          onClick={() => onSelectSection("new")}
        >
          <PlusCircle
            size={16}
            style={{ color: section === "new" ? "var(--accent)" : "var(--text-secondary)" }}
          />
          <span>New Download</span>
        </button>

        <button
          className={`nav-btn ${section === "downloads" ? "active" : ""}`}
          onClick={() => onSelectSection("downloads")}
        >
          <ArrowDownCircle
            size={16}
            style={{ color: section === "downloads" ? "var(--accent-blue)" : "var(--text-secondary)" }}
          />
          <span>Downloads</span>
          {activeCount > 0 ? (
            <span className="nav-badge">{activeCount}</span>
          ) : hasFailedJobs ? (
            <AlertCircle size={14} style={{ marginLeft: "auto", color: "var(--red)" }} />
          ) : null}
        </button>

        <button className="nav-btn" onClick={() => onOpenSettings("cookies")}>
          <Settings size={16} style={{ color: "var(--text-secondary)" }} />
          <span>Settings &amp; Cookies</span>
        </button>
      </div>

      <div className="sidebar-spacer" />

      <button
        className="sidebar-card"
        onClick={() => onOpenSettings("cookies")}
        title="Configure cookies to bypass YouTube bot verification"
      >
        {cookieConfigured ? (
          <ShieldCheck size={14} style={{ color: "var(--green)", flexShrink: 0 }} />
        ) : (
          <ShieldAlert size={14} style={{ color: "var(--amber)", flexShrink: 0 }} />
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: "var(--text-secondary)" }}>
            YouTube Bot Guard
          </div>
          <div
            style={{
              fontSize: 10,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {cookieSummary}
          </div>
        </div>
        <ChevronRight size={12} style={{ color: "var(--text-tertiary)" }} />
      </button>

      <div className="sidebar-card" style={{ cursor: "default" }}>
        <div
          className="status-dot"
          style={{ background: engineOk ? "var(--green)" : "var(--amber)" }}
        />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 10, fontWeight: 600, color: "var(--text-secondary)" }}>
            yt-dlp Core
          </div>
          <div
            className="mono"
            style={{
              fontSize: 10,
              color: "var(--text-tertiary)",
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap",
            }}
          >
            {toolStatus.ytdlpVersion}
          </div>
        </div>
        {isUpdatingTools ? (
          <div className="spinner" style={{ width: 11, height: 11 }} />
        ) : (
          <button
            onClick={() => onOpenSettings("general")}
            style={{
              border: "none",
              background: "transparent",
              cursor: "pointer",
              color: "var(--text-secondary)",
              display: "flex",
            }}
            title="Settings"
          >
            <Settings size={13} />
          </button>
        )}
      </div>
    </aside>
  );
};
