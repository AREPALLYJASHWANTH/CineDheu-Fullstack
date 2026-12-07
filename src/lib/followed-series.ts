import type { Episode, EpisodesResponse } from "@/lib/schemas/catalogue";
import { hashString, stableMediaId } from "@/lib/utils";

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

export function newEpisodeLink(contentUrl: string, title: string, episode: ObservedEpisode): string {
  const params = new URLSearchParams({ url: contentUrl, ep: episode.id, title });
  if (episode.season) params.set("season", episode.season);
  return `/watch?${params.toString()}`;
}
