import crypto from "node:crypto";
import { API_BASE_URL, CACHE_TTL_MS, GITHUB_RELEASES_URL, TMDB_API_BASE } from "@/lib/constants";
import {
  normalizeDetailsResponse,
  normalizeEpisodesResponse,
  normalizeHomeResponse,
  normalizeOttResponse,
  normalizeSearchResponse,
  normalizeStreamsResponse,
  type DetailsResponse,
  type EpisodesResponse,
  type HomeResponse,
  type SearchResponse,
  type StreamsResponse
} from "@/lib/schemas/catalogue";

export class UpstreamApiError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 502, code = "UPSTREAM_ERROR") {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface CacheEntry<T> {
  data: T;
  fetchedAt: number;
}

const serverCache = new Map<string, CacheEntry<unknown>>();

export function clearCatalogueServerCache() {
  serverCache.clear();
}

async function fetchJsonWithRetry(url: string, opts?: { cacheKey?: string; ttlMs?: number; force?: boolean; timeoutMs?: number }) {
  const cacheKey = opts?.cacheKey;
  const ttlMs = opts?.ttlMs || 0;
  if (cacheKey && ttlMs > 0 && !opts?.force) {
    const hit = serverCache.get(cacheKey);
    if (hit && Date.now() - hit.fetchedAt < ttlMs) {
      return { data: hit.data, cached: true, stale: false };
    }
  }

  let lastError: UpstreamApiError | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts?.timeoutMs || 20000);
    try {
      const res = await fetch(url, {
        method: "GET",
        headers: {
          Accept: "application/json, text/plain, */*",
          "Accept-Language": "en-US,en;q=0.9",
          "User-Agent":
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        },
        signal: controller.signal,
        cache: "no-store"
      });
      clearTimeout(timer);
      if (!res.ok) {
        const msg =
          res.status === 429
            ? "Catalogue service is rate limited. Please retry shortly."
            : res.status === 404
              ? "Title not found on source catalogue."
              : `Catalogue request failed (HTTP ${res.status}).`;
        lastError = new UpstreamApiError(msg, res.status, res.status === 429 ? "RATE_LIMITED" : "UPSTREAM_HTTP");
        if ((res.status === 429 || res.status >= 500) && attempt < 2) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
          continue;
        }
        break;
      }
      const json = await res.json();
      if (cacheKey && ttlMs > 0) {
        serverCache.set(cacheKey, { data: json, fetchedAt: Date.now() });
        if (serverCache.size > 400) {
          const oldestKey = serverCache.keys().next().value;
          if (oldestKey) serverCache.delete(oldestKey);
        }
      }
      return { data: json, cached: false, stale: false };
    } catch (err) {
      clearTimeout(timer);
      const isTimeout = err instanceof Error && err.name === "AbortError";
      lastError = new UpstreamApiError(
        isTimeout ? "Upstream catalogue request timed out." : "Network error reaching catalogue service.",
        isTimeout ? 504 : 502,
        isTimeout ? "UPSTREAM_TIMEOUT" : "UPSTREAM_NETWORK"
      );
      if (attempt < 2) {
        await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        continue;
      }
    }
  }

  if (cacheKey) {
    const staleHit = serverCache.get(cacheKey);
    if (staleHit) {
      return { data: staleHit.data, cached: true, stale: true };
    }
  }
  throw lastError || new UpstreamApiError("Could not reach upstream catalogue.");
}

export function isUpstreamWafOrTransient(err: UpstreamApiError): boolean {
  return err.status === 403 || err.status === 429 || err.status >= 500;
}

export async function fetchHomeCatalogue(ott?: string | null, force = false): Promise<{
  data: HomeResponse | ReturnType<typeof normalizeOttResponse>;
  cached: boolean;
  stale: boolean;
}> {
  const url = new URL("home", API_BASE_URL);
  if (ott) url.searchParams.set("ott", ott);
  const res = await fetchJsonWithRetry(url.toString(), {
    cacheKey: ott ? `home:ott:${ott}` : "home",
    ttlMs: CACHE_TTL_MS.home,
    force
  });
  return {
    data: ott ? normalizeOttResponse(res.data) : normalizeHomeResponse(res.data),
    cached: res.cached,
    stale: res.stale
  };
}

export async function fetchDetailsCatalogue(contentUrl: string, force = false): Promise<{
  data: DetailsResponse;
  cached: boolean;
  stale: boolean;
}> {
  const url = new URL("details", API_BASE_URL);
  url.searchParams.set("url", contentUrl);
  const res = await fetchJsonWithRetry(url.toString(), {
    cacheKey: `details:${contentUrl}`,
    ttlMs: CACHE_TTL_MS.details,
    force
  });
  const normalized = normalizeDetailsResponse(res.data);
  if (!normalized.url) normalized.url = contentUrl;
  return { data: normalized, cached: res.cached, stale: res.stale };
}

export async function fetchEpisodesCatalogue(
  contentUrl: string,
  season?: string | null,
  force = false
): Promise<{ data: EpisodesResponse; cached: boolean; stale: boolean }> {
  const url = new URL("episodes", API_BASE_URL);
  url.searchParams.set("url", contentUrl);
  if (season) url.searchParams.set("season", season);
  const res = await fetchJsonWithRetry(url.toString(), {
    cacheKey: `episodes:${contentUrl}:${season || "all"}`,
    ttlMs: CACHE_TTL_MS.episodes,
    force
  });
  return { data: normalizeEpisodesResponse(res.data), cached: res.cached, stale: res.stale };
}

export async function fetchStreamsCatalogue(
  contentUrl: string,
  ep = "0",
  force = false
): Promise<{ data: StreamsResponse; cached: boolean; stale: boolean }> {
  const url = new URL("streams", API_BASE_URL);
  url.searchParams.set("url", contentUrl);
  url.searchParams.set("ep", ep || "0");
  const res = await fetchJsonWithRetry(url.toString(), {
    cacheKey: `streams:${contentUrl}:${ep || "0"}`,
    ttlMs: CACHE_TTL_MS.streams,
    force
  });
  return { data: normalizeStreamsResponse(res.data), cached: res.cached, stale: res.stale };
}

export async function fetchSearchCatalogue(query: string): Promise<SearchResponse> {
  const url = new URL("search", API_BASE_URL);
  url.searchParams.set("q", query);
  const res = await fetchJsonWithRetry(url.toString(), { timeoutMs: 18000 });
  return normalizeSearchResponse(res.data);
}

export interface TmdbEnrichmentResult {
  configured: boolean;
  status: "OK" | "BLOCKED" | "NOT_FOUND" | "ERROR";
  reason?: string;
  tmdbId?: number;
  mediaType?: "movie" | "tv";
  tmdbRating?: number;
  voteCount?: number;
  overview?: string;
  posterUrl?: string;
  backdropUrl?: string;
  trailerYoutubeId?: string;
  credits?: Array<{ name: string; role: string; image: string }>;
  recommendations?: Array<{ id: number; title: string; posterUrl: string; rating: string; releaseYear: string }>;
}

export async function fetchTmdbEnrichment(query: string, type: "movie" | "series" = "movie", year?: string): Promise<TmdbEnrichmentResult> {
  const apiKey = process.env.TMDB_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      status: "BLOCKED",
      reason: "TMDB_API_KEY is not configured on the server."
    };
  }
  const cleanQuery = query.replace(/\(\d{4}\).*$/, "").replace(/\[[^\]]*\]/g, "").trim();
  const kind = type === "series" ? "tv" : "movie";
  const searchUrl = new URL(`search/${kind}`, TMDB_API_BASE);
  searchUrl.searchParams.set("api_key", apiKey);
  searchUrl.searchParams.set("query", cleanQuery);
  if (year && /^\d{4}$/.test(year)) {
    searchUrl.searchParams.set(kind === "movie" ? "year" : "first_air_date_year", year);
  }
  try {
    const sRes = await fetch(searchUrl.toString(), { signal: AbortSignal.timeout(10000), cache: "no-store" });
    if (!sRes.ok) {
      return { configured: true, status: "ERROR", reason: `TMDb search failed (HTTP ${sRes.status}).` };
    }
    const sJson = (await sRes.json()) as { results?: Array<Record<string, unknown>> };
    const hit = sJson.results?.[0];
    if (!hit || !hit.id) {
      return { configured: true, status: "NOT_FOUND", reason: "No matching TMDb entry found." };
    }
    const detailUrl = new URL(`${kind}/${hit.id}`, TMDB_API_BASE);
    detailUrl.searchParams.set("api_key", apiKey);
    detailUrl.searchParams.set("append_to_response", "credits,videos,recommendations");
    const dRes = await fetch(detailUrl.toString(), { signal: AbortSignal.timeout(10000), cache: "no-store" });
    if (!dRes.ok) {
      return { configured: true, status: "ERROR", reason: `TMDb details failed (HTTP ${dRes.status}).` };
    }
    const d = (await dRes.json()) as Record<string, any>;
    const videos = Array.isArray(d.videos?.results) ? d.videos.results : [];
    const trailer = videos.find((v: any) => v.site === "YouTube" && v.type === "Trailer") || videos.find((v: any) => v.site === "YouTube");
    return {
      configured: true,
      status: "OK",
      tmdbId: Number(d.id),
      mediaType: kind,
      tmdbRating: typeof d.vote_average === "number" ? Number(d.vote_average.toFixed(1)) : undefined,
      voteCount: typeof d.vote_count === "number" ? d.vote_count : undefined,
      overview: typeof d.overview === "string" ? d.overview : undefined,
      posterUrl: d.poster_path ? `https://image.tmdb.org/t/p/w500${d.poster_path}` : undefined,
      backdropUrl: d.backdrop_path ? `https://image.tmdb.org/t/p/w1280${d.backdrop_path}` : undefined,
      trailerYoutubeId: trailer?.key || undefined,
      credits: Array.isArray(d.credits?.cast)
        ? d.credits.cast.slice(0, 12).map((c: any) => ({
            name: String(c.name || ""),
            role: String(c.character || ""),
            image: c.profile_path ? `https://image.tmdb.org/t/p/w185${c.profile_path}` : ""
          }))
        : [],
      recommendations: Array.isArray(d.recommendations?.results)
        ? d.recommendations.results.slice(0, 8).map((r: any) => ({
            id: Number(r.id),
            title: String(r.title || r.name || ""),
            posterUrl: r.poster_path ? `https://image.tmdb.org/t/p/w342${r.poster_path}` : "",
            rating: typeof r.vote_average === "number" ? r.vote_average.toFixed(1) : "",
            releaseYear: String(r.release_date || r.first_air_date || "").slice(0, 4)
          }))
        : []
    };
  } catch (err) {
    return {
      configured: true,
      status: "ERROR",
      reason: err instanceof Error ? err.message : "TMDb lookup error."
    };
  }
}

export interface GithubReleaseAsset {
  name: string;
  size: number;
  downloadUrl: string;
  contentType: string;
}

export interface GithubReleaseRecord {
  id: number;
  tagName: string;
  name: string;
  prerelease: boolean;
  publishedAt: string;
  htmlUrl: string;
  body: string;
  assets: GithubReleaseAsset[];
  apkUrl: string | null;
  sha256AssetUrl: string | null;
  releaseJsonUrl: string | null;
}

export async function fetchGithubReleases(): Promise<GithubReleaseRecord[]> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "CineDheu-Web/2.0"
  };
  if (process.env.GITHUB_TOKEN?.trim()) {
    headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN.trim()}`;
  }
  const res = await fetch(`${GITHUB_RELEASES_URL}?per_page=20`, {
    headers,
    signal: AbortSignal.timeout(12000),
    cache: "no-store"
  });
  if (!res.ok) {
    throw new UpstreamApiError(`GitHub releases failed (HTTP ${res.status}).`, res.status, "GITHUB_ERROR");
  }
  const list = (await res.json()) as Array<Record<string, any>>;
  return list.map((r) => {
    const assets: GithubReleaseAsset[] = (Array.isArray(r.assets) ? r.assets : []).map((a: any) => ({
      name: String(a.name || ""),
      size: Number(a.size || 0),
      downloadUrl: String(a.browser_download_url || ""),
      contentType: String(a.content_type || "")
    }));
    const apk = assets.find((a) => /\.apk$/i.test(a.name));
    const sha = assets.find((a) => /\.sha256$/i.test(a.name));
    const rj = assets.find((a) => a.name.toLowerCase() === "release.json");
    return {
      id: Number(r.id),
      tagName: String(r.tag_name || ""),
      name: String(r.name || r.tag_name || ""),
      prerelease: Boolean(r.prerelease),
      publishedAt: String(r.published_at || r.created_at || ""),
      htmlUrl: String(r.html_url || ""),
      body: String(r.body || ""),
      assets,
      apkUrl: apk?.downloadUrl || null,
      sha256AssetUrl: sha?.downloadUrl || null,
      releaseJsonUrl: rj?.downloadUrl || null
    };
  });
}

export async function verifyGithubReleaseMetadata(release: GithubReleaseRecord): Promise<{
  sha256Expected: string | null;
  releaseManifest: Record<string, unknown> | null;
  apkHashVerified: boolean;
  apkSizeBytes: number | null;
  signingFingerprint: string | null;
  notes: string[];
}> {
  const notes: string[] = [];
  let sha256Expected: string | null = null;
  let releaseManifest: Record<string, unknown> | null = null;
  let apkHashVerified = false;
  let apkSizeBytes: number | null = null;
  let signingFingerprint: string | null = null;

  if (release.sha256AssetUrl) {
    try {
      const r = await fetch(release.sha256AssetUrl, { signal: AbortSignal.timeout(10000), cache: "no-store" });
      if (r.ok) {
        const text = (await r.text()).trim();
        const match = text.match(/([a-f0-9]{64})/i);
        if (match) sha256Expected = match[1].toLowerCase();
      }
    } catch {
      notes.push("Could not download .sha256 file.");
    }
  } else {
    notes.push("No .sha256 asset attached to release.");
  }

  if (release.releaseJsonUrl) {
    try {
      const r = await fetch(release.releaseJsonUrl, { signal: AbortSignal.timeout(10000), cache: "no-store" });
      if (r.ok) {
        releaseManifest = (await r.json()) as Record<string, unknown>;
        if (typeof releaseManifest.signingCertSha256 === "string") {
          signingFingerprint = releaseManifest.signingCertSha256;
        } else if (typeof releaseManifest.signingCertificate === "string") {
          signingFingerprint = releaseManifest.signingCertificate;
        } else {
          notes.push("release.json does not specify a signingCertSha256 field.");
        }
      }
    } catch {
      notes.push("Could not parse release.json manifest.");
    }
  }

  const apkAsset = release.assets.find((a) => /\.apk$/i.test(a.name));
  if (apkAsset) {
    apkSizeBytes = apkAsset.size;
    // Perform full SHA-256 verification only when asset size is reasonable (< 120MB) and expected hash exists
    if (sha256Expected && apkAsset.size > 0 && apkAsset.size <= 120 * 1024 * 1024) {
      try {
        const res = await fetch(apkAsset.downloadUrl, { signal: AbortSignal.timeout(30000), cache: "no-store" });
        if (res.ok) {
          const buf = Buffer.from(await res.arrayBuffer());
          const actual = crypto.createHash("sha256").update(buf).digest("hex").toLowerCase();
          apkHashVerified = actual === sha256Expected;
          if (!apkHashVerified) {
            notes.push(`SHA-256 mismatch: expected ${sha256Expected}, got ${actual}.`);
          }
        }
      } catch {
        notes.push("APK download timed out during SHA-256 verification.");
      }
    }
  }

  return {
    sha256Expected,
    releaseManifest,
    apkHashVerified,
    apkSizeBytes,
    signingFingerprint,
    notes
  };
}
