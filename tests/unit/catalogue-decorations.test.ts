import { describe, expect, it } from "vitest";
import { decorateCatalogueItem } from "@/services/catalogue/item-rules";
import type { CatalogueItem } from "@/lib/schemas/catalogue";

const SAMPLE_ITEM: CatalogueItem = {
  id: "abc123",
  title: "Original Movie",
  link: "https://movielinkbd.tv/movie/sample-1",
  image: "https://img.movielinkapp.com/p1.jpg",
  backdrop: "",
  type: "movie",
  quality: "1080p",
  language: "Hindi",
  views: "",
  uploadTime: "",
  isPinned: false,
  seasonTag: "",
  episodeTag: "",
  rating: "7.5",
  source: "CineDheu",
  synopsis: "",
  featured: false,
  hidden: false,
  accessLevel: "free"
};

describe("Catalogue override & entitlement decorations", () => {
  it("applies vip_only entitlements, metadata overrides, and hidden filtering", () => {
    const vipDecorated = decorateCatalogueItem(SAMPLE_ITEM, {
      overrides: {
        "https://movielinkbd.tv/movie/sample-1": {
          title: "Custom Title",
          featured: true
        }
      },
      vipKeys: ["https://movielinkbd.tv/movie/sample-1"],
      customItems: []
    });

    expect(vipDecorated).not.toBeNull();
    expect(vipDecorated?.title).toBe("Custom Title");
    expect(vipDecorated?.featured).toBe(true);
    expect(vipDecorated?.accessLevel).toBe("vip_only");

    const hiddenRes = decorateCatalogueItem(SAMPLE_ITEM, {
      overrides: {
        "https://movielinkbd.tv/movie/sample-1": { hidden: true }
      },
      vipKeys: [],
      customItems: []
    });
    expect(hiddenRes).toBeNull();
  });
});
