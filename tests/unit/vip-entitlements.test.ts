import { describe, expect, it } from "vitest";
import {
  DAY_MS,
  checkContentEntitlement,
  computeMembershipWindow,
  evaluateMembershipStatus,
  redeemVipCodeTransaction,
  runVipExpirySweep
} from "@/services/vip/entitlements";
import type { VipMembership } from "@/lib/schemas/vip";
import { hashString } from "@/lib/utils";
import { createMockFirestore } from "../helpers/mock-firestore";

describe("VIP entitlement evaluation & renewal lifecycle", () => {
  const baseTime = Date.UTC(2026, 5, 1, 12, 0, 0);

  it("grants VIP when status is active and expiresAt > server nowMs", () => {
    const memberships: VipMembership[] = [
      {
        membershipId: "m1",
        uid: "u1",
        planId: "vip_30_days",
        status: "active",
        source: "payment",
        startsAt: new Date(baseTime - 5 * DAY_MS).toISOString(),
        expiresAt: new Date(baseTime + 25 * DAY_MS).toISOString(),
        createdAt: null,
        updatedAt: new Date(baseTime - 5 * DAY_MS).toISOString(),
        paymentReference: "ord_1",
        grantedBy: null,
        lastModifiedBy: "payment:stripe"
      }
    ];
    const evalRes = evaluateMembershipStatus(memberships, baseTime);
    expect(evalRes.isVip).toBe(true);
    expect(evalRes.membershipType).toBe("VIP");
    expect(evalRes.effectiveStatus).toBe("active");
    expect(evalRes.remainingDays).toBe(25);
  });

  it("automatically expires VIP when server time passes expiresAt", () => {
    const memberships: VipMembership[] = [
      {
        membershipId: "m1",
        uid: "u1",
        planId: "vip_7_days",
        status: "active",
        source: "payment",
        startsAt: new Date(baseTime - 10 * DAY_MS).toISOString(),
        expiresAt: new Date(baseTime - 1000).toISOString(),
        createdAt: null,
        updatedAt: null,
        paymentReference: "ord_2",
        grantedBy: null,
        lastModifiedBy: "payment:stripe"
      }
    ];
    const evalRes = evaluateMembershipStatus(memberships, baseTime);
    expect(evalRes.isVip).toBe(false);
    expect(evalRes.membershipType).toBe("FREE");
    expect(evalRes.effectiveStatus).toBe("expired");
  });

  it("denies suspended or revoked memberships immediately regardless of future expiresAt", () => {
    const future = new Date(baseTime + 20 * DAY_MS).toISOString();
    const suspended = evaluateMembershipStatus(
      [
        {
          membershipId: "m_susp",
          uid: "u1",
          planId: "vip_30_days",
          status: "suspended",
          source: "admin_grant",
          startsAt: new Date(baseTime).toISOString(),
          expiresAt: future,
          createdAt: null,
          updatedAt: null,
          paymentReference: null,
          grantedBy: "admin1",
          lastModifiedBy: "admin1"
        }
      ],
      baseTime
    );
    expect(suspended.isVip).toBe(false);
    expect(suspended.effectiveStatus).toBe("suspended");

    const revoked = evaluateMembershipStatus(
      [
        {
          membershipId: "m_rev",
          uid: "u1",
          planId: "vip_30_days",
          status: "revoked",
          source: "payment",
          startsAt: new Date(baseTime).toISOString(),
          expiresAt: future,
          createdAt: null,
          updatedAt: null,
          paymentReference: "ord_x",
          grantedBy: null,
          lastModifiedBy: "refund:stripe"
        }
      ],
      baseTime
    );
    expect(revoked.isVip).toBe(false);
    expect(revoked.effectiveStatus).toBe("revoked");
  });

  it("applies extend_from_current vs start_from_now renewal rules accurately", () => {
    const activeExisting: VipMembership = {
      membershipId: "m_act",
      uid: "u1",
      planId: "vip_30_days",
      status: "active",
      source: "payment",
      startsAt: new Date(baseTime - 10 * DAY_MS).toISOString(),
      expiresAt: new Date(baseTime + 5 * DAY_MS).toISOString(),
      createdAt: null,
      updatedAt: null,
      paymentReference: "ord_prev",
      grantedBy: null,
      lastModifiedBy: "payment:stripe"
    };

    const extended = computeMembershipWindow({
      existing: activeExisting,
      durationDays: 30,
      renewalMode: "extend_from_current",
      nowMs: baseTime
    });
    expect(extended.isRenewal).toBe(true);
    expect(extended.startsAtMs).toBe(Date.parse(activeExisting.startsAt));
    expect(extended.expiresAtMs).toBe(baseTime + 35 * DAY_MS);

    const reset = computeMembershipWindow({
      existing: activeExisting,
      durationDays: 30,
      renewalMode: "start_from_now",
      nowMs: baseTime
    });
    expect(reset.startsAtMs).toBe(baseTime);
    expect(reset.expiresAtMs).toBe(baseTime + 30 * DAY_MS);
  });

  it("enforces server-side VIP gating per title, season, episode, and VIP category", async () => {
    const contentUrl = "https://movielinkbd.com/series/vip-show";
    const stableId = hashString(contentUrl);
    const db = createMockFirestore({
      contentEntitlements: {
        [stableId]: {
          accessLevel: "free",
          vipSeasonNumbers: ["2"],
          vipEpisodeIds: ["ep-vip-99"]
        }
      },
      vipMemberships: {
        mem_vip: {
          uid: "user_vip",
          planId: "vip_30_days",
          status: "active",
          source: "payment",
          startsAt: new Date(baseTime - DAY_MS).toISOString(),
          expiresAt: new Date(baseTime + 10 * DAY_MS).toISOString()
        },
        mem_exp: {
          uid: "user_free",
          planId: "vip_7_days",
          status: "expired",
          source: "payment",
          startsAt: new Date(baseTime - 10 * DAY_MS).toISOString(),
          expiresAt: new Date(baseTime - DAY_MS).toISOString()
        }
      }
    });

    // Free season 1 is open to guests
    const freeGuest = await checkContentEntitlement({
      db,
      contentUrl,
      seasonNum: "1",
      uid: null,
      nowMs: baseTime
    });
    expect(freeGuest.allowed).toBe(true);

    // VIP season 2 rejects guest (401) and non-VIP (403) but allows VIP (200) and admin (200)
    const vipSeasonGuest = await checkContentEntitlement({
      db,
      contentUrl,
      seasonNum: "2",
      uid: null,
      nowMs: baseTime
    });
    expect(vipSeasonGuest.allowed).toBe(false);
    expect(vipSeasonGuest.statusCode).toBe(401);

    const vipSeasonExpired = await checkContentEntitlement({
      db,
      contentUrl,
      seasonNum: "2",
      uid: "user_free",
      nowMs: baseTime
    });
    expect(vipSeasonExpired.allowed).toBe(false);
    expect(vipSeasonExpired.statusCode).toBe(403);

    const vipSeasonMember = await checkContentEntitlement({
      db,
      contentUrl,
      seasonNum: "2",
      uid: "user_vip",
      nowMs: baseTime
    });
    expect(vipSeasonMember.allowed).toBe(true);
    expect(vipSeasonMember.statusCode).toBe(200);

    // VIP Category gating by genre
    const vipCategoryDenied = await checkContentEntitlement({
      db,
      contentUrl: "https://movielinkbd.com/movie/other",
      genres: ["Exclusive Anime"],
      vipCategories: ["exclusive anime"],
      uid: "user_free",
      nowMs: baseTime
    });
    expect(vipCategoryDenied.allowed).toBe(false);
    expect(vipCategoryDenied.statusCode).toBe(403);
  });

  it("runVipExpirySweep expires past-due memberships, syncs users to FREE, and sends idempotent expiring reminders", async () => {
    const db = createMockFirestore({
      users: {
        u_expiring: { email: "soon@example.com", membershipType: "VIP", vipStatus: "active" },
        u_overdue: { email: "late@example.com", membershipType: "VIP", vipStatus: "active" }
      },
      vipMemberships: {
        mem_soon: {
          uid: "u_expiring",
          planId: "vip_30_days",
          planName: "VIP Monthly",
          status: "active",
          source: "payment",
          startsAt: new Date(baseTime - 28 * DAY_MS).toISOString(),
          expiresAt: new Date(baseTime + 2 * DAY_MS).toISOString()
        },
        mem_late: {
          uid: "u_overdue",
          planId: "vip_30_days",
          planName: "VIP Monthly",
          status: "active",
          source: "payment",
          startsAt: new Date(baseTime - 31 * DAY_MS).toISOString(),
          expiresAt: new Date(baseTime - 3600_000).toISOString()
        }
      }
    });

    const first = await runVipExpirySweep(db, null, null, baseTime);
    expect(first.checked).toBe(2);
    expect(first.expiredCount).toBe(1);
    expect(first.remindedCount).toBe(1);

    const lateUser = db._dump("users").u_overdue;
    expect(lateUser.membershipType).toBe("FREE");
    expect(lateUser.vipStatus).toBe("expired");

    // Second sweep at same time should not duplicate reminder
    const second = await runVipExpirySweep(db, null, null, baseTime + 1000);
    expect(second.expiredCount).toBe(0);
    expect(second.remindedCount).toBe(0);
  });

  it("redeemVipCodeTransaction enforces maxUses, expiry date, disabled flag, and prevents duplicate claims", async () => {
    const db = createMockFirestore({
      users: {
        u1: { email: "one@example.com", membershipType: "FREE" },
        u2: { email: "two@example.com", membershipType: "FREE" },
        u3: { email: "three@example.com", membershipType: "FREE" }
      },
      vipRedeemCodes: {
        "TWOVIP-2026": {
          code: "TWOVIP-2026",
          durationDays: 14,
          maxUses: 2,
          usedCount: 0,
          redeemedByUids: [],
          redemptions: [],
          expiresAt: new Date(baseTime + 7 * DAY_MS).toISOString(),
          planName: "VIP Two-User Pass",
          isActive: true
        },
        "EXPIRED-CODE": {
          code: "EXPIRED-CODE",
          durationDays: 30,
          maxUses: 5,
          usedCount: 0,
          redeemedByUids: [],
          expiresAt: new Date(baseTime - 1000).toISOString(),
          isActive: true
        },
        "DISABLED-CODE": {
          code: "DISABLED-CODE",
          durationDays: 30,
          maxUses: 5,
          usedCount: 0,
          redeemedByUids: [],
          expiresAt: null,
          isActive: false
        }
      }
    });

    // User 1 claims successfully
    const c1 = await redeemVipCodeTransaction({
      db,
      auth: null,
      messaging: null,
      uid: "u1",
      userEmail: "one@example.com",
      code: "twovip-2026",
      nowMs: baseTime
    });
    expect(c1.ok).toBe(true);
    if (c1.ok) expect(c1.durationDays).toBe(14);
    expect(db._dump("users").u1.membershipType).toBe("VIP");

    // Duplicate claim by same User 1 rejected
    const dup = await redeemVipCodeTransaction({
      db,
      auth: null,
      messaging: null,
      uid: "u1",
      userEmail: "one@example.com",
      code: "TWOVIP-2026",
      nowMs: baseTime + 1000
    });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.errorCode).toBe("REDEEM_ALREADY_CLAIMED");

    // User 2 claims successfully (maxUses = 2 reached)
    const c2 = await redeemVipCodeTransaction({
      db,
      auth: null,
      messaging: null,
      uid: "u2",
      userEmail: "two@example.com",
      code: "TWOVIP-2026",
      nowMs: baseTime + 2000
    });
    expect(c2.ok).toBe(true);

    // User 3 rejected because maxUses (2) is exhausted
    const c3 = await redeemVipCodeTransaction({
      db,
      auth: null,
      messaging: null,
      uid: "u3",
      userEmail: "three@example.com",
      code: "TWOVIP-2026",
      nowMs: baseTime + 3000
    });
    expect(c3.ok).toBe(false);
    if (!c3.ok) expect(c3.errorCode).toBe("REDEEM_EXHAUSTED");

    // Expired & Disabled codes rejected cleanly
    const exp = await redeemVipCodeTransaction({
      db,
      auth: null,
      messaging: null,
      uid: "u3",
      userEmail: "three@example.com",
      code: "EXPIRED-CODE",
      nowMs: baseTime
    });
    expect(exp.ok).toBe(false);
    if (!exp.ok) expect(exp.errorCode).toBe("REDEEM_EXPIRED");

    const dis = await redeemVipCodeTransaction({
      db,
      auth: null,
      messaging: null,
      uid: "u3",
      userEmail: "three@example.com",
      code: "DISABLED-CODE",
      nowMs: baseTime
    });
    expect(dis.ok).toBe(false);
    if (!dis.ok) expect(dis.errorCode).toBe("REDEEM_DISABLED");
  });
});
