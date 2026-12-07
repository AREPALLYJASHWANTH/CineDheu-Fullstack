import { describe, expect, it } from "vitest";
import {
  applyRecommendationFeedback,
  normalizeRecommendationFeedback,
  restoreHiddenRecommendations,
  scoreRecommendation
} from "@/lib/recommendation-feedback";

const link = "https://example.test/dunki";

describe("recommendation feedback", () => {
  it("handles missing and legacy preference values safely", () => {
    expect(normalizeRecommendationFeedback({})).toEqual({ hiddenRecommendationLinks: [], likedRecommendationLinks: [] });
    expect(normalizeRecommendationFeedback({ hiddenRecommendationLinks: null as unknown as string[] })).toEqual({
      hiddenRecommendationLinks: [],
      likedRecommendationLinks: []
    });
    expect(scoreRecommendation({}, [], [])).toBe(0);
  });

  it("adds More Like This, removes conflicting Not Interested, and deduplicates links", () => {
    const state = {
      hiddenRecommendationLinks: [link, link, "https://example.test/other"],
      likedRecommendationLinks: ["https://example.test/existing"]
    };
    const result = applyRecommendationFeedback(state, ` ${link} `, "more_like_this");
    expect(result.hiddenRecommendationLinks).toEqual(["https://example.test/other"]);
    expect(result.likedRecommendationLinks).toEqual(["https://example.test/existing", link]);

    const repeated = applyRecommendationFeedback(result, link, "more_like_this");
    expect(repeated.likedRecommendationLinks.filter((value) => value === link)).toHaveLength(1);
  });

  it("adds Not Interested, removes conflicting More Like This, and can restore hidden titles", () => {
    const result = applyRecommendationFeedback({ likedRecommendationLinks: [link] }, link, "not_interested");
    expect(result.likedRecommendationLinks).toEqual([]);
    expect(result.hiddenRecommendationLinks).toEqual([link]);

    const restored = restoreHiddenRecommendations(result);
    expect(restored.hiddenRecommendationLinks).toEqual([]);
    expect(restored.likedRecommendationLinks).toEqual([]);
  });

  it("bounds stored feedback without discarding unrelated state fields", () => {
    const result = applyRecommendationFeedback(
      { hiddenRecommendationLinks: ["https://example.test/a"], likedRecommendationLinks: ["https://example.test/b"] },
      link,
      "not_interested",
      1
    );
    expect(result.hiddenRecommendationLinks).toEqual([link]);
    expect(result.likedRecommendationLinks).toEqual(["https://example.test/b"]);
  });

  it("scores matching type/language and gives additional weight to More Like This", () => {
    expect(scoreRecommendation({ type: "series", language: "Bengali dubbed" }, ["series", "bengali"], [])).toBe(4);
    expect(scoreRecommendation({ type: "series", language: "Bengali dubbed" }, ["series", "bengali"], ["series", "bengali"])).toBe(12);
    expect(scoreRecommendation({ type: "movie", language: "English" }, ["series"], ["series"])).toBe(0);
  });
});
