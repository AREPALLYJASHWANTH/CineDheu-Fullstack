import { describe, expect, it } from "vitest";
import {
  episodeNotificationLabel,
  extractEpisodes,
  findNewEpisodes,
  followedSeriesId,
  newEpisodeLink,
  newEpisodeNotificationId,
  normalizeKnownEpisodeIds,
  serializeFollowedSeries,
  sortFollowedSeriesSummaries
} from "@/lib/followed-series";

const episode = { id: "ep_1", title: "Pilot", epNum: "1", season: "1" };

describe("followed series episode detection", () => {
  it("extracts episodes from flat and seasonal responses, deduplicates IDs, and tolerates missing data", () => {
    expect(extractEpisodes(null)).toEqual([]);
    expect(extractEpisodes({ source: "", metadata: null, seasons: [], episodes: [] })).toEqual([]);
    expect(
      extractEpisodes(({
        source: "",
        metadata: null,
        episodes: [episode, { ...episode, title: "Duplicate" }, { ...episode, id: "" }],
        seasons: [
          {
            name: "Season 1",
            seasonNum: "1",
            episodeCount: 1,
            episodes: [{ ...episode }, { id: "ep_2", title: "Second", epNum: "2", season: "1" }]
          }
        ]
      }) as any)
    ).toEqual([episode, { id: "ep_2", title: "Second", epNum: "2", season: "1" }]);
  });

  it("reports only IDs not in the previous baseline", () => {
    expect(findNewEpisodes(["ep_1"], [episode, { id: "ep_2" }, { id: "ep_3" }, episode])).toEqual([
      { id: "ep_2" },
      { id: "ep_3" }
    ]);
    expect(findNewEpisodes(undefined, [episode])).toEqual([episode]);
    expect(findNewEpisodes(["ep_1"], [])).toEqual([]);
    expect(findNewEpisodes(["ep_1"], [episode])).toEqual([]);
  });

  it("normalizes known IDs without mutating input", () => {
    const input = ["ep_1", "ep_1", " ep_2 ", "", null, 3, "ep_3"];
    expect(normalizeKnownEpisodeIds(input)).toEqual(["ep_1", "ep_2", "ep_3"]);
    expect(input).toEqual(["ep_1", "ep_1", " ep_2 ", "", null, 3, "ep_3"]);
    expect(normalizeKnownEpisodeIds(null)).toEqual([]);
  });

  it("creates stable per-series + per-episode notification IDs and useful labels/links", () => {
    const seriesId = followedSeriesId(" https://example.test/show ");
    const id = newEpisodeNotificationId(seriesId, episode.id);
    expect(id).toBe(newEpisodeNotificationId(seriesId, episode.id));
    expect(id).not.toBe(newEpisodeNotificationId(seriesId, "ep_2"));
    expect(id).not.toBe(newEpisodeNotificationId(followedSeriesId("https://example.test/other"), episode.id));
    expect(id.length).toBeLessThanOrEqual(128);
    expect(episodeNotificationLabel(episode)).toBe("Season 1 · Episode 1");
    expect(episodeNotificationLabel({ id: "ep_2", title: "Finale" })).toBe("Finale");

    const link = newEpisodeLink("https://example.test/show", "My Show", episode);
    expect(link.startsWith("/watch?")).toBe(true);
    expect(link).toContain("url=https%3A%2F%2Fexample.test%2Fshow");
    expect(link).toContain("ep=ep_1");
    expect(link).toContain("season=1");
    expect(link).toContain("title=My+Show");
  });

  it("serializes followed-series documents with safe defaults", () => {
    const createdAt = new Date("2026-12-01T10:00:00.000Z");
    const summary = serializeFollowedSeries("series_1", {
      contentUrl: "https://example.test/show",
      title: "My Show",
      posterUrl: "https://example.test/poster.jpg",
      backdropUrl: "https://example.test/backdrop.jpg",
      baselineReady: true,
      knownEpisodeIds: ["ep_1", "ep_1", "ep_2", "", null],
      lastCheckedAt: { toDate: () => new Date("2026-12-08T09:00:00.000Z") },
      lastScanAttemptAt: { seconds: 1796720400 },
      lastScanError: "",
      createdAt
    });

    expect(summary).toEqual({
      id: "series_1",
      contentUrl: "https://example.test/show",
      title: "My Show",
      posterUrl: "https://example.test/poster.jpg",
      backdropUrl: "https://example.test/backdrop.jpg",
      baselineReady: true,
      knownEpisodeCount: 2,
      lastCheckedAt: "2026-12-08T09:00:00.000Z",
      lastScanAttemptAt: "2026-12-08T09:00:00.000Z",
      lastScanError: "",
      createdAt: "2026-12-01T10:00:00.000Z"
    });

    expect(serializeFollowedSeries("series_2", {})).toEqual({
      id: "series_2",
      contentUrl: "",
      title: "",
      posterUrl: "",
      backdropUrl: "",
      baselineReady: false,
      knownEpisodeCount: 0,
      lastCheckedAt: null,
      lastScanAttemptAt: null,
      lastScanError: "",
      createdAt: null
    });

    expect(
      serializeFollowedSeries("series_3", {
        baselineReady: "yes",
        knownEpisodeIds: "ep_1",
        lastCheckedAt: "not-a-date",
        lastScanError: 42,
        createdAt: null
      })
    ).toMatchObject({
      baselineReady: false,
      knownEpisodeCount: 0,
      lastCheckedAt: null,
      lastScanError: "",
      createdAt: null
    });
  });

  it("sorts followed series newest first without mutating the input", () => {
    const base = serializeFollowedSeries("base", {});
    const input = [
      { ...base, id: "old", createdAt: "2026-11-01T00:00:00.000Z" },
      { ...base, id: "unknown", createdAt: null },
      { ...base, id: "new", createdAt: "2026-12-01T00:00:00.000Z" },
      { ...base, id: "invalid", createdAt: "not-a-date" }
    ];

    expect(sortFollowedSeriesSummaries(input).map((item) => item.id)).toEqual([
      "new",
      "old",
      "unknown",
      "invalid"
    ]);
    expect(input.map((item) => item.id)).toEqual(["old", "unknown", "new", "invalid"]);
  });
});
