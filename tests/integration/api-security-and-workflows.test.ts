import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { resetRateLimitsForTests, setAuthVerifierForTests } from "@/lib/auth/server";
import { enforceMaintenanceGate, setAppConfigForTests } from "@/services/maintenance";
import { GET as getHealth } from "@/app/api/health/route";
import { GET as getAppStatus } from "@/app/api/app/status/route";
import { GET as getAdminDashboard } from "@/app/api/admin/dashboard/route";
import { GET as getAdminAuthMe } from "@/app/api/admin/auth/me/route";
import { POST as postAdminRole } from "@/app/api/admin/users/[uid]/role/route";
import { GET as getStreams } from "@/app/api/catalogue/streams/route";
import { GET as getTmdb } from "@/app/api/tmdb/route";
import { POST as postPaymentWebhook } from "@/app/api/webhooks/payments/[provider]/route";
import { GET as getAdminGateways } from "@/app/api/admin/vip/gateways/route";
import { GET as getAdminRedeemCodes } from "@/app/api/admin/vip/redeem-codes/route";
import { POST as postUserRedeem } from "@/app/api/user/vip/redeem/route";
import { GET as getHomeCatalogue } from "@/app/api/catalogue/home/route";
import { GET as getSubtitlesProxy } from "@/app/api/catalogue/subtitles/route";

describe("Security boundaries, maintenance mode, and server route guards", () => {
  afterEach(() => {
    setAuthVerifierForTests(null);
    setAppConfigForTests(null);
    resetRateLimitsForTests();
  });

  it("exposes health and public app status cleanly", async () => {
    const hRes = await getHealth();
    expect(hRes.status).toBe(200);
    const hJson = await hRes.json();
    expect(hJson.ok).toBe(true);

    const sRes = await getAppStatus();
    expect(sRes.status).toBe(200);
    const sJson = await sRes.json();
    expect(typeof sJson.maintenanceMode).toBe("boolean");
  });

  it("blocks unauthenticated and standard non-admin users from /api/admin/* endpoints", async () => {
    setAuthVerifierForTests({
      verifyIdToken: async (token) => {
        if (token === "user-token") {
          return { uid: "u_std", email: "user@example.com", role: "user", admin: false };
        }
        throw new Error("Invalid token");
      },
      verifySessionCookie: async () => {
        throw new Error("No cookie");
      }
    });

    // Guest -> 401
    const guestRes = await getAdminDashboard(new NextRequest("http://localhost:3000/api/admin/dashboard"));
    expect(guestRes.status).toBe(401);

    // Non-admin -> 403
    const userRes = await getAdminDashboard(
      new NextRequest("http://localhost:3000/api/admin/dashboard", {
        headers: { Authorization: "Bearer user-token" }
      })
    );
    expect(userRes.status).toBe(403);

    // Non-admin role escalation attempt -> 403
    const roleEscalationRes = await postAdminRole(
      new NextRequest("http://localhost:3000/api/admin/users/u_std/role", {
        method: "POST",
        headers: {
          Authorization: "Bearer user-token",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ role: "admin" })
      }),
      { params: Promise.resolve({ uid: "u_std" }) }
    );
    expect(roleEscalationRes.status).toBe(403);

    // Admin gateways & redeem codes endpoints reject guests (401) and non-admins (403)
    expect((await getAdminGateways(new NextRequest("http://localhost:3000/api/admin/vip/gateways"))).status).toBe(401);
    expect(
      (
        await getAdminRedeemCodes(
          new NextRequest("http://localhost:3000/api/admin/vip/redeem-codes", {
            headers: { Authorization: "Bearer user-token" }
          })
        )
      ).status
    ).toBe(403);

    // Guest cannot claim VIP redeem code
    expect(
      (
        await postUserRedeem(
          new NextRequest("http://localhost:3000/api/user/vip/redeem", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ code: "VIP30TEST" })
          })
        )
      ).status
    ).toBe(401);
  });

  it("enforces Maintenance Mode (503) on User Panel routes while permitting admins to bypass", async () => {
    setAppConfigForTests({
      maintenanceMode: true,
      maintenanceHeadline: "Emergency Maintenance",
      maintenanceMessage: "Testing maintenance block"
    });
    setAuthVerifierForTests({
      verifyIdToken: async (token) => {
        if (token === "admin-token") {
          return { uid: "admin_1", email: "admin@example.com", role: "admin", admin: true };
        }
        return { uid: "u_1", email: "u@example.com", role: "user", admin: false };
      },
      verifySessionCookie: async () => {
        throw new Error("Unused");
      }
    });

    const guestStreamRes = await getStreams(
      new NextRequest("http://localhost:3000/api/catalogue/streams?url=https%3A%2F%2Fexample.com%2Fm1")
    );
    expect(guestStreamRes.status).toBe(503);
    const body = await guestStreamRes.json();
    expect(body.error.code).toBe("MAINTENANCE_MODE");

    const statusRes = await getAppStatus();
    expect(statusRes.status).toBe(200);
    const statusJson = await statusRes.json();
    expect(statusJson.maintenanceMode).toBe(true);

    // Admin bypasses enforceMaintenanceGate cleanly
    const adminBypass = await enforceMaintenanceGate(
      new NextRequest("http://localhost:3000/api/catalogue/streams?url=https%3A%2F%2Fexample.com%2Fm1", {
        headers: { Authorization: "Bearer admin-token" }
      })
    );
    expect(adminBypass).toBeNull();
  });

  it("never uses fake responses for unconfigured server secrets (TMDb & Payment Webhooks)", async () => {
    const oldTmdb = process.env.TMDB_API_KEY;
    delete process.env.TMDB_API_KEY;
    const tmdbRes = await getTmdb(new NextRequest("http://localhost:3000/api/tmdb?query=Inception"));
    if (oldTmdb) process.env.TMDB_API_KEY = oldTmdb;
    expect(tmdbRes.status).toBe(503);
    const tmdbJson = await tmdbRes.json();
    expect(tmdbJson.status).toBe("BLOCKED");

    const oldStripe = process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_SECRET_KEY;
    const hookRes = await postPaymentWebhook(
      new NextRequest("http://localhost:3000/api/webhooks/payments/stripe", {
        method: "POST",
        body: "{}"
      }),
      { params: Promise.resolve({ provider: "stripe" }) }
    );
    if (oldStripe) process.env.STRIPE_SECRET_KEY = oldStripe;
    expect(hookRes.status).toBe(503);
    const hookJson = await hookRes.json();
    expect(hookJson.error.code).toBe("PAYMENT_PROVIDER_NOT_CONFIGURED");
  });

  it("rejects malformed or forged Firebase Bearer JWTs with 401 even when Firebase Admin SDK is absent", async () => {
    setAuthVerifierForTests(null);
    const badAuthRes = await getAdminAuthMe(
      new NextRequest("http://localhost:3000/api/admin/auth/me", {
        headers: { Authorization: "Bearer forged.jwt.payload" }
      })
    );
    expect(badAuthRes.status).toBe(401);
    const json = await badAuthRes.json();
    expect(json.error.code).toBe("UNAUTHENTICATED");
  });

  it("enforces guestBrowsing=false on public catalogue endpoints and blocks XML/HTML subtitle error responses", async () => {
    setAppConfigForTests({
      featureFlags: {
        guestBrowsing: false,
        reviewsEnabled: true,
        aiEnabled: true,
        downloadsEnabled: true,
        requireEmailVerification: false,
        vipSubscriptionsEnabled: true,
        googleSignInEnabled: false
      }
    });

    const guestHomeRes = await getHomeCatalogue(new NextRequest("http://localhost:3000/api/catalogue/home"));
    expect(guestHomeRes.status).toBe(401);
    const guestJson = await guestHomeRes.json();
    expect(guestJson.error.code).toBe("AUTH_REQUIRED");

    setAppConfigForTests(null);
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () =>
      new Response(
        'WEBVTT\n\n<?xml version="1.0" encoding="UTF-8"?><Error><Code>NoSuchKey</Code></Error>',
        { status: 200, headers: { "Content-Type": "image/jpeg" } }
      );
    try {
      const subRes = await getSubtitlesProxy(
        new NextRequest("http://localhost:3000/api/catalogue/subtitles?url=https%3A%2F%2Fcdn.example.com%2Fmissing.vtt")
      );
      expect(subRes.status).toBe(404);
      const subJson = await subRes.json();
      expect(subJson.error.code).toBe("SUBTITLE_NOT_FOUND");
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
