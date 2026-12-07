import { describe, expect, it } from "vitest";
import { buildAdminDiscoveryRows } from "@/lib/admin/discovery-helpers";

describe("Admin discovery platforms & sections helper", () => {
  it("preserves disabled OTT platforms (like Netflix) so admins can see and re-enable them", () => {
    const rows = buildAdminDiscoveryRows({
      kind: "ott",
      items: [
        { name: "Prime Video", slug: "prime", url: "/ott/prime", logoUrl: "https://cdn.example/p.png" },
        { name: "Netflix", slug: "netflix", url: "/ott/netflix", logoUrl: "https://cdn.example/n.png" }
      ],
      hidden: ["netflix"],
      order: ["netflix", "prime"],
      vipCategories: ["prime"]
    });

    expect(rows.map((r) => r.slug)).toEqual(["netflix", "prime"]);
    expect(rows[0]).toMatchObject({ name: "Netflix", slug: "netflix", visible: false, vipOnly: false });
    expect(rows[1]).toMatchObject({ name: "Prime Video", slug: "prime", visible: true, vipOnly: true });
  });

  it("restores hidden OTT/sections even if absent from an upstream list", () => {
    const rows = buildAdminDiscoveryRows({
      kind: "ott",
      items: [{ name: "Prime Video", slug: "prime", url: "/ott/prime", logoUrl: "" }],
      hidden: ["netflix"],
      order: ["netflix", "prime"],
      vipCategories: []
    });

    const netflix = rows.find((r) => r.slug === "netflix");
    expect(netflix).toBeDefined();
    expect(netflix?.visible).toBe(false);
    expect(netflix?.name).toBe("Netflix");
  });

  it("keeps hidden sections unchecked in the saved order", () => {
    const rows = buildAdminDiscoveryRows({
      kind: "section",
      items: [
        { id: "sec_2", title: "Latest Series", items: [{}, {}] },
        { id: "sec_1", title: "Trending", items: [{}] }
      ],
      hidden: ["sec_1"],
      order: ["sec_1", "sec_2"],
      vipCategories: ["Trending"]
    });

    expect(rows).toEqual([
      { id: "sec_1", name: "Trending", count: 1, visible: false, vipOnly: true },
      { id: "sec_2", name: "Latest Series", count: 2, visible: true, vipOnly: false }
    ]);
  });
});
