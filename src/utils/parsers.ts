import { ParsedLinkItem } from "../types";

function isValidHTTPURL(str: string): boolean {
  const s = str.trim();
  try {
    const u = new URL(s);
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

export function parseTextURLs(text: string): ParsedLinkItem[] {
  const tokens = text.split(/[,;\n\r]+/);
  const seen = new Set<string>();
  const results: ParsedLinkItem[] = [];

  for (const raw of tokens) {
    const cleaned = raw.trim().replace(/^["']|["']$/g, "");
    if (!isValidHTTPURL(cleaned)) continue;
    if (!seen.has(cleaned)) {
      seen.add(cleaned);
      results.push({ url: cleaned, suggestedFolder: null });
    }
  }
  return results;
}

function splitCSVRow(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function parseCSVContent(content: string): ParsedLinkItem[] {
  const lines = content.split(/\r?\n/);
  const seen = new Set<string>();
  const results: ParsedLinkItem[] = [];
  let folderColIndex: number | null = null;

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;

    const cols = splitCSVRow(trimmed);

    if (i === 0 && !cols.some((c) => isValidHTTPURL(c))) {
      cols.forEach((col, idx) => {
        const lower = col.toLowerCase();
        if (["folder", "subfolder", "playlist_name", "name"].includes(lower)) {
          folderColIndex = idx;
        }
      });
      continue;
    }

    const urlsInRow = cols.filter((c) => isValidHTTPURL(c));
    if (urlsInRow.length === 0) continue;

    let suggestedFolder: string | null = null;
    if (folderColIndex !== null && folderColIndex < cols.length) {
      const candidate = cols[folderColIndex].trim();
      if (candidate && !isValidHTTPURL(candidate)) {
        suggestedFolder = candidate;
      }
    }

    for (const url of urlsInRow) {
      if (!seen.has(url)) {
        seen.add(url);
        results.push({
          url,
          suggestedFolder: urlsInRow.length === 1 ? suggestedFolder : null,
        });
      }
    }
  }

  return results;
}

export function parseRange(input: string, maxIndex: number): Set<number> {
  const result = new Set<number>();
  if (maxIndex <= 0) return result;
  const parts = input.split(/[,;\s]+/).map((p) => p.trim()).filter(Boolean);

  for (const part of parts) {
    if (part.includes("-")) {
      const [aStr, bStr] = part.split("-", 2);
      const a = aStr ? parseInt(aStr, 10) : 1;
      const b = bStr ? parseInt(bStr, 10) : maxIndex;
      if (!Number.isNaN(a) && !Number.isNaN(b)) {
        const lo = Math.max(1, Math.min(a, b));
        const hi = Math.min(maxIndex, Math.max(a, b));
        for (let k = lo; k <= hi; k++) result.add(k);
      }
    } else {
      const n = parseInt(part, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= maxIndex) {
        result.add(n);
      }
    }
  }
  return result;
}

export function formatDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return "";
  const total = Math.round(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad2 = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  return h > 0 ? `${h}:${pad2(m)}:${pad2(s)}` : `${m}:${pad2(s)}`;
}

export function safeName(s: string, fallback = "Playlist"): string {
  let mapped = s
    .replace(/[/:\\*?"<>|\x00-\x1f]/g, "-")
    .trim()
    .replace(/^\.+/, "");
  if (mapped.length > 120) mapped = mapped.slice(0, 120).trim();
  return mapped || fallback;
}

export function zeroPad(n: number, width: number): string {
  const s = String(n);
  return s.length >= width ? s : "0".repeat(width - s.length) + s;
}

export function isBotOrAuthError(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes("sign in to confirm you’re not a bot") ||
    lower.includes("sign in to confirm you're not a bot") ||
    lower.includes("--cookies-from-browser") ||
    lower.includes("--cookies") ||
    lower.includes("bot detection") ||
    lower.includes("confirm you're not a bot") ||
    lower.includes("confirm your age")
  );
}

export function friendlyCloudPath(path: string): string {
  const marker = "/Library/CloudStorage/";
  const idx = path.indexOf(marker);
  if (idx !== -1) {
    return path.slice(idx + marker.length).replace("GoogleDrive-", "Drive: ");
  }
  return path;
}
