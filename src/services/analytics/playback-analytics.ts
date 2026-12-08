import { PLAYBACK_EVENT_TYPES, type PlaybackEventType } from "@/lib/playback-telemetry";

export interface PlaybackAnalyticsInput {
  event: string;
  contentUrl: string;
  title?: string;
  episodeId?: string;
  episodeTitle?: string;
  sessionId?: string;
  uid?: string;
  createdAt?: string | null;
}

export interface PlaybackMetrics {
  starts: number;
  completions: number;
  errors: number;
  completionRate: number;
  lastActivityAt: string | null;
}

export interface EpisodePlaybackAnalytics extends PlaybackMetrics {
  episodeId: string;
  episodeTitle: string;
}

export interface TitlePlaybackAnalytics extends PlaybackMetrics {
  contentUrl: string;
  title: string;
  uniqueViewers: number;
  episodes: EpisodePlaybackAnalytics[];
}

export interface PlaybackAnalyticsReport {
  generatedAt: string;
  totalEvents: number;
  titles: TitlePlaybackAnalytics[];
  checksNotRun: string[];
}

function clean(value: unknown, fallback = ""): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function timestamp(value: unknown): string | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function eventType(value: unknown): PlaybackEventType | null {
  return PLAYBACK_EVENT_TYPES.includes(value as PlaybackEventType) ? (value as PlaybackEventType) : null;
}

function percentage(numerator: number, denominator: number): number {
  return denominator > 0 ? Math.round((numerator / denominator) * 1000) / 10 : 0;
}

function metrics(events: PlaybackAnalyticsInput[]): PlaybackMetrics {
  const sessionKey = (event: PlaybackAnalyticsInput) =>
    `${clean(event.sessionId, `anonymous_${event.createdAt || ""}`)}|${clean(event.episodeId, "0")}`;
  const started = new Set<string>();
  const completed = new Set<string>();
  let errors = 0;
  let lastActivityAt: string | null = null;

  for (const event of events) {
    const type = eventType(event.event);
    if (!type) continue;
    const key = sessionKey(event);
    if (type === "start") started.add(key);
    if (type === "complete") completed.add(key);
    if (type === "error") errors++;
    const createdAt = timestamp(event.createdAt);
    if (createdAt && (!lastActivityAt || Date.parse(createdAt) > Date.parse(lastActivityAt))) lastActivityAt = createdAt;
  }

  const starts = started.size;
  const completions = Array.from(completed).filter((key) => started.has(key)).length;
  return {
    starts,
    completions,
    errors,
    completionRate: percentage(completions, starts),
    lastActivityAt
  };
}

export function aggregatePlaybackEvents(
  input: PlaybackAnalyticsInput[],
  generatedAt = new Date().toISOString()
): PlaybackAnalyticsReport {
  const validEvents = (Array.isArray(input) ? input : []).filter((event): event is PlaybackAnalyticsInput => {
    return Boolean(event && typeof event === "object" && eventType(event.event) && clean(event.contentUrl));
  });
  const byTitle = new Map<string, PlaybackAnalyticsInput[]>();

  for (const event of validEvents) {
    const contentUrl = clean(event.contentUrl);
    if (!byTitle.has(contentUrl)) byTitle.set(contentUrl, []);
    byTitle.get(contentUrl)!.push(event);
  }

  const titles: TitlePlaybackAnalytics[] = [];
  for (const [contentUrl, titleEvents] of byTitle) {
    const title = clean(titleEvents.find((event) => clean(event.title))?.title, contentUrl);
    const byEpisode = new Map<string, PlaybackAnalyticsInput[]>();
    for (const event of titleEvents) {
      const episodeId = clean(event.episodeId, "0");
      if (!byEpisode.has(episodeId)) byEpisode.set(episodeId, []);
      byEpisode.get(episodeId)!.push(event);
    }

    const uniqueViewers = new Set(
      titleEvents
        .filter((event) => eventType(event.event) === "start")
        .map((event) => clean(event.uid, `anonymous_${event.sessionId || event.createdAt || ""}`))
        .filter(Boolean)
    ).size;

    const episodes = Array.from(byEpisode.entries())
      .map(([episodeId, episodeEvents]) => ({
        episodeId,
        episodeTitle: clean(episodeEvents.find((event) => clean(event.episodeTitle))?.episodeTitle, episodeId === "0" ? "Movie / Full title" : `Episode ${episodeId}`),
        ...metrics(episodeEvents)
      }))
      .sort((a, b) => a.episodeId.localeCompare(b.episodeId, undefined, { numeric: true }));

    titles.push({ contentUrl, title, uniqueViewers, ...metrics(titleEvents), episodes });
  }

  titles.sort((a, b) => (b.lastActivityAt ? Date.parse(b.lastActivityAt) : 0) - (a.lastActivityAt ? Date.parse(a.lastActivityAt) : 0));
  return {
    generatedAt,
    totalEvents: validEvents.length,
    titles,
    checksNotRun: [
      "lifetime watch-time totals",
      "exact video drop-off timestamps",
      "CDN latency",
      "device delivery confirmation",
      "geo/ISP analytics",
      "VIP conversion attribution",
      "external analytics providers"
    ]
  };
}
