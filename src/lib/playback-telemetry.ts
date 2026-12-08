export const PLAYBACK_EVENT_TYPES = ["start", "complete", "error"] as const;
export type PlaybackEventType = (typeof PLAYBACK_EVENT_TYPES)[number];

export interface PlaybackTelemetryEvent {
  event: PlaybackEventType;
  contentUrl: string;
  title: string;
  episodeId?: string;
  episodeTitle?: string;
  sessionId: string;
  server?: string;
  createdAt?: string | null;
}

export function createPlaybackSessionId(): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `playback_${random}`;
}

export function cleanTelemetryText(value: unknown, maxLength: number): string {
  return typeof value === "string" ? value.trim().slice(0, maxLength) : "";
}
