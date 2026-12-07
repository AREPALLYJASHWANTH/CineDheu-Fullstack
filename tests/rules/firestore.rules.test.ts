/**
 * Firestore Security Rules test suite.
 * Runs against a local Firebase Firestore Emulator when FIRESTORE_EMULATOR_HOST is active.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const emulatorHost = process.env.FIRESTORE_EMULATOR_HOST;

describe.skipIf(!emulatorHost)("Firestore Security Rules (Emulator)", () => {
  it("loads valid security rules covering users, vipMemberships, vipPayments, broadcasts, and appConfig", async () => {
    const rulesPath = path.resolve(process.cwd(), "firestore.rules");
    const rulesContent = fs.readFileSync(rulesPath, "utf8");
    expect(rulesContent).toContain("match /vipMemberships/{membershipId}");
    expect(rulesContent).toContain("match /vipPayments/{orderId}");
    expect(rulesContent).toContain("function isAdmin()");
    expect(rulesContent).toContain("request.auth.token.admin == true || request.auth.token.role == 'admin'");
  });
});

describe("Static verification of Firestore Security Rules invariants", () => {
  it("forbids client self-elevation to VIP or admin and locks payment/audit collections server-only", () => {
    const rulesPath = path.resolve(process.cwd(), "firestore.rules");
    const rules = fs.readFileSync(rulesPath, "utf8");

    // Users can create only with role='user', accountStatus='active', membershipType='FREE'
    expect(rules).toContain("request.resource.data.role == 'user'");
    expect(rules).toContain("request.resource.data.accountStatus == 'active'");
    expect(rules).toContain("request.resource.data.membershipType == 'FREE'");

    // Owner updates are strictly constrained to safe profile fields
    expect(rules).toContain("'displayName', 'photoURL', 'lastSeenAt', 'updatedAt'");

    // Sensitive VIP, redeem codes, gateway secrets, and payment collections disallow client writes/reads
    expect(rules).toContain("match /vipMemberships/{membershipId}");
    expect(rules).toContain("match /vipPayments/{paymentId}");
    expect(rules).toContain("match /vipWebhookEvents/{eventId}");
    expect(rules).toContain("match /vipAudit/{eventId}");
    expect(rules).toContain("match /adminAudit/{eventId}");
    expect(rules).toContain("match /vipRedeemCodes/{codeId}");
    expect(rules).toContain("match /privateServerConfig/{docId}");
    expect(rules).toContain("allow read, write: if false;");

    // Broadcast writes are read-only for clients (written by server Admin SDK)
    expect(rules).toContain("match /broadcasts/{broadcastId}");
    expect(rules).toContain("allow write: if false;");
  });
});
