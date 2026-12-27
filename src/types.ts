export type MediaMode = "video" | "audio" | "subtitles";
export type VideoQuality = "best" | "2160p" | "1440p" | "1080p" | "720p" | "480p" | "360p";
export type AudioQuality = "0" | "192" | "128";
export type VideoFormatPref = "compatibleMP4" | "highestQuality";
export type CookieSourceType = "None" | "Browser" | "File" | "Text";
export type SettingsTab = "general" | "cookies" | "engine" | "about";
export type SidebarSection = "new" | "downloads";

export interface VideoEntry {
  index: number;
  title: string;
  duration: number | null;
  url: string;
  videoId: string | null;
  isSelected: boolean;
  isDownloaded: boolean;
}

export interface FetchedSource {
  title: string;
  isPlaylist: boolean;
  entries: Omit<VideoEntry, "isSelected" | "isDownloaded">[];
}

export interface SourceGroup {
  id: string;
  sourceURL: string;
  title: string;
  folderName: string;
  isPlaylist: boolean;
  entries: VideoEntry[];
  isExpanded: boolean;
  error: string | null;
}

export interface ParsedLinkItem {
  url: string;
  suggestedFolder: string | null;
}

export interface ToolStatus {
  ytdlpVersion: string;
  hasFfmpeg: boolean;
  hasDeno: boolean;
  defaultDownloadFolder: string;
  platform: string;
}

export interface CookieConfig {
  source: CookieSourceType;
  browser: string;
  filePath: string;
  manualText: string;
}

export interface GoogleDriveAccount {
  email: string;
  rootPath: string;
  preferredStartPath: string;
}

export type JobState = "queued" | "running" | "processing" | "done" | "failed" | "cancelled";

export interface DownloadJob {
  id: string;
  entry: VideoEntry;
  mode: MediaMode;
  directory: string;
  filePrefix: string;
  subtitleLanguage: string | null;
  formatPreference: VideoFormatPref;
  videoQuality: VideoQuality;
  audioQuality: AudioQuality;
  state: JobState;
  progress: number;
  statusText: string;
  speedText: string;
  errorText: string | null;
  outputPath: string | null;
}

export interface JobEventPayload {
  jobId: string;
  state: JobState;
  progress: number;
  statusText: string;
  speedText: string;
  errorText: string | null;
  outputPath: string | null;
}

export interface AppSettings {
  maxParallel: number;
  downloadFolder: string;
  saveToGoogleDrive: boolean;
  googleDriveFolder: string;
  evictLocalAfterDriveUpload: boolean;
  videoFormat: VideoFormatPref;
  videoQuality: VideoQuality;
  audioQuality: AudioQuality;
  autoUpdateYTDLP: boolean;
  subsEnabled: boolean;
  subLang: string;
  cookies: CookieConfig;
}

export const VIDEO_QUALITIES: { value: VideoQuality; label: string; short: string }[] = [
  { value: "best", label: "Best Available", short: "Best" },
  { value: "2160p", label: "4K (2160p)", short: "4K" },
  { value: "1440p", label: "2K (1440p)", short: "2K" },
  { value: "1080p", label: "1080p (Full HD)", short: "1080p" },
  { value: "720p", label: "720p (HD)", short: "720p" },
  { value: "480p", label: "480p", short: "480p" },
  { value: "360p", label: "360p", short: "360p" },
];

export const AUDIO_QUALITIES: { value: AudioQuality; label: string; short: string }[] = [
  { value: "0", label: "Best (320 kbps)", short: "320k" },
  { value: "192", label: "High (192 kbps)", short: "192k" },
  { value: "128", label: "Standard (128 kbps)", short: "128k" },
];

export const SUPPORTED_BROWSERS: { value: string; label: string }[] = [
  { value: "chrome", label: "Google Chrome" },
  { value: "safari", label: "Safari (macOS)" },
  { value: "firefox", label: "Firefox" },
  { value: "brave", label: "Brave" },
  { value: "edge", label: "Microsoft Edge" },
  { value: "arc", label: "Arc" },
  { value: "opera", label: "Opera" },
  { value: "vivaldi", label: "Vivaldi" },
];

export const SUBTITLE_LANGUAGES: { code: string; name: string }[] = [
  { code: "en", name: "English" },
  { code: "hi", name: "Hindi" },
  { code: "es", name: "Spanish" },
  { code: "fr", name: "French" },
  { code: "de", name: "German" },
  { code: "pt", name: "Portuguese" },
  { code: "it", name: "Italian" },
  { code: "nl", name: "Dutch" },
  { code: "ru", name: "Russian" },
  { code: "ja", name: "Japanese" },
  { code: "ko", name: "Korean" },
  { code: "zh-Hans", name: "Chinese (Simplified)" },
  { code: "zh-Hant", name: "Chinese (Traditional)" },
  { code: "ar", name: "Arabic" },
  { code: "tr", name: "Turkish" },
  { code: "id", name: "Indonesian" },
  { code: "bn", name: "Bengali" },
  { code: "ta", name: "Tamil" },
  { code: "te", name: "Telugu" },
  { code: "mr", name: "Marathi" },
  { code: "ur", name: "Urdu" },
];
