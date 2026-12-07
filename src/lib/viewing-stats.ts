import { isEpisodeWatched } from "@/lib/episode-progress";

export interface ViewingStatsProgress {
  contentUrl?: string;
  episodeId?: string;
  mediaType?: string;
  positionMs?: number;
  durationMs?: number;
  watched?: boolean;
}

export interface ViewingStatsWatchlistItem {
  contentUrl?: string;
  mediaType?: string;
  type?: string;
}

export interface ViewingStats {
  savedTitles: number;
  moviesWatched: number;
  episodesWatched: number;
  titlesInProgress: number;
  titlesWithWatchedContent: number;
  uniqueTitlesStarted: number;
  mostCommonType: string | null;
}

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function isSeriesEpisode(progress: ViewingStatsProgress): boolean {
  const episodeId = clean(progress.episodeId);
  return Boolean(episodeId && episodeId !== "0");
}

function watchlistType(item: ViewingStatsWatchlistItem): string {
  return clean(item.mediaType || item.type).toLowerCase();
}

export function summarizeViewingStats(
  progress: ViewingStatsProgress[],
  watchlist: ViewingStatsWatchlistItem[]
): ViewingStats {
  const relevantProgress = progress.filter((entry) => clean(entry.contentUrl));
  const watchedProgress = relevantProgress.filter((entry) => isEpisodeWatched(entry));
  const contentUrls = (entries: ViewingStatsProgress[]) => new Set(entries.map((entry) => clean(entry.contentUrl)).filter(Boolean));

  const moviesWatched = contentUrls(watchedProgress.filter((entry) => !isSeriesEpisode(entry))).size;
  const episodesWatched = watchedProgress.filter(isSeriesEpisode).length;
  const titlesInProgress = contentUrls(
    relevantProgress.filter(
      (entry) => {
        const positionMs = Number(entry.positionMs || 0);
        const durationMs = Number(entry.durationMs || 0);
        return (
          !isEpisodeWatched(entry) &&
          positionMs > 10_000 &&
          durationMs > 0 &&
          positionMs / durationMs < 0.95
        );
      }
    )
  ).size;
  const titlesWithWatchedContent = contentUrls(watchedProgress).size;
  const uniqueTitlesStarted = contentUrls(relevantProgress).size;

  const typeCounts = new Map<string, number>();
  for (const item of watchlist) {
    const type = watchlistType(item);
    if (!type) continue;
    typeCounts.set(type, (typeCounts.get(type) || 0) + 1);
  }
  const mostCommonType =
    Array.from(typeCounts.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] || null;

  return {
    savedTitles: watchlist.length,
    moviesWatched,
    episodesWatched,
    titlesInProgress,
    titlesWithWatchedContent,
    uniqueTitlesStarted,
    mostCommonType
  };
}

export function viewingBadges(stats: ViewingStats, isVip = false): string[] {
  const badges: string[] = [];
  if (stats.savedTitles >= 1) badges.push("Catalogue Explorer");
  if (stats.savedTitles >= 5) badges.push("Bookmark Builder");
  if (stats.moviesWatched >= 1) badges.push("Movie Starter");
  if (stats.moviesWatched >= 5) badges.push("Movie Marathon");
  if (stats.episodesWatched >= 1) badges.push("Series Starter");
  if (stats.episodesWatched >= 25) badges.push("Binge Watcher");
  if (stats.titlesWithWatchedContent >= 10) badges.push("Title Traveller");
  if (isVip) badges.push("VIP Member");
  return badges;
}
