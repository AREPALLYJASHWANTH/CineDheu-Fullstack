import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { resetRateLimitsForTests, setAuthVerifierForTests } from "@/lib/auth/server";
import { GET as getAdminAnalytics } from "@/app/api/admin/analytics/route";
import { POST as postPlaybackEvent } from "@/app/api/user/playback-events/route";

afterEach(() => {
  setAuthVerifierForTests(null);
  resetRateLimitsForTests();
});

describe("playback analytics authorization", () => {
  it("blocks guests from submitting playback events and ordinary users from admin analytics", async () => {
    setAuthVerifierForTests({
      verifyIdToken: async (token) => {
        if (token === "user-token") return { uid: "u1", email: "user@example.test", role: "user", admin: false };
        throw new Error("Invalid token");
      },
      verifySessionCookie: async () => { throw new Error("No session"); }
    });

    const eventRes = await postPlaybackEvent(
      new NextRequest("http://localhost:3000/api/user/playback-events", { method: "POST", body: "{}" })
    );
    expect(eventRes.status).toBe(401);

    const guestAnalytics = await getAdminAnalytics(new NextRequest("http://localhost:3000/api/admin/analytics"));
    expect(guestAnalytics.status).toBe(401);
    const userAnalytics = await getAdminAnalytics(
      new NextRequest("http://localhost:3000/api/admin/analytics", { headers: { Authorization: "Bearer user-token" } })
    );
    expect(userAnalytics.status).toBe(403);
  });
});
