import { describe, expect, it } from "vitest";
import { aggregatePlaybackEvents, type PlaybackAnalyticsInput } from "@/services/analytics/playback-analytics";
import { createPlaybackSessionId } from "@/lib/playback-telemetry";

const createdAt = "2026-12-08T00:00:00.000Z";
const later = "2026-12-08T00:10:00.000Z";

function event(patch: Partial<PlaybackAnalyticsInput>): PlaybackAnalyticsInput {
  return {
    event: "start",
    contentUrl: "https://example.test/show",
    title: "My Show",
    episodeId: "1",
    episodeTitle: "Pilot",
    sessionId: "session1",
    uid: "u1",
    createdAt,
    ...patch
  };
}

describe("playback analytics", () => {
  it("returns an honest empty report for missing, malformed, or unrelated events", () => {
    expect(aggregatePlaybackEvents([]).titles).toEqual([]);
    expect(aggregatePlaybackEvents(undefined as unknown as PlaybackAnalyticsInput[]).totalEvents).toBe(0);
    expect(aggregatePlaybackEvents([event({ event: "unknown" }), event({ contentUrl: "" })]).totalEvents).toBe(0);
    expect(aggregatePlaybackEvents([]).checksNotRun).toContain("exact video drop-off timestamps");
    expect(aggregatePlaybackEvents([]).checksNotRun).toContain("lifetime watch-time totals");
  });

  it("calculates per-title metrics, matched completion rate, unique viewers, and recent activity", () => {
    const report = aggregatePlaybackEvents([
      event({}),
      event({ event: "complete", createdAt: later }),
      event({ sessionId: "session1", episodeId: "2", episodeTitle: "Second", createdAt: later }),
      event({ event: "complete", sessionId: "session1", episodeId: "2", episodeTitle: "Second", createdAt: later }),
      event({ sessionId: "session2", uid: "u2", episodeId: "1", createdAt: later }),
      event({ event: "error", sessionId: "session2", uid: "u2", episodeId: "1", createdAt: later }),
      event({ sessionId: "session3", uid: "u3", episodeId: "1", createdAt: later }),
      event({ event: "start", contentUrl: "https://example.test/movie", title: "Movie", episodeId: "0", sessionId: "movie1", uid: "u1", createdAt: "2026-12-08T00:11:00.000Z" })
    ]);
    const show = report.titles.find((title) => title.contentUrl === "https://example.test/show")!;
    expect(show.starts).toBe(4);
    expect(show.completions).toBe(2);
    expect(show.completionRate).toBe(50);
    expect(show.errors).toBe(1);
    expect(show.uniqueViewers).toBe(3);
    expect(show.lastActivityAt).toBe(later);
    expect(report.titles[0]?.contentUrl).toBe("https://example.test/movie"); // Most recently active first.
  });

  it("breaks down starts, matched completions, errors, and rates per episode without double counting duplicates", () => {
    const report = aggregatePlaybackEvents([
      event({}),
      event({}),
      event({ event: "complete", createdAt: later }),
      event({ event: "complete", createdAt: later }),
      event({ event: "error", createdAt: later }),
      event({ sessionId: "session2", uid: "u2", episodeId: "1" }),
      event({ event: "error", sessionId: "session2", uid: "u2", episodeId: "1", createdAt: later })
    ]);
    const episodes = report.titles[0]!.episodes;
    expect(episodes).toHaveLength(1);
    expect(episodes[0]).toMatchObject({ episodeId: "1", starts: 2, completions: 1, errors: 2, completionRate: 50 });
  });

  it("keeps per-episode session keys independent within one title", () => {
    const report = aggregatePlaybackEvents([
      event({ episodeId: "1" }),
      event({ event: "complete", episodeId: "1", createdAt: later }),
      event({ episodeId: "2", episodeTitle: "Second" }),
      event({ event: "complete", episodeId: "2", episodeTitle: "Second", createdAt: later })
    ]);
    expect(report.titles[0]?.starts).toBe(2);
    expect(report.titles[0]?.completions).toBe(2);
    expect(report.titles[0]?.completionRate).toBe(100);
    expect(report.titles[0]?.episodes.map((episode) => episode.episodeId)).toEqual(["1", "2"]);
  });

  it("creates unique opaque session IDs", () => {
    const a = createPlaybackSessionId();
    const b = createPlaybackSessionId();
    expect(a).toMatch(/^playback_/);
    expect(a).not.toBe(b);
    expect(a.length).toBeLessThanOrEqual(128);
  });
});
