import type { Episode, EpisodesResponse } from "@/lib/schemas/catalogue";
import { hashString, stableMediaId, toIsoStringSafe } from "@/lib/utils";

export interface ObservedEpisode {
  id: string;
  title?: string;
  epNum?: string;
  season?: string;
}

export function followedSeriesId(contentUrl: string): string {
  return stableMediaId(contentUrl.trim());
}

export function normalizeKnownEpisodeIds(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return Array.from(new Set(value.map((id) => (typeof id === "string" ? id.trim() : "")).filter(Boolean)));
}

export function extractEpisodes(episodesResponse: EpisodesResponse | null | undefined): ObservedEpisode[] {
  if (!episodesResponse) return [];
  const rawEpisodes: Episode[] = [
    ...(Array.isArray(episodesResponse.episodes) ? episodesResponse.episodes : []),
    ...((Array.isArray(episodesResponse.seasons) ? episodesResponse.seasons : []).flatMap((season) =>
      Array.isArray(season.episodes) ? season.episodes : []
    ))
  ];
  const seen = new Set<string>();
  const episodes: ObservedEpisode[] = [];

  for (const episode of rawEpisodes) {
    const id = typeof episode?.id === "string" ? episode.id.trim() : "";
    if (!id || seen.has(id)) continue;
    seen.add(id);
    episodes.push({
      id,
      title: typeof episode.title === "string" ? episode.title : "",
      epNum: typeof episode.epNum === "string" ? episode.epNum : "",
      season: typeof episode.season === "string" ? episode.season : ""
    });
  }
  return episodes;
}

export function findNewEpisodes(knownEpisodeIds: unknown, currentEpisodes: ObservedEpisode[]): ObservedEpisode[] {
  const known = new Set(normalizeKnownEpisodeIds(knownEpisodeIds));
  return currentEpisodes.filter((episode) => episode.id && !known.has(episode.id));
}

export function newEpisodeNotificationId(seriesId: string, episodeId: string): string {
  return `new_episode_${seriesId}_${hashString(episodeId.trim())}`.slice(0, 128);
}

export function episodeNotificationLabel(episode: ObservedEpisode): string {
  const episodeNumber = episode.epNum ? `Episode ${episode.epNum}` : episode.title || episode.id;
  const season = episode.season ? `Season ${episode.season}` : "";
  return [season, episodeNumber].filter(Boolean).join(" · ");
}

export interface FollowedSeriesSummary {
  id: string;
  contentUrl: string;
  title: string;
  posterUrl: string;
  backdropUrl: string;
  baselineReady: boolean;
  knownEpisodeCount: number;
  lastCheckedAt: string | null;
  lastScanAttemptAt: string | null;
  lastScanError: string;
  createdAt: string | null;
}

/**
 * Normalizes a `users/{uid}/followedSeries/{id}` document for the user-facing
 * list. Only explicit fields are exposed; internal scan metadata is summarized.
 */
export function serializeFollowedSeries(id: string, data: Record<string, unknown>): FollowedSeriesSummary {
  return {
    id,
    contentUrl: typeof data.contentUrl === "string" ? data.contentUrl : "",
    title: typeof data.title === "string" ? data.title : "",
    posterUrl: typeof data.posterUrl === "string" ? data.posterUrl : "",
    backdropUrl: typeof data.backdropUrl === "string" ? data.backdropUrl : "",
    baselineReady: data.baselineReady === true,
    knownEpisodeCount: normalizeKnownEpisodeIds(data.knownEpisodeIds).length,
    lastCheckedAt: toIsoStringSafe(data.lastCheckedAt),
    lastScanAttemptAt: toIsoStringSafe(data.lastScanAttemptAt),
    lastScanError: typeof data.lastScanError === "string" ? data.lastScanError : "",
    createdAt: toIsoStringSafe(data.createdAt)
  };
}

/** Newest-followed first, with entries lacking a usable timestamp last. */
export function sortFollowedSeriesSummaries(series: FollowedSeriesSummary[]): FollowedSeriesSummary[] {
  return [...series].sort(
    (a, b) => (Date.parse(b.createdAt || "") || 0) - (Date.parse(a.createdAt || "") || 0)
  );
}

export function newEpisodeLink(contentUrl: string, title: string, episode: ObservedEpisode): string {
  const params = new URLSearchParams({ url: contentUrl, ep: episode.id, title });
  if (episode.season) params.set("season", episode.season);
  return `/watch?${params.toString()}`;
}
