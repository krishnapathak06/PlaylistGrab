import React, { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AppSettings,
  DownloadJob,
  FetchedSource,
  JobEventPayload,
  MediaMode,
  ParsedLinkItem,
  SettingsTab,
  SidebarSection,
  SourceGroup,
  ToolStatus,
  VideoEntry,
} from "./types";
import { parseTextURLs, safeName, zeroPad } from "./utils/parsers";
import { Sidebar } from "./components/Sidebar";
import { NewDownloadView } from "./components/NewDownloadView";
import { DownloadsView } from "./components/DownloadsView";
import { SettingsModal } from "./components/SettingsModal";

const STORAGE_KEY = "playlistgrab_settings_v2";

const DEFAULT_SETTINGS: AppSettings = {
  maxParallel: 3,
  downloadFolder: "",
  saveToGoogleDrive: false,
  googleDriveFolder: "",
  evictLocalAfterDriveUpload: true,
  videoFormat: "compatibleMP4",
  videoQuality: "1080p",
  audioQuality: "0",
  autoUpdateYTDLP: true,
  subsEnabled: false,
  subLang: "en",
  cookies: {
    source: "Browser",
    browser: "chrome",
    filePath: "",
    manualText: "",
  },
};

function loadSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw);
    return {
      ...DEFAULT_SETTINGS,
      ...parsed,
      cookies: { ...DEFAULT_SETTINGS.cookies, ...(parsed.cookies || {}) },
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export const App: React.FC = () => {
  const [settings, setSettings] = useState<AppSettings>(loadSettings);
  const [section, setSection] = useState<SidebarSection>("new");
  const [settingsModal, setSettingsModal] = useState<{ open: boolean; tab: SettingsTab }>({
    open: false,
    tab: "general",
  });

  const [toolStatus, setToolStatus] = useState<ToolStatus>({
    ytdlpVersion: "checking…",
    hasFfmpeg: false,
    hasDeno: false,
    defaultDownloadFolder: "",
    platform: "macos",
  });
  const [isUpdatingTools, setIsUpdatingTools] = useState(false);
  const [updateStatusText, setUpdateStatusText] = useState("");

  // New Download state
  const [urlText, setUrlText] = useState("");
  const [mode, setMode] = useState<MediaMode>("video");
  const [isFetching, setIsFetching] = useState(false);
  const [fetchProgressText, setFetchProgressText] = useState("");
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [hasSource, setHasSource] = useState(false);

  // Single source
  const [sourceTitle, setSourceTitle] = useState("");
  const [customPlaylistFolder, setCustomPlaylistFolder] = useState("");
  const [sourceIsPlaylist, setSourceIsPlaylist] = useState(false);
  const [entries, setEntries] = useState<VideoEntry[]>([]);
  const lastClickedRef = useRef<number | null>(null);

  // Batch sources
  const [groups, setGroups] = useState<SourceGroup[]>([]);
  const isBatchMode = groups.length > 0;
  const lastGroupClickedRef = useRef<{ groupIdx: number; entryIdx: number } | null>(null);

  // Queue
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const jobsRef = useRef<DownloadJob[]>([]);
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      return next;
    });
  }, []);

  const activeBaseFolder =
    settings.saveToGoogleDrive && settings.googleDriveFolder.trim()
      ? settings.googleDriveFolder.trim()
      : settings.downloadFolder || toolStatus.defaultDownloadFolder;

  // Initial tool check & auto-update
  useEffect(() => {
    let mounted = true;
    (async () => {
      const status = await invoke<ToolStatus>("get_tool_status");
      if (!mounted) return;
      setToolStatus(status);
      if (!settingsRef.current.downloadFolder && status.defaultDownloadFolder) {
        updateSettings({ downloadFolder: status.defaultDownloadFolder });
      }
      if (settingsRef.current.autoUpdateYTDLP) {
        setIsUpdatingTools(true);
        try {
          await invoke<string>("update_ytdlp");
          const refreshed = await invoke<ToolStatus>("get_tool_status");
          if (mounted) setToolStatus(refreshed);
        } catch {
          // Non-fatal
        } finally {
          if (mounted) setIsUpdatingTools(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [updateSettings]);

  // Pump queued jobs
  const pump = useCallback((currentJobs: DownloadJob[]) => {
    const limit = Math.max(1, settingsRef.current.maxParallel);
    let running = currentJobs.filter((j) => j.state === "running" || j.state === "processing").length;
    const toStart: DownloadJob[] = [];

    const next = currentJobs.map((job) => {
      if (job.state === "queued" && running < limit) {
        running += 1;
        const started: DownloadJob = {
          ...job,
          state: "running",
          progress: 0,
          statusText: "Starting…",
          speedText: "",
          errorText: null,
        };
        toStart.push(started);
        return started;
      }
      return job;
    });

    jobsRef.current = next;
    setJobs(next);

    for (const job of toStart) {
      invoke("start_download", {
        request: {
          jobId: job.id,
          entry: {
            index: job.entry.index,
            title: job.entry.title,
            duration: job.entry.duration,
            url: job.entry.url,
            videoId: job.entry.videoId,
          },
          mode: job.mode,
          directory: job.directory,
          filePrefix: job.filePrefix,
          subtitleLanguage: job.subtitleLanguage,
          formatPreference: job.formatPreference,
          videoQuality: job.videoQuality,
          audioQuality: job.audioQuality,
          cookies: settingsRef.current.cookies,
          saveToGoogleDrive: settingsRef.current.saveToGoogleDrive,
          evictLocalAfterDriveUpload: settingsRef.current.evictLocalAfterDriveUpload,
        },
      }).catch((err) => {
        const failed = jobsRef.current.map((j) =>
          j.id === job.id ? { ...j, state: "failed" as const, statusText: "Failed", errorText: String(err) } : j
        );
        pump(failed);
      });
    }
  }, []);

  // Listen to backend job events
  useEffect(() => {
    const unlistenPromise = listen<JobEventPayload>("job-event", (event) => {
      const payload = event.payload;
      let shouldPump = false;
      const updated = jobsRef.current.map((j) => {
        if (j.id !== payload.jobId) return j;
        if (
          (payload.state === "done" || payload.state === "failed" || payload.state === "cancelled") &&
          (j.state === "running" || j.state === "processing")
        ) {
          shouldPump = true;
        }
        return {
          ...j,
          state: payload.state,
          progress: payload.progress,
          statusText: payload.statusText,
          speedText: payload.speedText,
          errorText: payload.errorText,
          outputPath: payload.outputPath ?? j.outputPath,
        };
      });
      if (shouldPump) {
        pump(updated);
      } else {
        jobsRef.current = updated;
        setJobs(updated);
      }
    });

    return () => {
      unlistenPromise.then((unlisten) => unlisten());
    };
  }, [pump]);

  // Check existing downloads whenever folder/mode/source changes
  const refreshExisting = useCallback(
    async (
      baseFolder: string,
      curMode: MediaMode,
      curIsBatch: boolean,
      curIsPlaylist: boolean,
      curFolder: string,
      curEntries: VideoEntry[],
      curGroups: SourceGroup[],
      selectMissingOnlyAfterScan = false
    ) => {
      if (!baseFolder) return;
      const subsOnly = curMode === "subtitles";

      if (curIsBatch) {
        const updatedGroups = await Promise.all(
          curGroups.map(async (g) => {
            if (g.entries.length === 0) return g;
            const downloaded = await invoke<number[]>("check_existing_downloads", {
              baseFolder,
              playlistFolder: g.folderName,
              isPlaylist: g.isPlaylist,
              entries: g.entries.map((e) => ({
                index: e.index,
                title: e.title,
                duration: e.duration,
                url: e.url,
                videoId: e.videoId,
              })),
              subtitlesOnly: subsOnly,
            });
            const dlSet = new Set(downloaded);
            return {
              ...g,
              entries: g.entries.map((e) => ({
                ...e,
                isDownloaded: dlSet.has(e.index),
                isSelected: selectMissingOnlyAfterScan
                  ? !dlSet.has(e.index)
                  : dlSet.has(e.index)
                  ? false
                  : e.isSelected,
              })),
            };
          })
        );
        setGroups(updatedGroups);
      } else if (curEntries.length > 0) {
        const downloaded = await invoke<number[]>("check_existing_downloads", {
          baseFolder,
          playlistFolder: curFolder,
          isPlaylist: curIsPlaylist,
          entries: curEntries.map((e) => ({
            index: e.index,
            title: e.title,
            duration: e.duration,
            url: e.url,
            videoId: e.videoId,
          })),
          subtitlesOnly: subsOnly,
        });
        const dlSet = new Set(downloaded);
        setEntries((prev) =>
          prev.map((e) => ({
            ...e,
            isDownloaded: dlSet.has(e.index),
            isSelected: selectMissingOnlyAfterScan
              ? !dlSet.has(e.index)
              : dlSet.has(e.index)
              ? false
              : e.isSelected,
          }))
        );
      }
    },
    []
  );

  const batchFolderKey = groups.map((g) => g.folderName).join("|");

  useEffect(() => {
    if (!hasSource) return;
    refreshExisting(
      activeBaseFolder,
      mode,
      isBatchMode,
      sourceIsPlaylist,
      customPlaylistFolder,
      entries,
      groups
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBaseFolder, mode, customPlaylistFolder, batchFolderKey]);

  const fetchSingle = async (link: string) => {
    setIsFetching(true);
    setFetchProgressText("");
    setFetchError(null);
    setHasSource(false);
    setEntries([]);
    setGroups([]);
    lastClickedRef.current = null;

    try {
      const source = await invoke<FetchedSource>("fetch_media", {
        url: link,
        cookies: settingsRef.current.cookies,
      });
      const folder = source.isPlaylist ? safeName(source.title, "Playlist") : "";
      const mapped: VideoEntry[] = source.entries.map((e) => ({
        ...e,
        isSelected: true,
        isDownloaded: false,
      }));
      setSourceTitle(source.title);
      setCustomPlaylistFolder(folder);
      setSourceIsPlaylist(source.isPlaylist);
      setEntries(mapped);
      setHasSource(true);
      await refreshExisting(activeBaseFolder, mode, false, source.isPlaylist, folder, mapped, []);
    } catch (err) {
      setFetchError(String(err));
    } finally {
      setIsFetching(false);
    }
  };

  const fetchBatch = async (items: ParsedLinkItem[]) => {
    if (items.length === 0 || isFetching) return;
    if (items.length === 1 && !items[0].suggestedFolder) {
      setUrlText(items[0].url);
      await fetchSingle(items[0].url);
      return;
    }

    setIsFetching(true);
    setFetchError(null);
    setHasSource(false);
    setEntries([]);
    setGroups([]);
    lastClickedRef.current = null;
    setFetchProgressText(`Inspecting 0 of ${items.length} links…`);

    const total = items.length;
    const results: SourceGroup[] = new Array(total);
    let completed = 0;
    let nextIdx = 0;
    const concurrency = 2;

    const worker = async () => {
      while (true) {
        const idx = nextIdx++;
        if (idx >= total) break;
        const item = items[idx];
        try {
          const source = await invoke<FetchedSource>("fetch_media", {
            url: item.url,
            cookies: settingsRef.current.cookies,
          });
          const folder = item.suggestedFolder
            ? safeName(item.suggestedFolder, "Playlist")
            : source.isPlaylist
            ? safeName(source.title, "Playlist")
            : "";
          results[idx] = {
            id: crypto.randomUUID(),
            sourceURL: item.url,
            title: source.title,
            folderName: folder,
            isPlaylist: source.isPlaylist,
            entries: source.entries.map((e) => ({ ...e, isSelected: true, isDownloaded: false })),
            isExpanded: total <= 3,
            error: null,
          };
        } catch (err) {
          results[idx] = {
            id: crypto.randomUUID(),
            sourceURL: item.url,
            title: item.url,
            folderName: "",
            isPlaylist: false,
            entries: [],
            isExpanded: false,
            error: String(err),
          };
        }
        completed += 1;
        setFetchProgressText(`Inspecting ${completed} of ${total} links…`);
      }
    };

    await Promise.all(Array.from({ length: Math.min(concurrency, total) }, () => worker()));

    if (results.every((g) => g.error !== null)) {
      setFetchError(results[0]?.error ?? "Unable to read any of the provided links.");
      setHasSource(false);
    } else {
      // Ensure every playlist in the batch gets a unique subfolder name
      const usedFolders = new Map<string, number>();
      const deduped = results.map((g) => {
        if (!g.isPlaylist || !g.folderName) return g;
        const key = g.folderName.toLowerCase();
        const count = (usedFolders.get(key) ?? 0) + 1;
        usedFolders.set(key, count);
        if (count === 1) return g;
        return { ...g, folderName: `${g.folderName} (${count})` };
      });
      setGroups(deduped);
      setHasSource(true);
      await refreshExisting(activeBaseFolder, mode, true, false, "", [], deduped);
    }
    setFetchProgressText("");
    setIsFetching(false);
  };

  const handleFetch = () => {
    const raw = urlText.trim();
    if (!raw || isFetching) return;
    const parsed = parseTextURLs(raw);
    if (parsed.length === 0) {
      setFetchError("That doesn’t look like a link. Paste one or more links starting with https:// (comma or newline separated).");
      return;
    }
    if (parsed.length === 1) {
      fetchSingle(parsed[0].url);
    } else {
      fetchBatch(parsed);
    }
  };

  const handleDownloadSelected = async () => {
    const wantsSubtitles = mode === "subtitles" || (mode === "video" && settings.subsEnabled);
    const subLang = wantsSubtitles ? settings.subLang : null;
    const newJobs: DownloadJob[] = [];

    if (isBatchMode) {
      for (const g of groups) {
        const chosen = g.entries.filter((e) => e.isSelected);
        if (chosen.length === 0) continue;
        const dir = await invoke<string>("resolve_dest_folder", {
          baseFolder: activeBaseFolder,
          playlistFolder: g.folderName || g.title,
          isPlaylist: g.isPlaylist,
        });
        const width = Math.max(2, String(g.entries.length).length);
        for (const entry of chosen) {
          newJobs.push({
            id: crypto.randomUUID(),
            entry,
            mode,
            directory: dir,
            filePrefix: g.isPlaylist ? `${zeroPad(entry.index, width)} - ` : "",
            subtitleLanguage: subLang,
            formatPreference: settings.videoFormat,
            videoQuality: settings.videoQuality,
            audioQuality: settings.audioQuality,
            state: "queued",
            progress: 0,
            statusText: "Waiting…",
            speedText: "",
            errorText: null,
            outputPath: null,
          });
        }
      }
    } else {
      const chosen = entries.filter((e) => e.isSelected);
      if (chosen.length === 0) return;
      const dir = await invoke<string>("resolve_dest_folder", {
        baseFolder: activeBaseFolder,
        playlistFolder: customPlaylistFolder || sourceTitle,
        isPlaylist: sourceIsPlaylist,
      });
      const width = Math.max(2, String(entries.length).length);
      for (const entry of chosen) {
        newJobs.push({
          id: crypto.randomUUID(),
          entry,
          mode,
          directory: dir,
          filePrefix: sourceIsPlaylist ? `${zeroPad(entry.index, width)} - ` : "",
          subtitleLanguage: subLang,
          formatPreference: settings.videoFormat,
          videoQuality: settings.videoQuality,
          audioQuality: settings.audioQuality,
          state: "queued",
          progress: 0,
          statusText: "Waiting…",
          speedText: "",
          errorText: null,
          outputPath: null,
        });
      }
    }

    if (newJobs.length === 0) return;
    setSection("downloads");
    pump([...jobsRef.current, ...newJobs]);
  };

  const activeCount = jobs.filter((j) => j.state === "queued" || j.state === "running" || j.state === "processing").length;
  const hasFailedJobs = jobs.some((j) => j.state === "failed");

  return (
    <div className="app-shell">
      <Sidebar
        section={section}
        onSelectSection={setSection}
        activeCount={activeCount}
        hasFailedJobs={hasFailedJobs}
        cookies={settings.cookies}
        toolStatus={toolStatus}
        isUpdatingTools={isUpdatingTools}
        onOpenSettings={(tab) => setSettingsModal({ open: true, tab })}
      />

      <main className="main-area">
        {section === "new" ? (
          <NewDownloadView
            urlText={urlText}
            onChangeUrlText={setUrlText}
            mode={mode}
            onChangeMode={setMode}
            settings={settings}
            onUpdateSettings={updateSettings}
            activeBaseFolder={activeBaseFolder}
            isFetching={isFetching}
            fetchProgressText={fetchProgressText}
            fetchError={fetchError}
            hasSource={hasSource}
            isBatchMode={isBatchMode}
            sourceTitle={sourceTitle}
            customPlaylistFolder={customPlaylistFolder}
            onChangeCustomPlaylistFolder={setCustomPlaylistFolder}
            sourceIsPlaylist={sourceIsPlaylist}
            entries={entries}
            groups={groups}
            onFetch={handleFetch}
            onFetchBatch={fetchBatch}
            onSetFetchError={setFetchError}
            onToggleEntry={(idx, shiftHeld) => {
              setEntries((prev) => {
                const next = [...prev];
                if (shiftHeld && lastClickedRef.current !== null) {
                  const target = next[lastClickedRef.current].isSelected;
                  const lo = Math.min(lastClickedRef.current, idx);
                  const hi = Math.max(lastClickedRef.current, idx);
                  for (let i = lo; i <= hi; i++) next[i] = { ...next[i], isSelected: target };
                } else {
                  next[idx] = { ...next[idx], isSelected: !next[idx].isSelected };
                  lastClickedRef.current = idx;
                }
                return next;
              });
            }}
            onSetAllSelected={(sel) => {
              if (isBatchMode) {
                setGroups((prev) =>
                  prev.map((g) => ({ ...g, entries: g.entries.map((e) => ({ ...e, isSelected: sel })) }))
                );
              } else {
                setEntries((prev) => prev.map((e) => ({ ...e, isSelected: sel })));
              }
            }}
            onSelectMissingOnly={() => {
              refreshExisting(
                activeBaseFolder,
                mode,
                isBatchMode,
                sourceIsPlaylist,
                customPlaylistFolder,
                entries,
                groups,
                true
              );
            }}
            onInvertSelection={() => {
              if (isBatchMode) {
                setGroups((prev) =>
                  prev.map((g) => ({
                    ...g,
                    entries: g.entries.map((e) => ({ ...e, isSelected: !e.isSelected })),
                  }))
                );
              } else {
                setEntries((prev) => prev.map((e) => ({ ...e, isSelected: !e.isSelected })));
              }
            }}
            onApplyRange={(set, rangeMode) => {
              setEntries((prev) =>
                prev.map((e) => {
                  const inRange = set.has(e.index);
                  if (rangeMode === "only") return { ...e, isSelected: inRange };
                  if (rangeMode === "add") return inRange ? { ...e, isSelected: true } : e;
                  return inRange ? { ...e, isSelected: false } : e;
                })
              );
            }}
            onApplyBatchPlaylistRange={(set, rangeMode) => {
              setGroups((prev) =>
                prev.map((g, idx) => {
                  const oneBased = idx + 1;
                  const inRange = set.has(oneBased);
                  if (rangeMode === "only") {
                    return { ...g, entries: g.entries.map((e) => ({ ...e, isSelected: inRange })) };
                  }
                  if (rangeMode === "add") {
                    return inRange ? { ...g, entries: g.entries.map((e) => ({ ...e, isSelected: true })) } : g;
                  }
                  return inRange ? { ...g, entries: g.entries.map((e) => ({ ...e, isSelected: false })) } : g;
                })
              );
            }}
            onApplyGroupVideoRange={(gIdx, set, rangeMode) => {
              setGroups((prev) =>
                prev.map((g, idx) => {
                  if (idx !== gIdx) return g;
                  return {
                    ...g,
                    entries: g.entries.map((e) => {
                      const inRange = set.has(e.index);
                      if (rangeMode === "only") return { ...e, isSelected: inRange };
                      if (rangeMode === "add") return inRange ? { ...e, isSelected: true } : e;
                      return inRange ? { ...e, isSelected: false } : e;
                    }),
                  };
                })
              );
            }}
            onSelectGroupMissing={async (gIdx) => {
              const g = groups[gIdx];
              if (!g) return;
              const downloaded = await invoke<number[]>("check_existing_downloads", {
                baseFolder: activeBaseFolder,
                playlistFolder: g.folderName,
                isPlaylist: g.isPlaylist,
                entries: g.entries.map((e) => ({
                  index: e.index,
                  title: e.title,
                  duration: e.duration,
                  url: e.url,
                  videoId: e.videoId,
                })),
                subtitlesOnly: mode === "subtitles",
              });
              const dlSet = new Set(downloaded);
              setGroups((prev) =>
                prev.map((grp, idx) =>
                  idx === gIdx
                    ? {
                        ...grp,
                        entries: grp.entries.map((e) => ({
                          ...e,
                          isDownloaded: dlSet.has(e.index),
                          isSelected: !dlSet.has(e.index),
                        })),
                      }
                    : grp
                )
              );
            }}
            onInvertGroupSelection={(gIdx) => {
              setGroups((prev) =>
                prev.map((g, idx) =>
                  idx === gIdx
                    ? { ...g, entries: g.entries.map((e) => ({ ...e, isSelected: !e.isSelected })) }
                    : g
                )
              );
            }}
            onToggleGroupAll={(gIdx, sel) => {
              setGroups((prev) =>
                prev.map((g, i) =>
                  i === gIdx ? { ...g, entries: g.entries.map((e) => ({ ...e, isSelected: sel })) } : g
                )
              );
            }}
            onToggleGroupExpand={(gIdx) => {
              setGroups((prev) => prev.map((g, i) => (i === gIdx ? { ...g, isExpanded: !g.isExpanded } : g)));
            }}
            onSetAllGroupsExpanded={(exp) => {
              setGroups((prev) => prev.map((g) => ({ ...g, isExpanded: exp })));
            }}
            onChangeGroupFolder={(gIdx, folder) => {
              setGroups((prev) => prev.map((g, i) => (i === gIdx ? { ...g, folderName: folder } : g)));
            }}
            onToggleGroupEntry={(gIdx, eIdx, shiftHeld) => {
              setGroups((prev) =>
                prev.map((g, i) => {
                  if (i !== gIdx) return g;
                  const next = [...g.entries];
                  const last = lastGroupClickedRef.current;
                  if (shiftHeld && last && last.groupIdx === gIdx && last.entryIdx < next.length) {
                    const target = next[last.entryIdx].isSelected;
                    const lo = Math.min(last.entryIdx, eIdx);
                    const hi = Math.max(last.entryIdx, eIdx);
                    for (let k = lo; k <= hi; k++) next[k] = { ...next[k], isSelected: target };
                  } else {
                    next[eIdx] = { ...next[eIdx], isSelected: !next[eIdx].isSelected };
                    lastGroupClickedRef.current = { groupIdx: gIdx, entryIdx: eIdx };
                  }
                  return { ...g, entries: next };
                })
              );
            }}
            onDownloadSelected={handleDownloadSelected}
            onOpenSettings={(tab) => setSettingsModal({ open: true, tab })}
          />
        ) : (
          <DownloadsView
            jobs={jobs}
            activeBaseFolder={activeBaseFolder}
            onCancel={async (id) => {
              const target = jobsRef.current.find((j) => j.id === id);
              if (!target) return;
              if (target.state === "queued") {
                const updated = jobsRef.current.map((j) =>
                  j.id === id ? { ...j, state: "cancelled" as const, statusText: "Cancelled" } : j
                );
                jobsRef.current = updated;
                setJobs(updated);
              } else {
                await invoke("cancel_download", { jobId: id });
              }
            }}
            onRetry={(id) => {
              const updated = jobsRef.current.map((j) =>
                j.id === id
                  ? { ...j, state: "queued" as const, progress: 0, statusText: "Waiting…", speedText: "", errorText: null }
                  : j
              );
              pump(updated);
            }}
            onRetryAllFailed={() => {
              const updated = jobsRef.current.map((j) =>
                j.state === "failed"
                  ? { ...j, state: "queued" as const, progress: 0, statusText: "Waiting…", speedText: "", errorText: null }
                  : j
              );
              pump(updated);
            }}
            onClearFinished={() => {
              const updated = jobsRef.current.filter(
                (j) => j.state === "queued" || j.state === "running" || j.state === "processing"
              );
              jobsRef.current = updated;
              setJobs(updated);
            }}
            onOpenFolder={(path) => invoke("open_folder", { path })}
            onRevealFile={(filePath, fallbackDir) => invoke("reveal_file", { filePath, fallbackDir })}
            onOpenSettings={(tab) => setSettingsModal({ open: true, tab })}
            onGoToNew={() => setSection("new")}
          />
        )}
      </main>

      {settingsModal.open && (
        <SettingsModal
          initialTab={settingsModal.tab}
          settings={settings}
          toolStatus={toolStatus}
          isUpdatingTools={isUpdatingTools}
          updateStatusText={updateStatusText}
          onUpdateSettings={updateSettings}
          onUpdateYTDLP={async () => {
            setIsUpdatingTools(true);
            setUpdateStatusText("");
            try {
              const msg = await invoke<string>("update_ytdlp");
              setUpdateStatusText(msg);
              setToolStatus(await invoke<ToolStatus>("get_tool_status"));
            } catch (e) {
              setUpdateStatusText(String(e));
            } finally {
              setIsUpdatingTools(false);
            }
          }}
          onResetYTDLP={async () => {
            setIsUpdatingTools(true);
            try {
              const msg = await invoke<string>("reset_ytdlp");
              setUpdateStatusText(msg);
              setToolStatus(await invoke<ToolStatus>("get_tool_status"));
            } finally {
              setIsUpdatingTools(false);
            }
          }}
          onClose={() => setSettingsModal((prev) => ({ ...prev, open: false }))}
        />
      )}
    </div>
  );
};
