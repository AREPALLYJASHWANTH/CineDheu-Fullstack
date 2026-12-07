import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { resetRateLimitsForTests, setAuthVerifierForTests } from "@/lib/auth/server";
import { GET as getContentHealth } from "@/app/api/admin/content-health/route";
import { GET as exportAudit } from "@/app/api/admin/audit/export/route";

afterEach(() => {
  setAuthVerifierForTests(null);
  resetRateLimitsForTests();
});

describe("new admin route authorization", () => {
  it("blocks guests and ordinary users from Content Health and audit export", async () => {
    setAuthVerifierForTests({
      verifyIdToken: async (token) => {
        if (token === "user-token") return { uid: "u1", email: "user@example.com", role: "user", admin: false };
        throw new Error("Invalid token");
      },
      verifySessionCookie: async () => {
        throw new Error("No session");
      }
    });

    const contentHealthGuest = await getContentHealth(new NextRequest("http://localhost:3000/api/admin/content-health"));
    expect(contentHealthGuest.status).toBe(401);
    const contentHealthUser = await getContentHealth(
      new NextRequest("http://localhost:3000/api/admin/content-health", { headers: { Authorization: "Bearer user-token" } })
    );
    expect(contentHealthUser.status).toBe(403);

    const auditUrl = "http://localhost:3000/api/admin/audit/export?scope=admin&format=csv";
    const auditGuest = await exportAudit(new NextRequest(auditUrl));
    expect(auditGuest.status).toBe(401);
    const auditUser = await exportAudit(new NextRequest(auditUrl, { headers: { Authorization: "Bearer user-token" } }));
    expect(auditUser.status).toBe(403);
  });
});
