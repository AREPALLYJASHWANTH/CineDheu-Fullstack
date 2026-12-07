import { describe, expect, it } from "vitest";
import { scanCatalogueHealth } from "@/services/catalogue/content-health";

const healthy = {
  title: "Dunki",
  link: "https://example.test/dunki",
  image: "https://example.test/dunki.jpg",
  type: "movie",
  language: "Hindi"
};

describe("catalogue content health", () => {
  it("returns no findings for a complete unique title", () => {
    const report = scanCatalogueHealth([healthy], "2026-12-07T00:00:00.000Z");
    expect(report.issues).toEqual([]);
    expect(report.healthyItems).toBe(1);
    expect(report.score).toBe(100);
    expect(report.checksNotRun).toContain("live stream playback");
  });

  it("reports concrete metadata, link, and duplicate problems", () => {
    const report = scanCatalogueHealth([
      healthy,
      { ...healthy, title: "Dunki", link: healthy.link, image: "", type: "", language: "" },
      { title: "", link: "not-a-url", image: "", type: "", language: "" },
      { title: "", link: "", image: "", type: "", language: "" }
    ]);
    const codes = report.issues.map((issue) => issue.code);
    expect(codes).toContain("duplicate_link");
    expect(codes).toContain("duplicate_title");
    expect(codes).toContain("missing_poster");
    expect(codes).toContain("missing_type");
    expect(codes).toContain("missing_language");
    expect(codes).toContain("invalid_link");
    expect(codes).toContain("missing_link");
    expect(codes).toContain("missing_title");
    expect(report.errorCount).toBeGreaterThan(0);
    expect(report.warningCount).toBeGreaterThan(0);
    expect(report.issueCounts.duplicate_link).toBe(1);
  });

  it("matches raw custom-catalogue field names", () => {
    const report = scanCatalogueHealth([
      { title: "Custom", link: "https://example.test/custom", poster: "https://example.test/poster.jpg", type: "series", language: "English" }
    ]);
    expect(report.issues).toEqual([]);
  });

  it("handles an empty catalogue without claiming perfect health", () => {
    const report = scanCatalogueHealth([]);
    expect(report.totalItems).toBe(0);
    expect(report.score).toBe(0);
    expect(report.issues).toEqual([]);
  });
});
