import { describe, expect, it } from "vitest";
import { stepSlideIndex, wrapSlideIndex } from "@/lib/carousel";

describe("carousel index helpers", () => {
  it("wraps forward and backward steps at both ends", () => {
    expect(wrapSlideIndex(0, 5)).toBe(0);
    expect(wrapSlideIndex(4, 5)).toBe(4);
    expect(stepSlideIndex(0, 5, 1)).toBe(1);
    expect(stepSlideIndex(4, 5, 1)).toBe(0);
    expect(stepSlideIndex(0, 5, -1)).toBe(4);
    expect(stepSlideIndex(0, 5, -7)).toBe(3);
    expect(stepSlideIndex(3, 5, 12)).toBe(0);
  });

  it("handles invalid and empty carousels without throwing", () => {
    expect(wrapSlideIndex(Number.NaN, 5)).toBe(0);
    expect(wrapSlideIndex(2, 0)).toBe(0);
    expect(wrapSlideIndex(2, -3)).toBe(0);
    expect(stepSlideIndex(2, 4, Number.NaN)).toBe(2);
  });
});
