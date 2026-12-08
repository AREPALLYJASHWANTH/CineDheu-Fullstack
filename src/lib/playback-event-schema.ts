import { z } from "zod";
import { PLAYBACK_EVENT_TYPES } from "@/lib/playback-telemetry";

export const PlaybackEventSchema = z.object({
  event: z.enum(PLAYBACK_EVENT_TYPES),
  contentUrl: z.string().trim().url().max(1000),
  title: z.string().trim().min(1).max(240),
  episodeId: z.string().trim().max(128).optional().default("0"),
  episodeTitle: z.string().trim().max(240).optional().default(""),
  sessionId: z.string().trim().min(1).max(128)
});
