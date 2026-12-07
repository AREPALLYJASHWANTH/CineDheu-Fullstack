export interface EpisodeProgressState {
  contentUrl?: string;
  episodeId?: string;
  watched?: boolean;
  positionMs?: number;
  durationMs?: number;
}

/** Treat an explicit user choice as authoritative; infer completion only for legacy progress records. */
export function isEpisodeWatched(progress?: EpisodeProgressState | null): boolean {
  if (!progress) return false;
  if (progress.watched === true) return true;
  if (progress.watched === false) return false;

  const positionMs = Number(progress.positionMs || 0);
  const durationMs = Number(progress.durationMs || 0);
  if (!Number.isFinite(positionMs) || !Number.isFinite(durationMs) || durationMs <= 0) return false;
  return positionMs / durationMs >= 0.9 || positionMs >= durationMs;
}

export function summarizeEpisodeProgress(
  episodeIds: string[],
  progress: EpisodeProgressState[],
  contentUrl: string
): { total: number; watched: number; remaining: number; percent: number; nextEpisodeId: string | null } {
  const ids = Array.from(new Set(episodeIds.map((id) => id.trim()).filter(Boolean)));
  const relevant = progress.filter((entry) => (entry.contentUrl || "") === contentUrl);
  const watchedIds = new Set<string>();

  for (const id of ids) {
    const episodeProgress = relevant.find((entry) => (entry.episodeId || "") === id);
    if (isEpisodeWatched(episodeProgress)) watchedIds.add(id);
  }

  const total = ids.length;
  const watched = watchedIds.size;
  const remaining = Math.max(0, total - watched);
  return {
    total,
    watched,
    remaining,
    percent: total > 0 ? Math.round((watched / total) * 100) : 0,
    nextEpisodeId: ids.find((id) => !watchedIds.has(id)) || null
  };
}
