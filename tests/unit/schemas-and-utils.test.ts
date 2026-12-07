import { describe, expect, it } from "vitest";
import {
  AppConfigPatchSchema,
  FeedbackModerationSchema,
  StreamReportInputSchema,
  UserRequestInputSchema
} from "@/lib/schemas/admin";
import {
  normalizeHomeResponse,
  normalizeSearchResponse,
  normalizeStreamsResponse
} from "@/lib/schemas/catalogue";
import {
  decodeHtmlEntities,
  normalizeUrl,
  sanitizePlainText,
  stableMediaId,
  validateAllowedDownloadUrl
} from "@/lib/utils";

describe("Catalogue normalization & URL security utilities", () => {
  it("normalizes snake_case and relative URLs safely and upgrades HTTP to HTTPS", () => {
    expect(normalizeUrl("//cdn.example.com/poster.jpg")).toBe("https://cdn.example.com/poster.jpg");
    expect(normalizeUrl("/images/hero.jpg", "https://code9xstudio.foxsapp.workers.dev/api/")).toBe(
      "https://code9xstudio.foxsapp.workers.dev/images/hero.jpg"
    );
    expect(normalizeUrl("javascript:alert(1)")).toBe("");
    expect(decodeHtmlEntities("A &ndash; B &amp; C &#39;D&#39;")).toBe("A – B & C 'D'");
    expect(sanitizePlainText("<script>alert(1)</script>Hello <b>World</b>")).toBe("alert(1)Hello World");
  });

  it("deduplicates home catalogue sections by item link", () => {
    const normalized = normalizeHomeResponse({
      source: "movielinkbd",
      sections: [
        {
          title: "Trending",
          items: [
            { title: "Movie A", link: "https://example.com/m1", image: "/a.jpg" },
            { title: "Movie A Duplicate", link: "https://example.com/m1", image: "/a.jpg" },
            { title: "Movie B", link: "https://example.com/m2", image: "/b.jpg" }
          ]
        }
      ],
      ott_platforms: [{ name: "Netflix", slug: "netflix", url: "/ott/netflix", logo: "/n.png" }]
    });

    expect(normalized.sections).toHaveLength(1);
    expect(normalized.sections[0].items.map((x) => x.link)).toEqual([
      "https://example.com/m1",
      "https://example.com/m2"
    ]);
    expect(normalized.ottPlatforms[0].logoUrl).toBe("https://code9xstudio.foxsapp.workers.dev/n.png");
  });

  it("normalizes streams response and search response without throwing on missing optional fields", () => {
    const streams = normalizeStreamsResponse({
      title: "Sample Film",
      streams: [
        { server: "FastCDN", quality: "1080p", type: "mp4", link: "https://fsl-cdn.example.com/v.mp4" },
        { server: "Invalid", link: "ftp://bad.example.com/file" }
      ],
      subtitles: [{ language: "English", type: "vtt", url: "https://hls.newcdn.autos/sub.jpg" }]
    });
    expect(streams.streams).toHaveLength(1);
    expect(streams.subtitles[0].format).toBe("vtt");

    const search = normalizeSearchResponse({
      query: "dune",
      results: [{ title: "Dune", link: "https://example.com/dune" }]
    });
    expect(search.results[0].id).toBe(stableMediaId("https://example.com/dune"));
  });

  it("enforces HTTPS and allowlisted hosts for admin release/download URLs", () => {
    expect(validateAllowedDownloadUrl("http://github.com/org/repo/app.apk").valid).toBe(false);
    expect(validateAllowedDownloadUrl("https://evil.example.org/app.apk").valid).toBe(false);
    expect(
      validateAllowedDownloadUrl("https://github.com/code9xrs-hub/CineDheu/releases/download/v1.0.6/app.apk")
        .valid
    ).toBe(true);
    expect(
      validateAllowedDownloadUrl("https://objects.githubusercontent.com/release/app-release.apk").valid
    ).toBe(true);
  });

  it("validates feedback requests, broken stream reports, moderation updates, and promo banners", () => {
    expect(
      UserRequestInputSchema.safeParse({
        kind: "request",
        title: "Dune Part Two",
        mediaType: "movie",
        language: "English"
      }).success
    ).toBe(true);
    expect(UserRequestInputSchema.safeParse({ kind: "request", title: "A" }).success).toBe(false);

    expect(
      StreamReportInputSchema.safeParse({
        kind: "report",
        contentUrl: "https://movielinkbd.tv/movie/sample",
        title: "Sample",
        server: "FastCDN",
        reason: "Video won't load"
      }).success
    ).toBe(true);

    expect(
      FeedbackModerationSchema.safeParse({
        kind: "report",
        id: "rep1",
        status: "resolved",
        adminNote: "Server replaced"
      }).success
    ).toBe(true);

    expect(
      AppConfigPatchSchema.safeParse({
        promoBanner: {
          enabled: true,
          eyebrow: "Spotlight",
          title: "Weekend VIP Offer",
          subtitle: "Unlock all 4K series",
          ctaLabel: "Upgrade",
          ctaHref: "/vip",
          imageUrl: ""
        }
      }).success
    ).toBe(true);
  });
});
