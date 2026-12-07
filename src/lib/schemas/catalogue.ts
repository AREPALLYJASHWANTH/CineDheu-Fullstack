import { z } from "zod";
import { decodeHtmlEntities, hashString, normalizeImageUrl, normalizeUrl } from "../utils";

const optStr = z.union([z.string(), z.number(), z.null(), z.undefined()]).transform((v) =>
  v == null ? "" : decodeHtmlEntities(String(v))
);

const optNum = z
  .union([z.number(), z.string(), z.null(), z.undefined()])
  .transform((v) => {
    if (typeof v === "number" && Number.isFinite(v)) return v;
    if (typeof v === "string") {
      const n = Number(v.replace(/[^0-9.-]/g, ""));
      return Number.isFinite(n) ? n : undefined;
    }
    return undefined;
  });

const optBool = z
  .union([z.boolean(), z.number(), z.string(), z.null(), z.undefined()])
  .transform((v) => v === true || v === "true" || v === 1 || v === "1");

export const RawCatalogueItemSchema = z.object({
  title: optStr.optional(),
  name: optStr.optional(),
  link: optStr.optional(),
  url: optStr.optional(),
  image: optStr.optional(),
  poster: optStr.optional(),
  posterUrl: optStr.optional(),
  backdrop: optStr.optional(),
  type: optStr.optional(),
  mediaType: optStr.optional(),
  quality: optStr.optional(),
  language: optStr.optional(),
  views: optStr.optional(),
  upload_time: optStr.optional(),
  uploadTime: optStr.optional(),
  is_pinned: optBool.optional(),
  isPinned: optBool.optional(),
  season_tag: optStr.optional(),
  seasonTag: optStr.optional(),
  episode_tag: optStr.optional(),
  episodeTag: optStr.optional(),
  rating: optStr.optional(),
  source: optStr.optional()
}).passthrough();

export interface CatalogueItem {
  id: string;
  title: string;
  link: string;
  image: string;
  backdrop?: string;
  type: string;
  quality: string;
  language: string;
  views: string;
  uploadTime: string;
  isPinned: boolean;
  seasonTag: string;
  episodeTag: string;
  rating: string;
  source: string;
  synopsis?: string;
  featured?: boolean;
  hidden?: boolean;
  accessLevel?: "free" | "vip_only";
}

export interface OttPlatform {
  name: string;
  slug: string;
  url: string;
  logoUrl: string;
  accessLevel?: "free" | "vip_only";
}

export interface CategoryLink {
  name: string;
  url: string;
  accessLevel?: "free" | "vip_only";
}

export interface HomeSection {
  id: string;
  title: string;
  viewMore: string;
  count: number;
  items: CatalogueItem[];
  accessLevel?: "free" | "vip_only";
}

export interface HomeResponse {
  source: string;
  url: string;
  totalSections?: number;
  ottAllUrl: string;
  ottPlatforms: OttPlatform[];
  sections: HomeSection[];
  genres: CategoryLink[];
  languages: CategoryLink[];
}

export interface CastMember {
  name: string;
  role: string;
  image: string;
  link: string;
}

export interface CommunityVerdict {
  score?: number;
  scoreLabel: string;
  label: string;
  totalVotes?: number;
  mustWatch?: number;
  good?: number;
  average?: number;
}

export interface DetailsResponse {
  source: string;
  url: string;
  title: string;
  subtitle: string;
  tagline: string;
  type: string;
  status: string;
  poster: string;
  backdrop: string;
  synopsis: string;
  rating: string;
  tmdbRating: string;
  voteCount?: number;
  releaseYear: string;
  releaseDate: string;
  duration: string;
  certification: string;
  director: string;
  studios: string[];
  quality: string;
  resolution: string;
  country: string;
  totalEpisodes?: number;
  totalSeasons?: number;
  seasonTag: string;
  genres: string[];
  languages: string[];
  trailerYoutubeId: string;
  trailerUrl: string;
  cast: CastMember[];
  screenshots: string[];
  related: CatalogueItem[];
  communityVerdict: CommunityVerdict | null;
  accessLevel?: "free" | "vip_only";
  vipLocked?: boolean;
}

export interface Episode {
  id: string;
  epNum: string;
  season: string;
  title: string;
  link: string;
  image: string;
  sourcesCount?: number;
  accessLevel?: "free" | "vip_only";
}

export interface Season {
  name: string;
  seasonNum: string;
  episodeCount: number;
  episodes: Episode[];
  accessLevel?: "free" | "vip_only";
}

export interface EpisodesResponse {
  source: string;
  metadata: DetailsResponse | null;
  seasons: Season[];
  episodes: Episode[];
  vipLocked?: boolean;
}

export interface ExternalSubtitle {
  label: string;
  language: string;
  url: string;
  format: string;
}

export interface ExternalAudio {
  label: string;
  language: string;
  url: string;
}

export interface StreamItem {
  server: string;
  language: string;
  quality: string;
  type: string;
  fileName: string;
  fileSize: string;
  fileSizeBytes?: number;
  link: string;
  downloadUrl: string;
  externalAudio: ExternalAudio[];
  subtitles: ExternalSubtitle[];
  isBypassed: boolean;
}

export interface DownloadItem {
  server: string;
  language: string;
  quality: string;
  fileName: string;
  fileSize: string;
  link: string;
  isDirect: boolean;
}

export interface StreamsResponse {
  title: string;
  episodeId: string;
  posterImage: string;
  thumbnailImage: string;
  metadata: DetailsResponse | null;
  subtitles: ExternalSubtitle[];
  streams: StreamItem[];
  downloads: DownloadItem[];
  vipLocked?: boolean;
  accessLevel?: "free" | "vip_only";
}

export interface SearchResponse {
  source: string;
  query: string;
  total?: number;
  results: CatalogueItem[];
}

export function normalizeCatalogueItem(raw: unknown): CatalogueItem | null {
  const parsed = RawCatalogueItemSchema.safeParse(raw);
  if (!parsed.success) return null;
  const r = parsed.data;
  const link = normalizeUrl(r.link || r.url);
  const title = r.title || r.name || "";
  if (!link || !title) return null;
  return {
    id: hashString(link),
    title,
    link,
    image: normalizeImageUrl(r.image || r.poster || r.posterUrl),
    backdrop: normalizeImageUrl(r.backdrop),
    type: (r.type || r.mediaType || "").toLowerCase(),
    quality: r.quality || "",
    language: r.language || "",
    views: r.views || "",
    uploadTime: r.uploadTime || r.upload_time || "",
    isPinned: Boolean(r.isPinned ?? r.is_pinned),
    seasonTag: r.seasonTag || r.season_tag || "",
    episodeTag: r.episodeTag || r.episode_tag || "",
    rating: r.rating || "",
    source: r.source || ""
  };
}

export function dedupeByLink(items: CatalogueItem[]): CatalogueItem[] {
  const seen = new Set<string>();
  const out: CatalogueItem[] = [];
  for (const item of items) {
    if (!item.link || seen.has(item.link)) continue;
    seen.add(item.link);
    out.push(item);
  }
  return out;
}

const RawHomeSchema = z.object({
  source: optStr.optional(),
  url: optStr.optional(),
  total_sections: optNum.optional(),
  totalSections: optNum.optional(),
  ott_all_url: optStr.optional(),
  ottAllUrl: optStr.optional(),
  ott_platforms: z.array(z.any()).optional(),
  ottPlatforms: z.array(z.any()).optional(),
  sections: z.array(z.any()).optional(),
  genres: z.array(z.any()).optional(),
  languages: z.array(z.any()).optional(),
  results: z.array(z.any()).optional(),
  ott: optStr.optional(),
  total: optNum.optional()
}).passthrough();

export function normalizeHomeResponse(raw: unknown): HomeResponse {
  const parsed = RawHomeSchema.safeParse(raw ?? {});
  const r = parsed.success ? parsed.data : {};

  const sections: HomeSection[] = (Array.isArray(r.sections) ? r.sections : [])
    .map((sec) => {
      if (!sec || typeof sec !== "object") return null;
      const items = dedupeByLink(
        (Array.isArray(sec.items) ? sec.items : [])
          .map(normalizeCatalogueItem)
          .filter((x: CatalogueItem | null): x is CatalogueItem => x !== null)
      );
      if (!items.length) return null;
      const title = decodeHtmlEntities(sec.title) || "Untitled";
      return {
        id: decodeHtmlEntities(sec.id) || hashString(title),
        title,
        viewMore: normalizeUrl(sec.view_more || sec.viewMore),
        count: Number(sec.count) || items.length,
        items
      };
    })
    .filter((x): x is HomeSection => x !== null);

  const ottPlatforms: OttPlatform[] = (Array.isArray(r.ott_platforms || r.ottPlatforms) ? (r.ott_platforms || r.ottPlatforms)! : [])
    .map((p) => {
      if (!p || typeof p !== "object") return null;
      const name = decodeHtmlEntities(p.name);
      const slug = decodeHtmlEntities(p.slug);
      if (!name || !slug) return null;
      return {
        name,
        slug,
        url: normalizeUrl(p.url),
        logoUrl: normalizeImageUrl(p.logoUrl || p.logo)
      };
    })
    .filter((x): x is OttPlatform => x !== null);

  const normalizeCats = (arr: unknown): CategoryLink[] =>
    (Array.isArray(arr) ? arr : [])
      .map((c) => {
        if (!c || typeof c !== "object") return null;
        const name = decodeHtmlEntities((c as { name?: string }).name);
        const url = normalizeUrl((c as { url?: string }).url);
        if (!name || !url) return null;
        return { name, url };
      })
      .filter((x): x is CategoryLink => x !== null);

  return {
    source: r.source || "",
    url: normalizeUrl(r.url),
    totalSections: r.totalSections ?? r.total_sections,
    ottAllUrl: normalizeUrl(r.ottAllUrl || r.ott_all_url),
    ottPlatforms,
    sections,
    genres: normalizeCats(r.genres),
    languages: normalizeCats(r.languages)
  };
}

export function normalizeOttResponse(raw: unknown): { source: string; ott: string; total?: number; results: CatalogueItem[] } {
  const parsed = RawHomeSchema.safeParse(raw ?? {});
  const r = parsed.success ? parsed.data : {};
  const results = dedupeByLink(
    (Array.isArray(r.results) ? r.results : [])
      .map(normalizeCatalogueItem)
      .filter((x): x is CatalogueItem => x !== null)
  );
  return {
    source: r.source || "",
    ott: r.ott || "",
    total: r.total,
    results
  };
}

const RawDetailsSchema = z.object({
  source: optStr.optional(),
  url: optStr.optional(),
  title: optStr.optional(),
  subtitle: optStr.optional(),
  tagline: optStr.optional(),
  type: optStr.optional(),
  status: optStr.optional(),
  poster: optStr.optional(),
  posterImage: optStr.optional(),
  backdrop: optStr.optional(),
  backdropImage: optStr.optional(),
  synopsis: optStr.optional(),
  overview: optStr.optional(),
  description: optStr.optional(),
  rating: optStr.optional(),
  tmdbRating: optStr.optional(),
  tmdb_rating: optStr.optional(),
  vote_count: optNum.optional(),
  voteCount: optNum.optional(),
  release_year: optStr.optional(),
  releaseYear: optStr.optional(),
  release_date: optStr.optional(),
  releaseDate: optStr.optional(),
  duration: optStr.optional(),
  runtime: optStr.optional(),
  certification: optStr.optional(),
  director: optStr.optional(),
  studios: z.array(optStr).optional(),
  quality: optStr.optional(),
  resolution: optStr.optional(),
  country: optStr.optional(),
  total_episodes: optNum.optional(),
  totalEpisodes: optNum.optional(),
  total_seasons: optNum.optional(),
  totalSeasons: optNum.optional(),
  season_tag: optStr.optional(),
  seasonTag: optStr.optional(),
  genres: z.array(optStr).optional(),
  languages: z.array(optStr).optional(),
  trailer_youtube_id: optStr.optional(),
  trailerYoutubeId: optStr.optional(),
  trailer_url: optStr.optional(),
  trailerUrl: optStr.optional(),
  cast: z.array(z.any()).optional(),
  screenshots: z.array(optStr).optional(),
  related: z.array(z.any()).optional(),
  community_verdict: z.any().optional(),
  communityVerdict: z.any().optional()
}).passthrough();

export function normalizeDetailsResponse(raw: unknown): DetailsResponse {
  const parsed = RawDetailsSchema.safeParse(raw ?? {});
  const r = parsed.success ? parsed.data : {};
  const cvRaw = r.communityVerdict ?? r.community_verdict;
  let communityVerdict: CommunityVerdict | null = null;
  if (cvRaw && typeof cvRaw === "object") {
    const scoreStr = String(cvRaw.score ?? "");
    const scoreNum = typeof cvRaw.score === "number" ? cvRaw.score : Number(scoreStr.replace(/[^0-9.]/g, ""));
    communityVerdict = {
      score: Number.isFinite(scoreNum) && scoreStr !== "" ? scoreNum : undefined,
      scoreLabel: decodeHtmlEntities(cvRaw.score),
      label: decodeHtmlEntities(cvRaw.label),
      totalVotes: Number(cvRaw.total_votes ?? cvRaw.totalVotes) || undefined,
      mustWatch: Number(cvRaw.must_watch ?? cvRaw.mustWatch) || undefined,
      good: Number(cvRaw.good) || undefined,
      average: Number(cvRaw.average) || undefined
    };
  }
  const cast: CastMember[] = (Array.isArray(r.cast) ? r.cast : [])
    .map((c) => {
      if (!c || typeof c !== "object") return null;
      const name = decodeHtmlEntities(c.name);
      if (!name) return null;
      return {
        name,
        role: decodeHtmlEntities(c.role || c.character),
        image: normalizeImageUrl(c.image || c.profile_path),
        link: normalizeUrl(c.link)
      };
    })
    .filter((x): x is CastMember => x !== null);

  return {
    source: r.source || "",
    url: normalizeUrl(r.url),
    title: r.title || "",
    subtitle: r.subtitle || "",
    tagline: r.tagline || "",
    type: (r.type || "").toLowerCase(),
    status: r.status || "",
    poster: normalizeImageUrl(r.poster || r.posterImage),
    backdrop: normalizeImageUrl(r.backdrop || r.backdropImage),
    synopsis: r.synopsis || r.overview || r.description || "",
    rating: r.rating || r.tmdbRating || "",
    tmdbRating: r.tmdbRating || r.tmdb_rating || "",
    voteCount: r.voteCount ?? r.vote_count,
    releaseYear: r.releaseYear || r.release_year || "",
    releaseDate: r.releaseDate || r.release_date || "",
    duration: r.duration || r.runtime || "",
    certification: r.certification || "",
    director: r.director || "",
    studios: (r.studios || []).filter(Boolean),
    quality: r.quality || "",
    resolution: r.resolution || "",
    country: r.country || "",
    totalEpisodes: r.totalEpisodes ?? r.total_episodes,
    totalSeasons: r.totalSeasons ?? r.total_seasons,
    seasonTag: r.seasonTag || r.season_tag || "",
    genres: (r.genres || []).filter(Boolean),
    languages: (r.languages || []).filter(Boolean),
    trailerYoutubeId: r.trailerYoutubeId || r.trailer_youtube_id || "",
    trailerUrl: normalizeUrl(r.trailerUrl || r.trailer_url),
    cast,
    screenshots: (r.screenshots || []).map((s) => normalizeImageUrl(s)).filter(Boolean),
    related: dedupeByLink(
      (Array.isArray(r.related) ? r.related : [])
        .map(normalizeCatalogueItem)
        .filter((x): x is CatalogueItem => x !== null)
    ),
    communityVerdict
  };
}

function normalizeEpisode(raw: unknown): Episode | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const id = decodeHtmlEntities(r.id);
  if (!id) return null;
  const epNum = decodeHtmlEntities(r.epNum || r.ep_num || r.episode || r.number);
  return {
    id,
    epNum,
    season: decodeHtmlEntities(r.season),
    title: decodeHtmlEntities(r.title) || (epNum ? `Episode ${epNum}` : `Episode ${id}`),
    link: normalizeUrl(r.link),
    image: normalizeImageUrl(r.image || r.thumbnail),
    sourcesCount: typeof r.sources_count === "number" ? r.sources_count : typeof r.sourcesCount === "number" ? r.sourcesCount : undefined
  };
}

export function normalizeEpisodesResponse(raw: unknown): EpisodesResponse {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const seasons: Season[] = (Array.isArray(r.seasons) ? r.seasons : [])
    .map((s) => {
      if (!s || typeof s !== "object") return null;
      const so = s as Record<string, unknown>;
      const episodes = (Array.isArray(so.episodes) ? so.episodes : [])
        .map(normalizeEpisode)
        .filter((x): x is Episode => x !== null);
      const seasonNum = decodeHtmlEntities(so.seasonNum || so.season_num || so.season);
      return {
        name: decodeHtmlEntities(so.name) || (seasonNum ? `Season ${seasonNum}` : "Season"),
        seasonNum,
        episodeCount: Number(so.episodeCount ?? so.episode_count) || episodes.length,
        episodes
      };
    })
    .filter((x): x is Season => x !== null);
  const episodes = (Array.isArray(r.episodes) ? r.episodes : [])
    .map(normalizeEpisode)
    .filter((x): x is Episode => x !== null);
  return {
    source: decodeHtmlEntities(r.source),
    metadata: r.metadata ? normalizeDetailsResponse(r.metadata) : null,
    seasons,
    episodes
  };
}

function normalizeSubtitle(raw: unknown): ExternalSubtitle | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const url = normalizeUrl(r.url);
  if (!url) return null;
  return {
    label: decodeHtmlEntities(r.label || r.language) || "Subtitles",
    language: decodeHtmlEntities(r.language || r.lang),
    url,
    format: decodeHtmlEntities(r.format || r.type || "vtt").toLowerCase()
  };
}

function normalizeAudio(raw: unknown): ExternalAudio | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const url = normalizeUrl(r.url);
  if (!url) return null;
  return {
    label: decodeHtmlEntities(r.label || r.language) || "Audio",
    language: decodeHtmlEntities(r.language),
    url
  };
}

export function normalizeStreamsResponse(raw: unknown): StreamsResponse {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const topSubtitles = (Array.isArray(r.subtitles) ? r.subtitles : [])
    .map(normalizeSubtitle)
    .filter((x): x is ExternalSubtitle => x !== null);
  const streams: StreamItem[] = (Array.isArray(r.streams) ? r.streams : [])
    .map((st): StreamItem | null => {
      if (!st || typeof st !== "object") return null;
      const s = st as Record<string, unknown>;
      const link = normalizeUrl(s.link || s.url);
      if (!link) return null;
      return {
        server: decodeHtmlEntities(s.server || s.name) || "Server",
        language: decodeHtmlEntities(s.language),
        quality: decodeHtmlEntities(s.quality),
        type: decodeHtmlEntities(s.type || s.format).toLowerCase(),
        fileName: decodeHtmlEntities(s.file_name || s.fileName),
        fileSize: decodeHtmlEntities(s.file_size || s.fileSize),
        fileSizeBytes: typeof s.file_size_bytes === "number" ? s.file_size_bytes : typeof s.fileSizeBytes === "number" ? s.fileSizeBytes : undefined,
        link,
        downloadUrl: normalizeUrl(s.download_url || s.downloadUrl),
        externalAudio: (Array.isArray(s.external_audio || s.externalAudio) ? ((s.external_audio || s.externalAudio) as unknown[]) : [])
          .map(normalizeAudio)
          .filter((x): x is ExternalAudio => x !== null),
        subtitles: (Array.isArray(s.subtitles) ? s.subtitles : [])
          .map(normalizeSubtitle)
          .filter((x): x is ExternalSubtitle => x !== null),
        isBypassed: Boolean(s.is_bypassed ?? s.isBypassed)
      };
    })
    .filter((x): x is StreamItem => x !== null);

  const downloads: DownloadItem[] = (Array.isArray(r.downloads) ? r.downloads : [])
    .map((dl) => {
      if (!dl || typeof dl !== "object") return null;
      const d = dl as Record<string, unknown>;
      const link = normalizeUrl(d.link || d.url);
      if (!link) return null;
      return {
        server: decodeHtmlEntities(d.server || d.name) || "Download",
        language: decodeHtmlEntities(d.language),
        quality: decodeHtmlEntities(d.quality),
        fileName: decodeHtmlEntities(d.file_name || d.fileName),
        fileSize: decodeHtmlEntities(d.file_size || d.fileSize),
        link,
        isDirect: Boolean(d.is_direct ?? d.isDirect)
      };
    })
    .filter((x): x is DownloadItem => x !== null);

  return {
    title: decodeHtmlEntities(r.title),
    episodeId: decodeHtmlEntities(r.episode_id || r.episodeId),
    posterImage: normalizeImageUrl(r.poster_image || r.posterImage),
    thumbnailImage: normalizeImageUrl(r.thumbnail_image || r.thumbnailImage),
    metadata: r.metadata ? normalizeDetailsResponse(r.metadata) : null,
    subtitles: topSubtitles,
    streams,
    downloads
  };
}

export function normalizeSearchResponse(raw: unknown): SearchResponse {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    source: decodeHtmlEntities(r.source),
    query: decodeHtmlEntities(r.query),
    total: typeof r.total === "number" ? r.total : undefined,
    results: dedupeByLink(
      (Array.isArray(r.results) ? r.results : [])
        .map(normalizeCatalogueItem)
        .filter((x): x is CatalogueItem => x !== null)
    )
  };
}
