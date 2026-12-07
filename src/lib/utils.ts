import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { API_BASE_URL, DEFAULT_ALLOWED_DOWNLOAD_HOSTS } from "./constants";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Deterministic FNV-1a/DJB2-compatible stable ID from a URL or composite key. */
export function hashString(input: string): string {
  let h = 5381;
  const s = String(input || "");
  for (let i = 0; i < s.length; i++) {
    h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  }
  return (h >>> 0).toString(36);
}

export function stableMediaId(contentUrl: string): string {
  return hashString(contentUrl.trim());
}

export function stableProgressKey(contentUrl: string, episodeId?: string | null): string {
  return hashString(`${contentUrl.trim()}|${episodeId || ""}`);
}

export function decodeHtmlEntities(value: unknown): string {
  if (value == null) return "";
  return String(value)
    .replace(/&ndash;/gi, "–")
    .replace(/&mdash;/gi, "—")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .trim();
}

export function sanitizePlainText(value: unknown, maxLength = 2000): string {
  return decodeHtmlEntities(value)
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/<[^>]*>/g, "")
    .trim()
    .slice(0, maxLength);
}

export function normalizeUrl(value: unknown, origin = API_BASE_URL): string {
  if (!value) return "";
  let raw = String(value).trim();
  if (!raw) return "";
  if (raw.startsWith("//")) raw = `https:${raw}`;
  if (raw.startsWith("/")) {
    try {
      raw = new URL(raw, origin).href;
    } catch {
      return "";
    }
  }
  if (/^http:\/\//i.test(raw)) {
    raw = raw.replace(/^http:/i, "https:");
  }
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "https:") return "";
    return parsed.toString();
  } catch {
    return "";
  }
}

export function normalizeImageUrl(value: unknown, origin = API_BASE_URL): string {
  if (typeof value === "string" && value.startsWith("data:image/")) {
    return value;
  }
  return normalizeUrl(value, origin);
}

export function validateAllowedDownloadUrl(
  value: string,
  allowlist: string[] = DEFAULT_ALLOWED_DOWNLOAD_HOSTS
): { valid: boolean; url: string; reason?: string } {
  const trimmed = value.trim();
  if (!trimmed) return { valid: true, url: "" };
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, url: "", reason: "Download URL is not valid." };
  }
  if (parsed.protocol !== "https:") {
    return { valid: false, url: "", reason: "Download URL must use HTTPS." };
  }
  const normalizedHosts = allowlist.map((h) => h.trim().toLowerCase()).filter(Boolean);
  const host = parsed.hostname.toLowerCase();
  const matched = normalizedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`));
  if (!matched) {
    return { valid: false, url: "", reason: `Host ${parsed.hostname} is not in the download allowlist.` };
  }
  return { valid: true, url: parsed.toString() };
}

export function cleanDisplayTitle(title: string): string {
  const decoded = decodeHtmlEntities(title);
  const cleaned = decoded.replace(/\s*\[[^\]]*\]\s*/g, " ").replace(/\s+/g, " ").trim();
  return cleaned || decoded;
}

export function isSeriesType(type?: string | null): boolean {
  const t = String(type || "").toLowerCase();
  return t.includes("series") || t.includes("drama") || t.includes("anime") || t.includes("tv") || t.includes("natok");
}

export function mediaTypeLabel(type?: string | null): string {
  const t = String(type || "").toLowerCase();
  if (t.includes("movie")) return "Movie";
  if (t.includes("anime")) return "Anime";
  if (t.includes("natok")) return "Natok";
  if (t.includes("drama")) return "Drama";
  if (t.includes("series") || t.includes("tv")) return "Series";
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : "Title";
}

export function shortQuality(quality?: string | null): string {
  if (!quality) return "";
  const s = String(quality);
  if (/4k|2160/i.test(s)) return "4K";
  if (/1080/i.test(s)) return "1080p";
  if (/720/i.test(s)) return "720p";
  if (/480|360/i.test(s)) return "480p";
  return s.split("•")[0].trim().slice(0, 14);
}

export function qualityRank(quality?: string | null): number {
  const s = String(quality || "");
  if (/4k|2160/i.test(s)) return 4;
  if (/1080/i.test(s)) return 3;
  if (/720/i.test(s)) return 2;
  if (/480|360/i.test(s)) return 1;
  return 0;
}

export function formatPlaybackTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) return `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function getYoutubeId(trailerYoutubeId?: string | null, trailerUrl?: string | null): string {
  const direct = String(trailerYoutubeId || "").trim();
  if (/^[A-Za-z0-9_-]{6,20}$/.test(direct)) return direct;
  const match = String(trailerUrl || "").match(/(?:youtu\.be\/|v=|embed\/|shorts\/)([A-Za-z0-9_-]{6,20})/);
  return match ? match[1] : "";
}

export function isAdultCatalogueItem(title: string, sectionTitle = ""): boolean {
  const text = `${sectionTitle} ${title}`.toLowerCase();
  return /18\+|adult|xxx|porn/.test(text);
}

export function toIsoStringSafe(value: unknown): string | null {
  if (!value) return null;
  if (typeof value === "string") {
    const d = new Date(value);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime()) ? value.toISOString() : null;
  }
  if (typeof value === "object") {
    const maybe = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof maybe.toDate === "function") {
      const d = maybe.toDate();
      return Number.isFinite(d.getTime()) ? d.toISOString() : null;
    }
    const secs = typeof maybe.seconds === "number" ? maybe.seconds : maybe._seconds;
    if (typeof secs === "number") {
      return new Date(secs * 1000).toISOString();
    }
  }
  return null;
}
