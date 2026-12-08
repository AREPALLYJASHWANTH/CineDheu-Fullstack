import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const followedRows = [
  {
    id: "series_old",
    contentUrl: "https://example.test/old",
    title: "Old Show",
    posterUrl: "",
    backdropUrl: "",
    baselineReady: true,
    knownEpisodeIds: ["ep_1"],
    lastCheckedAt: new Date("2026-12-01T08:00:00.000Z"),
    lastScanError: "",
    createdAt: new Date("2026-11-01T08:00:00.000Z"),
    internalOnlyField: "must not leak"
  },
  {
    id: "series_new",
    contentUrl: "https://example.test/new",
    title: "New Show",
    posterUrl: "https://example.test/new.jpg",
    backdropUrl: "",
    baselineReady: false,
    knownEpisodeIds: [],
    lastScanError: "BASELINE_SCAN_DEFERRED",
    createdAt: { toDate: () => new Date("2026-12-05T08:00:00.000Z") }
  }
];

vi.mock("@/lib/firebase/admin", () => ({
  isFirebaseAdminConfigured: () => true,
  getAdminDb: () => ({
    collection: () => ({
      doc: () => ({
        collection: () => ({
          limit: () => ({
            get: async () => ({
              docs: followedRows.map((row) => ({
                id: row.id,
                data: () => row
              }))
            })
          })
        })
      })
    })
  })
}));

import { resetRateLimitsForTests, setAuthVerifierForTests } from "@/lib/auth/server";
import { GET } from "@/app/api/user/followed-series/route";

function request(url = "http://localhost:3000/api/user/followed-series", token?: string) {
  return new NextRequest(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
}

describe("followed series list endpoint", () => {
  afterEach(() => {
    setAuthVerifierForTests(null);
    resetRateLimitsForTests();
  });

  it("blocks guests", async () => {
    const res = await GET(request());
    expect(res.status).toBe(401);
  });

  it("returns only serialized fields, newest followed first", async () => {
    setAuthVerifierForTests({
      verifyIdToken: async (token) => {
        if (token !== "user-token") throw new Error("Invalid token");
        return { uid: "u_1", email: "user@example.com", role: "user", admin: false };
      },
      verifySessionCookie: async () => {
        throw new Error("No cookie");
      }
    });

    const res = await GET(request(undefined, "user-token"));
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.series.map((item: { id: string }) => item.id)).toEqual(["series_new", "series_old"]);
    expect(json.series[0]).toEqual({
      id: "series_new",
      contentUrl: "https://example.test/new",
      title: "New Show",
      posterUrl: "https://example.test/new.jpg",
      backdropUrl: "",
      baselineReady: false,
      knownEpisodeCount: 0,
      lastCheckedAt: null,
      lastScanAttemptAt: null,
      lastScanError: "BASELINE_SCAN_DEFERRED",
      createdAt: "2026-12-05T08:00:00.000Z"
    });
    expect(JSON.stringify(json)).not.toContain("internalOnlyField");
    expect(JSON.stringify(json)).not.toContain("knownEpisodeIds");
  });
});
