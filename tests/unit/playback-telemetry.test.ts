import { describe, expect, it } from "vitest";
import { PlaybackEventSchema } from "@/lib/playback-event-schema";

const valid = {
  event: "error",
  contentUrl: "https://example.test/show",
  title: "My Show",
  episodeId: "1",
  episodeTitle: "Pilot",
  sessionId: "playback_123"
};

describe("playback telemetry payload", () => {
  it("accepts only start, complete, and error events with safe required fields", () => {
    expect(PlaybackEventSchema.safeParse(valid).success).toBe(true);
    expect(PlaybackEventSchema.safeParse({ ...valid, event: "unknown" }).success).toBe(false);
    expect(PlaybackEventSchema.safeParse({ ...valid, contentUrl: "not-a-url" }).success).toBe(false);
    expect(PlaybackEventSchema.safeParse({ ...valid, title: "" }).success).toBe(false);
    expect(PlaybackEventSchema.safeParse({ ...valid, sessionId: "" }).success).toBe(false);
  });

  it("strips raw playback errors, stream URLs, IPs, user agents, secrets, and other unknown fields", () => {
    const parsed = PlaybackEventSchema.parse({
      ...valid,
      rawError: "provider failed with token=SECRET",
      streamUrl: "https://cdn.example/private?key=SECRET",
      ip: "192.0.2.1",
      userAgent: "device fingerprint",
      secret: "SECRET"
    });
    expect(parsed).not.toHaveProperty("rawError");
    expect(parsed).not.toHaveProperty("streamUrl");
    expect(parsed).not.toHaveProperty("ip");
    expect(parsed).not.toHaveProperty("userAgent");
    expect(parsed).not.toHaveProperty("secret");
    expect(JSON.stringify(parsed)).not.toContain("SECRET");
    expect(JSON.stringify(parsed)).not.toContain("192.0.2.1");
  });

  it("applies safe defaults without creating playback content", () => {
    const parsed = PlaybackEventSchema.parse(valid);
    expect(parsed.episodeId).toBe("1");
    expect(parsed.episodeTitle).toBe("Pilot");
    expect(PlaybackEventSchema.parse({ ...valid, episodeId: undefined }).episodeId).toBe("0");
    expect(PlaybackEventSchema.parse({ ...valid, episodeTitle: undefined }).episodeTitle).toBe("");
  });
});
