import { afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const { state, whereCalls, requestRows, reportRows } = vi.hoisted(() => {
  const requestRows = [
    {
      id: "req_old",
      title: "Old Request",
      mediaType: "movie",
      language: "English",
      notes: "",
      status: "resolved",
      adminNote: "Added last week.",
      uid: "u_1",
      email: "user@example.com",
      createdAt: new Date("2026-11-01T08:00:00.000Z")
    },
    {
      id: "req_new",
      title: "New Request",
      mediaType: "series",
      language: "Bangla",
      notes: "Season 2 only.",
      status: "pending",
      adminNote: "",
      uid: "u_1",
      email: "user@example.com",
      createdAt: new Date("2026-12-05T08:00:00.000Z")
    }
  ];
  const reportRows = [
    {
      id: "rep_1",
      title: "Broken Show",
      contentUrl: "https://example.test/show",
      episodeId: "3",
      server: "Server 1",
      reason: "Stream fails.",
      status: "in_progress",
      adminNote: "",
      uid: "u_1",
      email: "user@example.com",
      createdAt: { toDate: () => new Date("2026-12-06T08:00:00.000Z") }
    }
  ];
  return {
    state: { configured: true },
    whereCalls: [] as Array<{ collection: string; field: string; value: string }>,
    requestRows,
    reportRows
  };
});

vi.mock("@/lib/firebase/admin", () => ({
  isFirebaseAdminConfigured: () => state.configured,
  getAdminDb: () => ({
    collection: (collectionName: string) => ({
      where: (field: string, _op: string, value: string) => {
        whereCalls.push({ collection: collectionName, field, value });
        const rows = collectionName === "contentRequests" ? requestRows : reportRows;
        return {
          limit: () => ({
            get: async () => ({
              docs: rows.map((row) => ({
                id: row.id,
                data: () => row
              }))
            })
          })
        };
      }
    })
  }),
  getAdminAuth: () => ({})
}));

import { resetRateLimitsForTests, setAuthVerifierForTests } from "@/lib/auth/server";
import { GET } from "@/app/api/user/feedback/route";

function request(token?: string) {
  return new NextRequest("http://localhost:3000/api/user/feedback", {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
}

function signIn() {
  setAuthVerifierForTests({
    verifyIdToken: async (token) => {
      if (token !== "user-token") throw new Error("Invalid token");
      return { uid: "u_1", email: "user@example.com", role: "user", admin: false };
    },
    verifySessionCookie: async () => {
      throw new Error("No cookie");
    }
  });
}

describe("user feedback history endpoint", () => {
  afterEach(() => {
    state.configured = true;
    whereCalls.length = 0;
    setAuthVerifierForTests(null);
    resetRateLimitsForTests();
  });

  it("blocks guests", async () => {
    const res = await GET(request());
    expect(res.status).toBe(401);
  });

  it("returns the signed-in user's requests and reports, newest first", async () => {
    signIn();
    const res = await GET(request("user-token"));
    expect(res.status).toBe(200);
    const json = await res.json();

    expect(json.firebaseAdminConfigured).toBe(true);
    expect(json.requests.map((item: { id: string }) => item.id)).toEqual(["req_new", "req_old"]);
    expect(json.reports.map((item: { id: string }) => item.id)).toEqual(["rep_1"]);
    expect(json.requests[0]).toMatchObject({
      title: "New Request",
      mediaType: "series",
      language: "Bangla",
      status: "pending",
      createdAt: "2026-12-05T08:00:00.000Z"
    });
    expect(json.reports[0]).toMatchObject({
      title: "Broken Show",
      episodeId: "3",
      server: "Server 1",
      status: "in_progress",
      createdAt: "2026-12-06T08:00:00.000Z"
    });

    expect(JSON.stringify(json)).not.toContain("user@example.com");
    expect(JSON.stringify(json)).not.toContain('"uid"');
    expect(whereCalls).toEqual(
      expect.arrayContaining([
        { collection: "contentRequests", field: "uid", value: "u_1" },
        { collection: "streamReports", field: "uid", value: "u_1" }
      ])
    );
  });

  it("reports an unconfigured server without failing the page", async () => {
    signIn();
    state.configured = false;
    const res = await GET(request("user-token"));
    expect(res.status).toBe(200);
    await expect(res.json()).resolves.toEqual({
      requests: [],
      reports: [],
      firebaseAdminConfigured: false
    });
  });
});
