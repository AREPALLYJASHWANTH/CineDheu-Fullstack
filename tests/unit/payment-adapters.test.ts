import crypto from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ZapUpiPaymentAdapter,
  applyVerifiedPaymentOutcome,
  toPublicPaymentProviders,
  verifySslCommerzIpnSignature,
  verifyStripeWebhookSignature
} from "@/services/vip/payments";
import { createMockFirestore } from "../helpers/mock-firestore";

describe("Payment gateway signature verification & atomic webhook idempotency", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  it("verifies valid Stripe webhook HMAC signatures and rejects forged or stale timestamps", () => {
    const secret = "whsec_test_secret_123";
    const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
    const nowSec = 1780000000;
    const validSig = crypto
      .createHmac("sha256", secret)
      .update(`${nowSec}.${payload}`)
      .digest("hex");

    expect(verifyStripeWebhookSignature(payload, `t=${nowSec},v1=${validSig}`, secret, nowSec)).toBe(true);
    expect(verifyStripeWebhookSignature(payload, `t=${nowSec},v1=deadbeef`, secret, nowSec)).toBe(false);
    // Outside 300s tolerance window
    expect(verifyStripeWebhookSignature(payload, `t=${nowSec - 500},v1=${validSig}`, secret, nowSec)).toBe(
      false
    );
  });

  it("verifies valid SSLCommerz MD5 IPN signature and rejects tampered amount/key", () => {
    const storePassword = "ssl_test_password";
    const hashedPwd = crypto.createHash("md5").update(storePassword).digest("hex");
    const fields: Record<string, string> = {
      amount: "299.00",
      currency: "INR",
      status: "VALID",
      tran_id: "ord_ssl_1",
      val_id: "val_123"
    };
    const keys = ["amount", "currency", "status", "tran_id", "val_id"];
    const mapForHash: Record<string, string> = {
      ...fields,
      store_passwd: hashedPwd
    };
    const signStr = Object.keys(mapForHash)
      .sort()
      .map((k) => `${k}=${mapForHash[k]}`)
      .join("&");
    const verifySign = crypto.createHash("md5").update(signStr).digest("hex");

    expect(
      verifySslCommerzIpnSignature(
        { ...fields, verify_key: keys.join(","), verify_sign: verifySign },
        storePassword
      )
    ).toBe(true);

    // Tampered amount invalidates signature
    expect(
      verifySslCommerzIpnSignature(
        { ...fields, amount: "1.00", verify_key: keys.join(","), verify_sign: verifySign },
        storePassword
      )
    ).toBe(false);
  });

  it("activates VIP atomically on first verified webhook and ignores duplicate replays", async () => {
    const nowMs = Date.UTC(2026, 5, 10, 8, 0, 0);
    const db = createMockFirestore({
      users: {
        user_1: {
          email: "member@example.com",
          membershipType: "FREE",
          accountStatus: "active"
        }
      },
      vipPayments: {
        ord_vip_1: {
          orderId: "ord_vip_1",
          uid: "user_1",
          planId: "vip_30_days",
          planName: "VIP Monthly",
          durationDays: 30,
          renewalMode: "extend_from_current",
          amount: 299,
          currency: "INR",
          provider: "stripe",
          status: "pending"
        }
      }
    });

    const first = await applyVerifiedPaymentOutcome({
      db,
      auth: null,
      messaging: null,
      eventId: "evt_stripe_100",
      orderId: "ord_vip_1",
      outcome: "verified",
      provider: "stripe",
      providerTransactionId: "pi_100",
      nowMs
    });

    expect(first.ok).toBe(true);
    expect(first.duplicate).toBe(false);
    expect(first.status).toBe("verified");
    expect(first.membershipId).toBeTruthy();

    // Replay same webhook eventId AND even a second eventId for same orderId -> duplicate no-op
    const replaySame = await applyVerifiedPaymentOutcome({
      db,
      auth: null,
      messaging: null,
      eventId: "evt_stripe_100",
      orderId: "ord_vip_1",
      outcome: "verified",
      provider: "stripe",
      nowMs: nowMs + 1000
    });
    expect(replaySame.duplicate).toBe(true);

    const replaySecondEvent = await applyVerifiedPaymentOutcome({
      db,
      auth: null,
      messaging: null,
      eventId: "evt_stripe_101_duplicate",
      orderId: "ord_vip_1",
      outcome: "verified",
      provider: "stripe",
      nowMs: nowMs + 2000
    });
    expect(replaySecondEvent.duplicate).toBe(true);

    const userDoc = db._dump("users").user_1;
    expect(userDoc.membershipType).toBe("VIP");
    expect(userDoc.vipStatus).toBe("active");

    // Refund revokes membership immediately
    const refunded = await applyVerifiedPaymentOutcome({
      db,
      auth: null,
      messaging: null,
      eventId: "evt_stripe_refund",
      orderId: "ord_vip_1",
      outcome: "refunded",
      provider: "stripe",
      nowMs: nowMs + 5000
    });
    expect(refunded.status).toBe("refunded");
    const updatedUserDoc = db._dump("users").user_1;
    expect(updatedUserDoc.membershipType).toBe("FREE");
    expect(updatedUserDoc.vipStatus).toBe("revoked");
  });

  it("ZapUpiPaymentAdapter creates INR order and strictly double-verifies webhooks against pay.zapupi.com/api/order-status", async () => {
    const adapter = new ZapUpiPaymentAdapter({ apiKey: "zap_test_key_123" });

    // 1. Create INR checkout order
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body || "{}"));
      expect(body.zap_key).toBe("zap_test_key_123");
      if (url.endsWith("/create-order")) {
        expect(body.amount).toBe("299.00");
        return new Response(
          JSON.stringify({
            status: "success",
            payment_url: "https://pay.zapupi.com/pay/abc123",
            pay_id: "PAY_99"
          }),
          { status: 200 }
        );
      }
      if (url.endsWith("/order-status")) {
        if (body.order_id === "ord_spoofed") {
          return new Response(JSON.stringify({ status: "Pending", order_id: "ord_spoofed", amount: "299.00" }), {
            status: 200
          });
        }
        return new Response(
          JSON.stringify({
            status: "Success",
            order_id: body.order_id,
            pay_amount: "299.00",
            utr: "UTR123456"
          }),
          { status: 200 }
        );
      }
      return new Response("Not Found", { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);

    const checkout = await adapter.createCheckout({
      orderId: "ord_zap_1",
      uid: "u_inr",
      email: "user@example.com",
      plan: {
        planId: "vip_30_days",
        name: "VIP Monthly",
        description: "30d",
        price: 299,
        currency: "INR",
        durationDays: 30,
        preset: "30_days",
        benefits: {
          vipOnlyMovies: true,
          vipOnlySeriesAndEpisodes: true,
          vipOnlyCategories: true,
          adFreeExperience: true,
          premiumPlayerFeatures: true,
          exclusiveProfileThemes: true,
          vipBadge: true,
          priorityFeatureAccess: true,
          customBenefits: []
        },
        isActive: true,
        createdAt: null,
        updatedAt: null
      },
      appBaseUrl: "https://cinedheu.app",
      renewalMode: "extend_from_current"
    });
    expect(checkout.configured).toBe(true);
    expect(checkout.checkoutUrl).toBe("https://pay.zapupi.com/pay/abc123");

    // 2. Spoofed webhook POST claiming Success when live order-status is Pending MUST NOT grant VIP
    const spoofed = await adapter.verifyWebhook(
      new Headers(),
      JSON.stringify({ order_id: "ord_spoofed", status: "Success", amount: "299.00" })
    );
    expect(spoofed.outcome).toBe("ignored");

    // 3. Verified order + underpayment rejection inside applyVerifiedPaymentOutcome
    const db = createMockFirestore({
      users: { u_inr: { email: "user@example.com", membershipType: "FREE", accountStatus: "active" } },
      vipPayments: {
        ord_zap_real: {
          orderId: "ord_zap_real",
          uid: "u_inr",
          planId: "vip_30_days",
          planName: "VIP Monthly",
          durationDays: 30,
          renewalMode: "extend_from_current",
          amount: 299,
          currency: "INR",
          provider: "zapupi",
          status: "pending"
        },
        ord_zap_underpaid: {
          orderId: "ord_zap_underpaid",
          uid: "u_inr",
          planId: "vip_30_days",
          planName: "VIP Monthly",
          durationDays: 30,
          renewalMode: "extend_from_current",
          amount: 499,
          currency: "INR",
          provider: "zapupi",
          status: "pending"
        }
      }
    });

    const verifiedHook = await adapter.verifyWebhook(
      new Headers(),
      JSON.stringify({ order_id: "ord_zap_real", status: "Success" })
    );
    expect(verifiedHook.outcome).toBe("verified");
    expect(verifiedHook.verifiedAmount).toBe(299);

    await expect(
      applyVerifiedPaymentOutcome({
        db,
        auth: null,
        messaging: null,
        eventId: "zap_underpaid",
        orderId: "ord_zap_underpaid",
        outcome: "verified",
        provider: "zapupi",
        verifiedAmount: 299
      })
    ).rejects.toThrow("PAYMENT_AMOUNT_MISMATCH");

    const okRes = await applyVerifiedPaymentOutcome({
      db,
      auth: null,
      messaging: null,
      eventId: verifiedHook.eventId,
      orderId: "ord_zap_real",
      outcome: "verified",
      provider: "zapupi",
      providerTransactionId: verifiedHook.providerTransactionId,
      verifiedAmount: verifiedHook.verifiedAmount
    });
    expect(okRes.status).toBe("verified");
    expect(db._dump("users").u_inr.membershipType).toBe("VIP");
  });

  it("strips unconfigured gateways and internal admin instructions from public user provider lists", () => {
    const publicList = toPublicPaymentProviders([
      {
        provider: "zapupi",
        label: "ZapUPI (INR / UPI)",
        configured: true,
        enabled: true,
        source: "admin_panel",
        instructions: "Configure your ZapUPI Key in Admin -> VIP -> Gateways."
      },
      {
        provider: "stripe",
        label: "Stripe (Cards / International & INR)",
        configured: false,
        enabled: false,
        source: "none",
        instructions: "Set STRIPE_SECRET_KEY in server env."
      }
    ]);

    expect(publicList).toEqual([
      {
        provider: "zapupi",
        label: "ZapUPI (INR / UPI)",
        configured: true
      }
    ]);
    expect(JSON.stringify(publicList)).not.toContain("Admin -> VIP");
    expect(JSON.stringify(publicList)).not.toContain("STRIPE_SECRET_KEY");
  });
});
