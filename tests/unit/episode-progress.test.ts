import { describe, expect, it } from "vitest";
import { isEpisodeWatched, summarizeEpisodeProgress } from "@/lib/episode-progress";

describe("episode progress", () => {
  it("honors explicit watched/unwatched choices", () => {
    expect(isEpisodeWatched({ watched: true, positionMs: 0, durationMs: 1000 })).toBe(true);
    expect(isEpisodeWatched({ watched: false, positionMs: 1000, durationMs: 1000 })).toBe(false);
  });

  it("infers completion for legacy records at ninety percent or later", () => {
    expect(isEpisodeWatched({ positionMs: 89_999, durationMs: 100_000 })).toBe(false);
    expect(isEpisodeWatched({ positionMs: 90_000, durationMs: 100_000 })).toBe(true);
    expect(isEpisodeWatched({ positionMs: 100_000, durationMs: 100_000 })).toBe(true);
    expect(isEpisodeWatched({ positionMs: 1000, durationMs: 0 })).toBe(false);
  });

  it("summarizes unique episodes and finds the next unwatched episode", () => {
    const result = summarizeEpisodeProgress(
      ["1", "2", "3", "3", "4"],
      [
        { contentUrl: "https://example.test/show", episodeId: "1", watched: true },
        { contentUrl: "https://example.test/show", episodeId: "2", positionMs: 90_000, durationMs: 100_000 },
        { contentUrl: "https://example.test/show", episodeId: "3", watched: false, positionMs: 100_000, durationMs: 100_000 },
        { contentUrl: "https://example.test/other", episodeId: "4", watched: true }
      ],
      "https://example.test/show"
    );
    expect(result).toEqual({ total: 4, watched: 2, remaining: 2, percent: 50, nextEpisodeId: "3" });
  });
});
