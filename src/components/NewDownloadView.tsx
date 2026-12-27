import React, { useMemo, useState } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { invoke } from "@tauri-apps/api/core";
import {
  ArrowDownCircle,
  ArrowRight,
  Captions,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  Clipboard,
  Cloud,
  FileSpreadsheet,
  Film,
  Folder,
  Link2,
  MinusCircle,
  PlaySquare,
  RotateCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  AudioWaveform,
  XCircle,
} from "lucide-react";
import {
  AUDIO_QUALITIES,
  AppSettings,
  AudioQuality,
  MediaMode,
  ParsedLinkItem,
  SUBTITLE_LANGUAGES,
  SettingsTab,
  SourceGroup,
  VIDEO_QUALITIES,
  VideoEntry,
  VideoQuality,
} from "../types";
import {
  formatDuration,
  friendlyCloudPath,
  isBotOrAuthError,
  parseCSVContent,
  parseRange,
} from "../utils/parsers";

interface NewDownloadViewProps {
  urlText: string;
  onChangeUrlText: (v: string) => void;
  mode: MediaMode;
  onChangeMode: (m: MediaMode) => void;
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  activeBaseFolder: string;
  isFetching: boolean;
  fetchProgressText: string;
  fetchError: string | null;
  hasSource: boolean;
  isBatchMode: boolean;
  sourceTitle: string;
  customPlaylistFolder: string;
  onChangeCustomPlaylistFolder: (v: string) => void;
  sourceIsPlaylist: boolean;
  entries: VideoEntry[];
  groups: SourceGroup[];
  onFetch: () => void;
  onFetchBatch: (items: ParsedLinkItem[]) => void;
  onSetFetchError: (err: string | null) => void;
  onToggleEntry: (index: number, shiftHeld: boolean) => void;
  onSetAllSelected: (selected: boolean) => void;
  onSelectMissingOnly: () => void;
  onInvertSelection: () => void;
  onApplyRange: (indices: Set<number>, mode: "only" | "add" | "remove") => void;
  onApplyBatchPlaylistRange: (indices: Set<number>, mode: "only" | "add" | "remove") => void;
  onApplyGroupVideoRange: (groupIdx: number, indices: Set<number>, mode: "only" | "add" | "remove") => void;
  onSelectGroupMissing: (groupIdx: number) => void;
  onInvertGroupSelection: (groupIdx: number) => void;
  onToggleGroupAll: (groupIdx: number, selected: boolean) => void;
  onToggleGroupExpand: (groupIdx: number) => void;
  onSetAllGroupsExpanded: (expanded: boolean) => void;
  onChangeGroupFolder: (groupIdx: number, folder: string) => void;
  onToggleGroupEntry: (groupIdx: number, entryIdx: number, shiftHeld: boolean) => void;
  onDownloadSelected: () => void;
  onOpenSettings: (tab: SettingsTab) => void;
}

export const NewDownloadView: React.FC<NewDownloadViewProps> = ({
  urlText,
  onChangeUrlText,
  mode,
  onChangeMode,
  settings,
  onUpdateSettings,
  activeBaseFolder,
  isFetching,
  fetchProgressText,
  fetchError,
  hasSource,
  isBatchMode,
  sourceTitle,
  customPlaylistFolder,
  onChangeCustomPlaylistFolder,
  sourceIsPlaylist,
  entries,
  groups,
  onFetch,
  onFetchBatch,
  onSetFetchError,
  onToggleEntry,
  onSetAllSelected,
  onSelectMissingOnly,
  onInvertSelection,
  onApplyRange,
  onApplyBatchPlaylistRange,
  onApplyGroupVideoRange,
  onSelectGroupMissing,
  onInvertGroupSelection,
  onToggleGroupAll,
  onToggleGroupExpand,
  onSetAllGroupsExpanded,
  onChangeGroupFolder,
  onToggleGroupEntry,
  onDownloadSelected,
  onOpenSettings,
}) => {
  const [filterQuery, setFilterQuery] = useState("");
  const [rangeQuery, setRangeQuery] = useState("");
  const [batchRangeQuery, setBatchRangeQuery] = useState("");
  const [groupRangeQueries, setGroupRangeQueries] = useState<Record<string, string>>({});

  const selectedCount = useMemo(() => {
    if (isBatchMode) return groups.reduce((acc, g) => acc + g.entries.filter((e) => e.isSelected).length, 0);
    return entries.filter((e) => e.isSelected).length;
  }, [isBatchMode, groups, entries]);

  const totalCount = useMemo(() => {
    if (isBatchMode) return groups.reduce((acc, g) => acc + g.entries.length, 0);
    return entries.length;
  }, [isBatchMode, groups, entries]);

  const downloadedCount = useMemo(() => {
    if (isBatchMode) return groups.reduce((acc, g) => acc + g.entries.filter((e) => e.isDownloaded).length, 0);
    return entries.filter((e) => e.isDownloaded).length;
  }, [isBatchMode, groups, entries]);

  const missingCount = totalCount - downloadedCount;

  const cookieConfigured =
    settings.cookies.source === "Browser" ||
    (settings.cookies.source === "File" && settings.cookies.filePath.trim().length > 0) ||
    (settings.cookies.source === "Text" && settings.cookies.manualText.trim().length > 0);

  const cookieLabel =
    settings.cookies.source === "None"
      ? "Cookies Off"
      : settings.cookies.source === "Browser"
      ? `${settings.cookies.browser} Cookies`
      : settings.cookies.source === "File"
      ? settings.cookies.filePath.split(/[/\\]/).pop() || "No File"
      : settings.cookies.manualText.trim()
      ? "Custom Cookies"
      : "No Cookies";

  const usingDrive = settings.saveToGoogleDrive && settings.googleDriveFolder.trim().length > 0;

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText();
      if (text) onChangeUrlText(text.trim());
    } catch {
      // Clipboard read may be blocked if unfocused
    }
  };

  const handleImportCSV = async () => {
    const selected = await openDialog({
      directory: false,
      multiple: false,
      filters: [{ name: "CSV / Text Links", extensions: ["csv", "txt"] }],
    });
    if (typeof selected !== "string") return;

    try {
      const content = await invoke<string>("read_text_file", { path: selected });
      const items = parseCSVContent(content);
      if (items.length === 0) {
        onSetFetchError("No valid http/https links were found in that CSV file.");
        return;
      }
      const fileName = selected.split(/[/\\]/).pop() || "links.csv";
      onChangeUrlText(
        items.length <= 3 ? items.map((i) => i.url).join(", ") : `CSV: ${fileName} (${items.length} links)`
      );
      onFetchBatch(items);
    } catch (err) {
      onSetFetchError(`Could not read CSV file: ${String(err)}`);
    }
  };

  const handleChooseDest = async () => {
    const selected = await openDialog({
      directory: true,
      multiple: false,
      defaultPath: activeBaseFolder || undefined,
    });
    if (typeof selected === "string") {
      if (settings.saveToGoogleDrive) {
        onUpdateSettings({ googleDriveFolder: selected });
      } else {
        onUpdateSettings({ downloadFolder: selected });
      }
    }
  };

  const downloadButtonLabel = useMemo(() => {
    if (downloadedCount > 0 && selectedCount === missingCount && missingCount > 0) {
      return `Download ${selectedCount} Missing`;
    }
    const isSingle = !isBatchMode && entries.length === 1;
    if (mode === "subtitles") return isSingle ? "Download Subtitles" : `Download ${selectedCount} Subtitles`;
    if (mode === "audio") return isSingle ? "Download MP3" : `Download ${selectedCount} MP3s`;
    return isSingle ? "Download Video" : `Download ${selectedCount} Videos`;
  }, [downloadedCount, selectedCount, missingCount, isBatchMode, entries.length, mode]);

  const modeSummary = useMemo(() => {
    if (mode === "video") return VIDEO_QUALITIES.find((q) => q.value === settings.videoQuality)?.label ?? settings.videoQuality;
    if (mode === "audio") return AUDIO_QUALITIES.find((q) => q.value === settings.audioQuality)?.label ?? "MP3";
    const langName = SUBTITLE_LANGUAGES.find((l) => l.code === settings.subLang)?.name ?? settings.subLang;
    return `Subtitles Only · ${langName} (SRT)`;
  }, [mode, settings.videoQuality, settings.audioQuality, settings.subLang]);

  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
      <div className="topbar-title">
        <span>New Download</span>
      </div>

      {/* Hero Control Card */}
      <div className="hero-card">
        <div className="url-bar">
          <Link2 size={16} style={{ color: "var(--accent)", marginLeft: 4, flexShrink: 0 }} />
          <input
            className="url-input"
            placeholder="Paste link(s) separated by commas, or import a CSV…"
            value={urlText}
            onChange={(e) => onChangeUrlText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onFetch();
            }}
          />
          {urlText && (
            <button
              onClick={() => onChangeUrlText("")}
              style={{ border: "none", background: "transparent", cursor: "pointer", color: "var(--text-tertiary)", display: "flex" }}
            >
              <XCircle size={14} />
            </button>
          )}
          <button className="pill-btn" onClick={handlePaste} title="Paste from clipboard">
            <Clipboard size={12} />
            <span>Paste</span>
          </button>
          <button className="pill-btn" onClick={handleImportCSV} disabled={isFetching} title="Import CSV/TXT of video or playlist links">
            <FileSpreadsheet size={12} />
            <span>CSV</span>
          </button>
          <button className="primary-btn" onClick={onFetch} disabled={!urlText.trim() || isFetching}>
            {isFetching ? <div className="spinner" style={{ width: 12, height: 12 }} /> : <ArrowRight size={13} />}
            <span>{isFetching ? "Fetching…" : "Fetch"}</span>
          </button>
        </div>

        <div className="config-row">
          <div className="segmented">
            <button className={`seg-btn ${mode === "video" ? "active" : ""}`} onClick={() => onChangeMode("video")}>
              <Film size={12} />
              <span>Video</span>
            </button>
            <button className={`seg-btn ${mode === "audio" ? "active" : ""}`} onClick={() => onChangeMode("audio")}>
              <AudioWaveform size={12} />
              <span>Audio (MP3)</span>
            </button>
            <button className={`seg-btn ${mode === "subtitles" ? "active" : ""}`} onClick={() => onChangeMode("subtitles")}>
              <Captions size={12} />
              <span>Subtitles</span>
            </button>
          </div>

          {mode === "video" && (
            <>
              <div className="select-pill">
                <Sparkles size={12} style={{ color: "var(--accent)" }} />
                <select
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

              <label className="select-pill" style={{ cursor: "pointer" }}>
                <input
                  type="checkbox"
                  checked={settings.subsEnabled}
                  onChange={(e) => onUpdateSettings({ subsEnabled: e.target.checked })}
                />
                <span>Subtitles</span>
                {settings.subsEnabled && (
                  <select
                    value={settings.subLang}
                    onChange={(e) => onUpdateSettings({ subLang: e.target.value })}
                  >
                    {SUBTITLE_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                )}
              </label>
            </>
          )}

          {mode === "audio" && (
            <div className="select-pill">
              <AudioWaveform size={12} style={{ color: "var(--accent)" }} />
              <select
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
          )}

          {mode === "subtitles" && (
            <div className="select-pill">
              <Captions size={12} style={{ color: "var(--accent-teal)" }} />
              <select
                value={settings.subLang}
                onChange={(e) => onUpdateSettings({ subLang: e.target.value })}
              >
                {SUBTITLE_LANGUAGES.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.name}
                  </option>
                ))}
              </select>
              <span className="mono" style={{ fontSize: 10, fontWeight: 700, color: "var(--accent-teal)" }}>
                SRT
              </span>
            </div>
          )}

          <div style={{ flex: 1 }} />

          <button className="pill-btn" onClick={() => onOpenSettings("cookies")}>
            {cookieConfigured ? (
              <ShieldCheck size={12} style={{ color: "var(--green)" }} />
            ) : (
              <ShieldAlert size={12} style={{ color: "var(--amber)" }} />
            )}
            <span>{cookieLabel}</span>
          </button>

          <div className="select-pill" style={{ maxWidth: 260 }}>
            {usingDrive ? (
              <Cloud size={12} style={{ color: "var(--green)", flexShrink: 0 }} />
            ) : (
              <Folder size={12} style={{ color: "var(--accent-blue)", flexShrink: 0 }} />
            )}
            <span
              style={{
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
                color: "var(--text-secondary)",
              }}
              title={activeBaseFolder}
            >
              {usingDrive ? friendlyCloudPath(activeBaseFolder) : activeBaseFolder}
            </span>
            <button
              onClick={handleChooseDest}
              style={{
                border: "none",
                background: "transparent",
                color: "var(--accent-blue)",
                fontWeight: 600,
                cursor: "pointer",
                fontSize: 11,
              }}
            >
              Change…
            </button>
          </div>
        </div>
      </div>

      {/* Middle Area */}
      {isFetching ? (
        <div className="center-state">
          <div className="spinner" style={{ width: 28, height: 28, color: "var(--accent)" }} />
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
              {fetchProgressText || "Inspecting Media…"}
            </div>
            <div style={{ color: "var(--text-secondary)" }}>
              Fetching track titles, durations, and playlist details.
            </div>
          </div>
        </div>
      ) : fetchError ? (
        <div className="center-state">
          <div
            className="hero-circle"
            style={{
              background: isBotOrAuthError(fetchError) ? "rgba(217,119,6,0.12)" : "rgba(220,38,38,0.12)",
              color: isBotOrAuthError(fetchError) ? "var(--amber)" : "var(--red)",
            }}
          >
            {isBotOrAuthError(fetchError) ? <ShieldAlert size={32} /> : <XCircle size={32} />}
          </div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>
            {isBotOrAuthError(fetchError) ? "YouTube Bot Verification Required" : "Unable to Read Link"}
          </div>
          <div style={{ color: "var(--text-secondary)", maxWidth: 460, userSelect: "text" }}>{fetchError}</div>
          <div style={{ display: "flex", gap: 10 }}>
            {isBotOrAuthError(fetchError) && (
              <button className="primary-btn" onClick={() => onOpenSettings("cookies")}>
                Configure Browser Cookies
              </button>
            )}
            <button className="pill-btn" onClick={onFetch}>
              <RotateCw size={12} />
              <span>Try Again</span>
            </button>
          </div>
        </div>
      ) : !hasSource ? (
        <div className="center-state">
          <div className="hero-circle">
            <PlaySquare size={36} />
          </div>
          <div>
            <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 6 }}>Ready to Download</h2>
            <p style={{ color: "var(--text-secondary)", maxWidth: 440 }}>
              Paste a YouTube link, multiple comma-separated playlist links, or import a CSV file above.
            </p>
          </div>
          <div className="feature-grid">
            <div className="feature-card">
              <FileSpreadsheet size={18} style={{ color: "var(--accent)" }} />
              <div style={{ fontSize: 11, fontWeight: 600 }}>CSV &amp; Batch Links</div>
              <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Queue dozens of playlists at once</div>
            </div>
            <div className="feature-card">
              <AudioWaveform size={18} style={{ color: "var(--accent)" }} />
              <div style={{ fontSize: 11, fontWeight: 600 }}>Video, MP3 &amp; SRT</div>
              <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Up to 4K, 320k MP3, or subtitles</div>
            </div>
            <div className="feature-card">
              <ShieldCheck size={18} style={{ color: "var(--accent)" }} />
              <div style={{ fontSize: 11, fontWeight: 600 }}>Bot Guard</div>
              <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Browser or cookies.txt auth</div>
            </div>
            <div className="feature-card">
              <Cloud size={18} style={{ color: "var(--accent)" }} />
              <div style={{ fontSize: 11, fontWeight: 600 }}>Drive &amp; Smart Skip</div>
              <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Separate folders, skips existing</div>
            </div>
          </div>
        </div>
      ) : isBatchMode ? (
        <>
          <div className="sub-header">
            <div>
              <div style={{ fontSize: 14, fontWeight: 700 }}>{groups.length} Sources Loaded</div>
              <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                {totalCount} Total Items
                {downloadedCount > 0 && (
                  <span style={{ color: "var(--green)", marginLeft: 8 }}>• {downloadedCount} already saved</span>
                )}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <div className="select-pill">
                <Search size={12} style={{ color: "var(--text-secondary)" }} />
                <input
                  placeholder="Filter playlists or titles…"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  style={{ border: "none", outline: "none", background: "transparent", width: 150, fontSize: 11 }}
                />
              </div>
              {downloadedCount > 0 && (
                <button className="pill-btn" onClick={onSelectMissingOnly}>
                  Select Missing
                </button>
              )}
              <button className="pill-btn" onClick={() => onSetAllSelected(true)}>
                All
              </button>
              <button className="pill-btn" onClick={() => onSetAllSelected(false)}>
                None
              </button>
              <button
                className="pill-btn"
                onClick={() => onSetAllGroupsExpanded(!groups.some((g) => g.isExpanded))}
              >
                {groups.some((g) => g.isExpanded) ? "Collapse All" : "Expand All"}
              </button>
            </div>
          </div>

          <div className="range-bar">
            <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>
              Playlists Range:
            </span>
            <input
              className="editable-folder"
              style={{ width: 155 }}
              placeholder={`e.g. 1-5, 8 (max ${groups.length})`}
              value={batchRangeQuery}
              onChange={(e) => setBatchRangeQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const set = parseRange(batchRangeQuery, groups.length);
                  if (set.size > 0) onApplyBatchPlaylistRange(set, "only");
                }
              }}
            />
            <button
              className="pill-btn"
              disabled={parseRange(batchRangeQuery, groups.length).size === 0}
              onClick={() => onApplyBatchPlaylistRange(parseRange(batchRangeQuery, groups.length), "only")}
            >
              Select Only
            </button>
            <button
              className="pill-btn"
              disabled={parseRange(batchRangeQuery, groups.length).size === 0}
              onClick={() => onApplyBatchPlaylistRange(parseRange(batchRangeQuery, groups.length), "add")}
            >
              + Add
            </button>
            <button
              className="pill-btn"
              disabled={parseRange(batchRangeQuery, groups.length).size === 0}
              onClick={() => onApplyBatchPlaylistRange(parseRange(batchRangeQuery, groups.length), "remove")}
            >
              − Remove
            </button>
            <div style={{ flex: 1 }} />
            <button className="pill-btn" onClick={onSelectMissingOnly}>Missing</button>
            <button className="pill-btn" onClick={() => onSetAllSelected(true)}>All</button>
            <button className="pill-btn" onClick={() => onSetAllSelected(false)}>None</button>
            <button className="pill-btn" onClick={onInvertSelection}>Invert</button>
          </div>

          <div className="scroll-content">
            {groups.map((group, gIdx) => {
              const q = filterQuery.trim().toLowerCase();
              if (
                q &&
                !group.title.toLowerCase().includes(q) &&
                !group.entries.some((e) => e.title.toLowerCase().includes(q))
              ) {
                return null;
              }
              const gSelected = group.entries.filter((e) => e.isSelected).length;
              const gDownloaded = group.entries.filter((e) => e.isDownloaded).length;
              const allSel = group.entries.length > 0 && gSelected === group.entries.length;

              return (
                <div key={group.id} className="group-card">
                  <div className="group-header">
                    {!group.error ? (
                      <button
                        onClick={() => onToggleGroupAll(gIdx, !allSel)}
                        style={{ border: "none", background: "transparent", cursor: "pointer", display: "flex", color: gSelected > 0 ? "var(--accent)" : "var(--text-secondary)" }}
                      >
                        {allSel ? (
                          <CheckCircle2 size={16} />
                        ) : gSelected > 0 ? (
                          <MinusCircle size={16} />
                        ) : (
                          <Circle size={16} />
                        )}
                      </button>
                    ) : (
                      <ShieldAlert size={16} style={{ color: "var(--amber)" }} />
                    )}

                    <span
                      className="mono"
                      style={{
                        fontSize: 10,
                        fontWeight: 700,
                        color: "var(--text-tertiary)",
                        background: "rgba(128,128,128,0.1)",
                        padding: "2px 6px",
                        borderRadius: 5,
                      }}
                    >
                      {String(gIdx + 1).padStart(2, "0")}
                    </span>

                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {group.title}
                      </div>
                      {group.error ? (
                        <div style={{ fontSize: 11, color: "var(--red)" }}>{group.error}</div>
                      ) : (
                        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 2, flexWrap: "wrap" }}>
                          <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                            {gSelected}/{group.entries.length} selected
                          </span>
                          {group.isPlaylist && (
                            <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                              <Folder size={10} style={{ color: "var(--text-secondary)" }} />
                              <input
                                className="editable-folder"
                                value={group.folderName}
                                onChange={(e) => onChangeGroupFolder(gIdx, e.target.value)}
                                title="Subfolder name for this playlist"
                              />
                            </div>
                          )}
                          {gDownloaded > 0 && (
                            <span style={{ fontSize: 11, color: "var(--green)", fontWeight: 500 }}>
                              • {gDownloaded} saved
                            </span>
                          )}
                        </div>
                      )}
                    </div>

                    {!group.error && (
                      <button
                        className="pill-btn"
                        style={{ borderRadius: "50%", width: 26, height: 26, padding: 0, justifyContent: "center" }}
                        onClick={() => onToggleGroupExpand(gIdx)}
                      >
                        {group.isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                    )}
                  </div>

                  {group.isExpanded && !group.error && (
                    <div style={{ borderTop: "1px solid var(--border)", padding: 8 }}>
                      {group.entries.length > 1 && (
                        <div
                          className="range-bar"
                          style={{
                            borderRadius: 7,
                            marginBottom: 6,
                            border: "1px solid var(--border)",
                            padding: "5px 8px",
                          }}
                        >
                          <span style={{ fontSize: 10, fontWeight: 600, color: "var(--text-secondary)" }}>
                            Videos:
                          </span>
                          <input
                            className="editable-folder"
                            style={{ width: 130, fontSize: 10 }}
                            placeholder={`1-${group.entries.length}, 15`}
                            value={groupRangeQueries[group.id] ?? ""}
                            onChange={(e) =>
                              setGroupRangeQueries((prev) => ({ ...prev, [group.id]: e.target.value }))
                            }
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                const set = parseRange(groupRangeQueries[group.id] ?? "", group.entries.length);
                                if (set.size > 0) onApplyGroupVideoRange(gIdx, set, "only");
                              }
                            }}
                          />
                          <button
                            className="pill-btn"
                            style={{ fontSize: 10, padding: "3px 7px" }}
                            disabled={parseRange(groupRangeQueries[group.id] ?? "", group.entries.length).size === 0}
                            onClick={() =>
                              onApplyGroupVideoRange(
                                gIdx,
                                parseRange(groupRangeQueries[group.id] ?? "", group.entries.length),
                                "only"
                              )
                            }
                          >
                            Only
                          </button>
                          <button
                            className="pill-btn"
                            style={{ fontSize: 10, padding: "3px 7px" }}
                            disabled={parseRange(groupRangeQueries[group.id] ?? "", group.entries.length).size === 0}
                            onClick={() =>
                              onApplyGroupVideoRange(
                                gIdx,
                                parseRange(groupRangeQueries[group.id] ?? "", group.entries.length),
                                "add"
                              )
                            }
                          >
                            + Add
                          </button>
                          <button
                            className="pill-btn"
                            style={{ fontSize: 10, padding: "3px 7px" }}
                            disabled={parseRange(groupRangeQueries[group.id] ?? "", group.entries.length).size === 0}
                            onClick={() =>
                              onApplyGroupVideoRange(
                                gIdx,
                                parseRange(groupRangeQueries[group.id] ?? "", group.entries.length),
                                "remove"
                              )
                            }
                          >
                            − Remove
                          </button>
                          <div style={{ flex: 1 }} />
                          {gDownloaded > 0 && (
                            <button
                              className="pill-btn"
                              style={{ fontSize: 10, padding: "3px 7px" }}
                              onClick={() => onSelectGroupMissing(gIdx)}
                            >
                              Missing
                            </button>
                          )}
                          <button
                            className="pill-btn"
                            style={{ fontSize: 10, padding: "3px 7px" }}
                            onClick={() => onToggleGroupAll(gIdx, true)}
                          >
                            All
                          </button>
                          <button
                            className="pill-btn"
                            style={{ fontSize: 10, padding: "3px 7px" }}
                            onClick={() => onToggleGroupAll(gIdx, false)}
                          >
                            None
                          </button>
                          <button
                            className="pill-btn"
                            style={{ fontSize: 10, padding: "3px 7px" }}
                            onClick={() => onInvertGroupSelection(gIdx)}
                          >
                            Invert
                          </button>
                        </div>
                      )}

                      {group.entries.map((entry, eIdx) => {
                        if (q && !entry.title.toLowerCase().includes(q) && !group.title.toLowerCase().includes(q)) {
                          return null;
                        }
                        return (
                          <div
                            key={entry.index}
                            className={`entry-row ${entry.isSelected ? "selected" : ""}`}
                            onClick={(e) => onToggleGroupEntry(gIdx, eIdx, e.shiftKey)}
                          >
                            <span style={{ color: entry.isSelected ? "var(--accent)" : "var(--text-secondary)", display: "flex" }}>
                              {entry.isSelected ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                            </span>
                            {group.isPlaylist && (
                              <span className="mono" style={{ fontSize: 11, color: "var(--text-tertiary)", width: 26 }}>
                                {String(entry.index).padStart(2, "0")}
                              </span>
                            )}
                            <span
                              style={{
                                flex: 1,
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                                color: entry.isDownloaded ? "var(--text-secondary)" : "var(--text)",
                              }}
                            >
                              {entry.title}
                            </span>
                            {entry.isDownloaded && (
                              <span style={{ fontSize: 10, color: "var(--green)", background: "rgba(22,163,74,0.12)", padding: "2px 7px", borderRadius: 999 }}>
                                Downloaded
                              </span>
                            )}
                            {entry.duration ? (
                              <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                                {formatDuration(entry.duration)}
                              </span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <>
          <div className="sub-header">
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 14, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {sourceTitle}
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 2, flexWrap: "wrap" }}>
                <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>
                  {sourceIsPlaylist ? `${entries.length} Videos in Playlist` : "Single Video"}
                </span>
                {sourceIsPlaylist && (
                  <div style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Folder size={10} style={{ color: "var(--text-secondary)" }} />
                    <input
                      className="editable-folder"
                      value={customPlaylistFolder}
                      onChange={(e) => onChangeCustomPlaylistFolder(e.target.value)}
                      placeholder="Playlist folder"
                      title="Subfolder name created for this playlist"
                    />
                  </div>
                )}
                {downloadedCount > 0 && (
                  <span style={{ fontSize: 11, color: "var(--green)", fontWeight: 500 }}>
                    • {downloadedCount} already saved
                  </span>
                )}
              </div>
            </div>

            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {entries.length > 4 && (
                <div className="select-pill">
                  <Search size={12} style={{ color: "var(--text-secondary)" }} />
                  <input
                    placeholder="Filter titles…"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    style={{ border: "none", outline: "none", background: "transparent", width: 130, fontSize: 11 }}
                  />
                </div>
              )}
              {!sourceIsPlaylist && (
                <>
                  <button className="pill-btn" onClick={() => onSetAllSelected(true)}>All</button>
                  <button className="pill-btn" onClick={() => onSetAllSelected(false)}>None</button>
                </>
              )}
            </div>
          </div>

          {sourceIsPlaylist && (
            <div className="range-bar">
              <span style={{ fontSize: 11, fontWeight: 600, color: "var(--text-secondary)" }}>Range:</span>
              <input
                className="editable-folder"
                style={{ width: 150 }}
                placeholder={`e.g. 1-10, 15 (max ${entries.length})`}
                value={rangeQuery}
                onChange={(e) => setRangeQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    const set = parseRange(rangeQuery, entries.length);
                    if (set.size > 0) onApplyRange(set, "only");
                  }
                }}
              />
              <button
                className="pill-btn"
                disabled={parseRange(rangeQuery, entries.length).size === 0}
                onClick={() => onApplyRange(parseRange(rangeQuery, entries.length), "only")}
              >
                Select Only
              </button>
              <button
                className="pill-btn"
                disabled={parseRange(rangeQuery, entries.length).size === 0}
                onClick={() => onApplyRange(parseRange(rangeQuery, entries.length), "add")}
              >
                + Add
              </button>
              <button
                className="pill-btn"
                disabled={parseRange(rangeQuery, entries.length).size === 0}
                onClick={() => onApplyRange(parseRange(rangeQuery, entries.length), "remove")}
              >
                − Remove
              </button>
              <div style={{ flex: 1 }} />
              {downloadedCount > 0 && (
                <button className="pill-btn" onClick={onSelectMissingOnly}>Missing</button>
              )}
              <button className="pill-btn" onClick={() => onSetAllSelected(true)}>All</button>
              <button className="pill-btn" onClick={() => onSetAllSelected(false)}>None</button>
              <button className="pill-btn" onClick={onInvertSelection}>Invert</button>
            </div>
          )}

          <div className="scroll-content">
            {entries.map((entry, idx) => {
              if (filterQuery.trim() && !entry.title.toLowerCase().includes(filterQuery.trim().toLowerCase())) {
                return null;
              }
              return (
                <div
                  key={entry.index}
                  className={`entry-row ${entry.isSelected ? "selected" : ""}`}
                  onClick={(e) => onToggleEntry(idx, e.shiftKey)}
                >
                  <span style={{ color: entry.isSelected ? "var(--accent)" : "var(--text-secondary)", display: "flex" }}>
                    {entry.isSelected ? <CheckCircle2 size={16} /> : <Circle size={16} />}
                  </span>
                  {sourceIsPlaylist && (
                    <span className="mono" style={{ fontSize: 11, color: "var(--text-tertiary)", width: 28 }}>
                      {String(entry.index).padStart(2, "0")}
                    </span>
                  )}
                  <span
                    style={{
                      flex: 1,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                      color: entry.isDownloaded ? "var(--text-secondary)" : "var(--text)",
                    }}
                  >
                    {entry.title}
                  </span>
                  {entry.isDownloaded && (
                    <span style={{ fontSize: 10, color: "var(--green)", background: "rgba(22,163,74,0.12)", padding: "2px 7px", borderRadius: 999 }}>
                      Downloaded
                    </span>
                  )}
                  {entry.duration ? (
                    <span className="mono" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                      {formatDuration(entry.duration)}
                    </span>
                  ) : null}
                </div>
              );
            })}
          </div>
        </>
      )}

      {hasSource && (
        <div className="bottom-dock">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontWeight: 600 }}>
                {selectedCount} of {totalCount} Selected
              </span>
              <span style={{ color: "var(--text-tertiary)" }}>•</span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: mode === "subtitles" ? "var(--accent-teal)" : "var(--accent)",
                }}
              >
                {modeSummary}
              </span>
            </div>
            {downloadedCount > 0 && (
              <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                {downloadedCount} previously downloaded
              </div>
            )}
          </div>

          <button className="primary-btn" disabled={selectedCount === 0} onClick={onDownloadSelected}>
            <ArrowDownCircle size={15} />
            <span>{downloadButtonLabel}</span>
          </button>
        </div>
      )}
    </div>
  );
};
