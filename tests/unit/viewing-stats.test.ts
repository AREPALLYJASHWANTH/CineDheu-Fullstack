import { describe, expect, it } from "vitest";
import { summarizeViewingStats, viewingBadges } from "@/lib/viewing-stats";

const show = "https://example.test/show";
const movie = "https://example.test/movie";

describe("viewing statistics and derived badges", () => {
  it("counts retained watched content without inventing lifetime or completion metrics", () => {
    const stats = summarizeViewingStats(
      [
        { contentUrl: movie, episodeId: "0", watched: true },
        { contentUrl: show, episodeId: "1", watched: true },
        { contentUrl: show, episodeId: "2", watched: true },
        { contentUrl: show, episodeId: "3", watched: false, positionMs: 20_000, durationMs: 100_000 },
        { contentUrl: "https://example.test/other", episodeId: "1", positionMs: 20_000, durationMs: 100_000 },
        { contentUrl: movie, episodeId: "0", watched: false }
      ],
      [
        { contentUrl: movie, mediaType: "movie" },
        { contentUrl: show, mediaType: "series" },
        { contentUrl: show, mediaType: "series" },
        { contentUrl: "https://example.test/anime", mediaType: "anime" }
      ]
    );

    expect(stats).toEqual({
      savedTitles: 4,
      moviesWatched: 1,
      episodesWatched: 2,
      titlesInProgress: 2,
      titlesWithWatchedContent: 2,
      uniqueTitlesStarted: 3,
      mostCommonType: "series"
    });
  });

  it("counts inferred legacy completion but respects explicit unwatched state", () => {
    const inferred = summarizeViewingStats([{ contentUrl: movie, positionMs: 95_000, durationMs: 100_000 }], []);
    const explicitlyUnwatched = summarizeViewingStats(
      [{ contentUrl: movie, positionMs: 95_000, durationMs: 100_000, watched: false }],
      []
    );
    expect(inferred.moviesWatched).toBe(1);
    expect(explicitlyUnwatched.moviesWatched).toBe(0);
    expect(explicitlyUnwatched.titlesInProgress).toBe(0); // 95% + explicitly unwatched is not counted without independent history.
  });

  it("returns empty stats safely and derives badges only from verified retained counts", () => {
    const empty = summarizeViewingStats([], []);
    expect(empty).toEqual({
      savedTitles: 0,
      moviesWatched: 0,
      episodesWatched: 0,
      titlesInProgress: 0,
      titlesWithWatchedContent: 0,
      uniqueTitlesStarted: 0,
      mostCommonType: null
    });
    expect(viewingBadges(empty)).toEqual([]);

    expect(
      viewingBadges(
        { ...empty, savedTitles: 5, moviesWatched: 5, episodesWatched: 25, titlesWithWatchedContent: 10 },
        true
      )
    ).toEqual([
      "Catalogue Explorer",
      "Bookmark Builder",
      "Movie Starter",
      "Movie Marathon",
      "Series Starter",
      "Binge Watcher",
      "Title Traveller",
      "VIP Member"
    ]);
  });
});
