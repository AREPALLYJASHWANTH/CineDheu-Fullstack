import { afterEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET, POST } from "@/app/api/cron/publish-scheduled-broadcasts/route";

const originalSecret = process.env.CRON_SECRET;

afterEach(() => {
  if (originalSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = originalSecret;
});

describe("scheduled broadcast cron authorization", () => {
  it("requires CRON_SECRET to be configured", async () => {
    delete process.env.CRON_SECRET;
    const res = await GET(new NextRequest("http://localhost:3000/api/cron/publish-scheduled-broadcasts"));
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe("CRON_NOT_CONFIGURED");
  });

  it("rejects missing and incorrect bearer tokens", async () => {
    process.env.CRON_SECRET = "test-cron-secret";

    const missing = await GET(new NextRequest("http://localhost:3000/api/cron/publish-scheduled-broadcasts"));
    expect(missing.status).toBe(401);

    const wrong = await GET(
      new NextRequest("http://localhost:3000/api/cron/publish-scheduled-broadcasts", {
        headers: { Authorization: "Bearer wrong-secret" }
      })
    );
    expect(wrong.status).toBe(401);

    const wrongPost = await POST(
      new NextRequest("http://localhost:3000/api/cron/publish-scheduled-broadcasts", {
        method: "POST",
        headers: { Authorization: "Bearer wrong-secret" }
      })
    );
    expect(wrongPost.status).toBe(401);
  });

  it("reaches the Firebase Admin guard with a valid token but no credentials", async () => {
    process.env.CRON_SECRET = "test-cron-secret";
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_ADMIN_PROJECT_ID;
    delete process.env.FIREBASE_ADMIN_CLIENT_EMAIL;
    delete process.env.FIREBASE_ADMIN_PRIVATE_KEY;
    delete process.env.GOOGLE_APPLICATION_CREDENTIALS;

    const res = await GET(
      new NextRequest("http://localhost:3000/api/cron/publish-scheduled-broadcasts", {
        headers: { Authorization: "Bearer test-cron-secret" }
      })
    );
    expect(res.status).toBe(503);
    const json = await res.json();
    expect(json.error.code).toBe("FIREBASE_ADMIN_NOT_CONFIGURED");
  });
});
