import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { Auth } from "firebase-admin/auth";
import type { Messaging } from "firebase-admin/messaging";
import type {
  ContentAccessLevel,
  MembershipStatus,
  MembershipType,
  VipMembership,
  VipNotificationEvent,
  VipPlan
} from "@/lib/schemas/vip";
import { hashString, toIsoStringSafe } from "@/lib/utils";
import { writeVipAudit } from "@/services/audit";
import { dispatchIdempotentUserNotification } from "@/services/notifications";

export const DAY_MS = 86_400_000;

export const DEFAULT_VIP_PLANS: Array<Omit<VipPlan, "createdAt" | "updatedAt">> = [
  {
    planId: "vip_7_days",
    name: "VIP Weekly Pass",
    description: "7 days of full VIP access to exclusive movies, series, and premium features.",
    price: 99,
    currency: "INR",
    durationDays: 7,
    preset: "7_days",
    benefits: {
      vipOnlyMovies: true,
      vipOnlySeriesAndEpisodes: true,
      vipOnlyCategories: true,
      adFreeExperience: true,
      premiumPlayerFeatures: true,
      exclusiveProfileThemes: true,
      vipBadge: true,
      priorityFeatureAccess: true,
      customBenefits: ["7-day starter pass"]
    },
    isActive: true
  },
  {
    planId: "vip_30_days",
    name: "VIP Monthly",
    description: "30 days of unlimited VIP streaming, exclusive titles, themes, and priority access.",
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
      customBenefits: ["Best for monthly streaming"]
    },
    isActive: true
  },
  {
    planId: "vip_90_days",
    name: "VIP Quarterly",
    description: "90 days of VIP membership with savings across movies, series, natok, and anime.",
    price: 799,
    currency: "INR",
    durationDays: 90,
    preset: "90_days",
    benefits: {
      vipOnlyMovies: true,
      vipOnlySeriesAndEpisodes: true,
      vipOnlyCategories: true,
      adFreeExperience: true,
      premiumPlayerFeatures: true,
      exclusiveProfileThemes: true,
      vipBadge: true,
      priorityFeatureAccess: true,
      customBenefits: ["Save over monthly billing"]
    },
    isActive: true
  },
  {
    planId: "vip_180_days",
    name: "VIP Half-Year",
    description: "180 days of uninterrupted VIP membership and exclusive profile customization.",
    price: 1499,
    currency: "INR",
    durationDays: 180,
    preset: "180_days",
    benefits: {
      vipOnlyMovies: true,
      vipOnlySeriesAndEpisodes: true,
      vipOnlyCategories: true,
      adFreeExperience: true,
      premiumPlayerFeatures: true,
      exclusiveProfileThemes: true,
      vipBadge: true,
      priorityFeatureAccess: true,
      customBenefits: ["6-month value bundle"]
    },
    isActive: true
  },
  {
    planId: "vip_365_days",
    name: "VIP Annual",
    description: "365 days of full CineDheu VIP access with maximum yearly savings.",
    price: 2699,
    currency: "INR",
    durationDays: 365,
    preset: "365_days",
    benefits: {
      vipOnlyMovies: true,
      vipOnlySeriesAndEpisodes: true,
      vipOnlyCategories: true,
      adFreeExperience: true,
      premiumPlayerFeatures: true,
      exclusiveProfileThemes: true,
      vipBadge: true,
      priorityFeatureAccess: true,
      customBenefits: ["Full-year VIP pass"]
    },
    isActive: true
  }
];

export interface EvaluatedMembership {
  membershipType: MembershipType;
  isVip: boolean;
  effectiveStatus: MembershipStatus | "none";
  remainingDays: number;
  activeMembership: VipMembership | null;
  serverTime: string;
}

export function normalizeMembershipDoc(id: string, data: Record<string, unknown>): VipMembership {
  const startsAt = toIsoStringSafe(data.startsAt) || new Date(0).toISOString();
  const expiresAt = toIsoStringSafe(data.expiresAt) || new Date(0).toISOString();
  return {
    membershipId: String(data.membershipId || id),
    uid: String(data.uid || ""),
    planId: String(data.planId || ""),
    planName: typeof data.planName === "string" ? data.planName : undefined,
    status: (["active", "expired", "suspended", "revoked"].includes(String(data.status))
      ? data.status
      : "expired") as MembershipStatus,
    source: data.source === "admin_grant" ? "admin_grant" : data.source === "redeem_code" ? "redeem_code" : "payment",
    startsAt,
    expiresAt,
    createdAt: toIsoStringSafe(data.createdAt),
    updatedAt: toIsoStringSafe(data.updatedAt),
    paymentReference: typeof data.paymentReference === "string" ? data.paymentReference : null,
    grantedBy: typeof data.grantedBy === "string" ? data.grantedBy : null,
    lastModifiedBy: typeof data.lastModifiedBy === "string" ? data.lastModifiedBy : null,
    notes: typeof data.notes === "string" ? data.notes : undefined
  };
}

/**
 * Computes effective VIP status strictly from trusted server time (`nowMs`).
 */
export function evaluateMembershipStatus(
  memberships: VipMembership[],
  nowMs = Date.now()
): EvaluatedMembership {
  const serverTime = new Date(nowMs).toISOString();
  if (!memberships.length) {
    return {
      membershipType: "FREE",
      isVip: false,
      effectiveStatus: "none",
      remainingDays: 0,
      activeMembership: null,
      serverTime
    };
  }

  // Prefer currently active & non-expired record, else most recently updated record
  const sorted = [...memberships].sort((a, b) => {
    const aActive = a.status === "active" && Date.parse(a.expiresAt) > nowMs ? 1 : 0;
    const bActive = b.status === "active" && Date.parse(b.expiresAt) > nowMs ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    const bTime = Date.parse(b.updatedAt || b.expiresAt || "0") || 0;
    const aTime = Date.parse(a.updatedAt || a.expiresAt || "0") || 0;
    return bTime - aTime;
  });

  const primary = sorted[0];
  const expiresMs = Date.parse(primary.expiresAt);
  const isActuallyActive =
    primary.status === "active" && Number.isFinite(expiresMs) && expiresMs > nowMs;

  if (isActuallyActive) {
    const remainingDays = Math.max(1, Math.ceil((expiresMs - nowMs) / DAY_MS));
    return {
      membershipType: "VIP",
      isVip: true,
      effectiveStatus: "active",
      remainingDays,
      activeMembership: primary,
      serverTime
    };
  }

  const effectiveStatus: MembershipStatus =
    primary.status === "active" ? "expired" : primary.status;

  return {
    membershipType: "FREE",
    isVip: false,
    effectiveStatus,
    remainingDays: 0,
    activeMembership: {
      ...primary,
      status: effectiveStatus
    },
    serverTime
  };
}

/**
 * Documented renewal calculation rule:
 * - "extend_from_current" (default): if the user currently has an active non-expired
 *   VIP membership, the renewal adds `durationDays` onto `current.expiresAt` and preserves
 *   `current.startsAt`, updating the same membership document so no overlapping records exist.
 * - "start_from_now" (or when no active non-expired membership exists): starts at `nowMs`
 *   and expires at `nowMs + durationDays * DAY_MS`.
 */
export function computeMembershipWindow(opts: {
  existing: VipMembership | null;
  durationDays: number;
  renewalMode?: "extend_from_current" | "start_from_now";
  nowMs?: number;
}): { startsAtMs: number; expiresAtMs: number; isRenewal: boolean } {
  const nowMs = opts.nowMs ?? Date.now();
  const durationMs = Math.max(1, opts.durationDays) * DAY_MS;
  const existing = opts.existing;
  const existingExp = existing ? Date.parse(existing.expiresAt) : 0;
  const existingActive =
    existing !== null && existing.status === "active" && Number.isFinite(existingExp) && existingExp > nowMs;

  if (existingActive && opts.renewalMode !== "start_from_now") {
    const existingStart = Date.parse(existing.startsAt);
    return {
      startsAtMs: Number.isFinite(existingStart) && existingStart > 0 ? existingStart : nowMs,
      expiresAtMs: existingExp + durationMs,
      isRenewal: true
    };
  }

  return {
    startsAtMs: nowMs,
    expiresAtMs: nowMs + durationMs,
    isRenewal: existing !== null
  };
}

export async function getUserVipEvaluation(
  db: Firestore,
  uid: string,
  nowMs = Date.now()
): Promise<{ evaluation: EvaluatedMembership; history: VipMembership[] }> {
  const snap = await db.collection("vipMemberships").where("uid", "==", uid).limit(20).get();
  const history = snap.docs.map((d) => normalizeMembershipDoc(d.id, d.data()));
  const evaluation = evaluateMembershipStatus(history, nowMs);
  return { evaluation, history };
}

export async function syncUserVipMirrorAndClaim(opts: {
  db: Firestore;
  auth: Auth | null;
  uid: string;
  evaluation: EvaluatedMembership;
}) {
  const { db, auth, uid, evaluation } = opts;
  const active = evaluation.activeMembership;
  await db
    .collection("users")
    .doc(uid)
    .set(
      {
        membershipType: evaluation.membershipType,
        vipStatus: evaluation.effectiveStatus,
        vipPlanId: active?.planId || null,
        vipPlanName: active?.planName || null,
        vipMembershipId: active?.membershipId || null,
        vipExpiresAt: active?.expiresAt || null,
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );

  if (auth) {
    try {
      const userRecord = await auth.getUser(uid);
      const existing = (userRecord.customClaims || {}) as Record<string, unknown>;
      const nextClaims = {
        ...existing,
        vip: evaluation.isVip,
        vipExpiresAt: evaluation.isVip && active ? Date.parse(active.expiresAt) : null
      };
      await auth.setCustomUserClaims(uid, nextClaims);
    } catch {
      // Auth user may not exist in isolated emulator/unit scenarios
    }
  }
}

export async function checkContentEntitlement(opts: {
  db: Firestore | null;
  contentUrl: string;
  seasonNum?: string;
  episodeId?: string;
  genres?: string[];
  vipCategories?: string[];
  uid?: string | null;
  isAdmin?: boolean;
  nowMs?: number;
}): Promise<{
  allowed: boolean;
  accessLevel: ContentAccessLevel;
  reason: string;
  statusCode: 200 | 401 | 403;
  membershipType: MembershipType;
}> {
  const { db, contentUrl, seasonNum, episodeId, genres = [], vipCategories = [], uid, isAdmin } = opts;
  const nowMs = opts.nowMs ?? Date.now();

  let accessLevel: ContentAccessLevel = "free";
  let vipSeasons: string[] = [];
  let vipEpisodes: string[] = [];

  if (db) {
    const stableId = hashString(contentUrl);
    const [entSnap, ovSnap, customSnap] = await Promise.all([
      db.collection("contentEntitlements").doc(stableId).get().catch(() => null),
      db.collection("catalogueOverrides").doc(stableId).get().catch(() => null),
      db.collection("customCatalogue").doc(stableId).get().catch(() => null)
    ]);

    if (entSnap?.exists) {
      const d = entSnap.data() || {};
      if (d.accessLevel === "vip_only") accessLevel = "vip_only";
      if (Array.isArray(d.vipSeasonNumbers)) vipSeasons = d.vipSeasonNumbers.map(String);
      if (Array.isArray(d.vipEpisodeIds)) vipEpisodes = d.vipEpisodeIds.map(String);
    }
    if (ovSnap?.exists) {
      const d = ovSnap.data() || {};
      if (d.accessLevel === "vip_only") accessLevel = "vip_only";
      if (Array.isArray(d.vipSeasonNumbers)) vipSeasons = [...new Set([...vipSeasons, ...d.vipSeasonNumbers.map(String)])];
      if (Array.isArray(d.vipEpisodeIds)) vipEpisodes = [...new Set([...vipEpisodes, ...d.vipEpisodeIds.map(String)])];
    }
    if (customSnap?.exists) {
      const d = customSnap.data() || {};
      if (d.accessLevel === "vip_only") accessLevel = "vip_only";
    }
  }

  if (seasonNum && vipSeasons.includes(String(seasonNum))) {
    accessLevel = "vip_only";
  }
  if (episodeId && vipEpisodes.includes(String(episodeId))) {
    accessLevel = "vip_only";
  }
  if (genres.length && vipCategories.length) {
    const vipSet = new Set(vipCategories.map((c) => c.trim().toLowerCase()));
    if (genres.some((g) => vipSet.has(g.trim().toLowerCase()))) {
      accessLevel = "vip_only";
    }
  }

  if (accessLevel === "free") {
    return {
      allowed: true,
      accessLevel: "free",
      reason: "free_content",
      statusCode: 200,
      membershipType: "FREE"
    };
  }

  if (isAdmin) {
    return {
      allowed: true,
      accessLevel: "vip_only",
      reason: "admin_authorized",
      statusCode: 200,
      membershipType: "VIP"
    };
  }

  if (!uid) {
    return {
      allowed: false,
      accessLevel: "vip_only",
      reason: "Sign in with a VIP membership to access this content.",
      statusCode: 401,
      membershipType: "FREE"
    };
  }

  if (!db) {
    return {
      allowed: false,
      accessLevel: "vip_only",
      reason: "VIP verification requires server Firestore credentials.",
      statusCode: 403,
      membershipType: "FREE"
    };
  }

  const { evaluation } = await getUserVipEvaluation(db, uid, nowMs);
  if (evaluation.isVip) {
    return {
      allowed: true,
      accessLevel: "vip_only",
      reason: "active_vip",
      statusCode: 200,
      membershipType: "VIP"
    };
  }

  return {
    allowed: false,
    accessLevel: "vip_only",
    reason:
      evaluation.effectiveStatus === "suspended"
        ? "Your VIP membership is currently suspended."
        : evaluation.effectiveStatus === "revoked"
          ? "Your VIP membership has been revoked."
          : evaluation.effectiveStatus === "expired"
            ? "Your VIP membership has expired. Renew to regain access."
            : "This content requires an active CineDheu VIP membership.",
    statusCode: 403,
    membershipType: "FREE"
  };
}

export function vipNotificationCopy(event: VipNotificationEvent, planName: string, expiresAtIso?: string): {
  title: string;
  message: string;
} {
  const dateText = expiresAtIso ? new Date(expiresAtIso).toUTCString() : "";
  switch (event) {
    case "vip_activated":
      return {
        title: "CineDheu VIP Activated",
        message: `Welcome to ${planName}. Your VIP benefits are now active${dateText ? ` until ${dateText}` : ""}.`
      };
    case "vip_renewed":
      return {
        title: "CineDheu VIP Renewed",
        message: `Your ${planName} membership has been renewed${dateText ? ` until ${dateText}` : ""}.`
      };
    case "vip_expiring_soon":
      return {
        title: "VIP Membership Expiring Soon",
        message: `Your ${planName} membership will expire soon${dateText ? ` on ${dateText}` : ""}. Renew now to keep VIP access.`
      };
    case "vip_expired":
      return {
        title: "VIP Membership Expired",
        message: `Your ${planName} membership has expired. Your watchlist and history are preserved; renew anytime.`
      };
    case "vip_suspended":
      return {
        title: "VIP Membership Suspended",
        message: `Your ${planName} membership has been temporarily suspended by an administrator.`
      };
    case "vip_restored":
      return {
        title: "VIP Membership Restored",
        message: `Your ${planName} membership has been restored and VIP access is active again.`
      };
    case "vip_revoked":
      return {
        title: "VIP Membership Revoked",
        message: `Your ${planName} membership has been revoked.`
      };
    case "vip_benefits_announced":
      return {
        title: "New VIP Benefits Available",
        message: `Explore the latest VIP benefits included in ${planName}.`
      };
  }
}

/**
 * Expires overdue active memberships and sends idempotent expiry / expiring-soon alerts.
 */
export async function runVipExpirySweep(
  db: Firestore,
  auth: Auth | null,
  messaging: Messaging | null,
  nowMs = Date.now()
): Promise<{
  checked: number;
  expiredCount: number;
  remindedCount: number;
}> {
  const snap = await db.collection("vipMemberships").where("status", "==", "active").limit(500).get();
  let expiredCount = 0;
  let remindedCount = 0;

  for (const doc of snap.docs) {
    const m = normalizeMembershipDoc(doc.id, doc.data());
    const expMs = Date.parse(m.expiresAt);
    if (!Number.isFinite(expMs)) continue;

    if (expMs <= nowMs) {
      await doc.ref.set(
        {
          status: "expired",
          lastModifiedBy: "system_expiry_job",
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      const { evaluation } = await getUserVipEvaluation(db, m.uid, nowMs);
      await syncUserVipMirrorAndClaim({ db, auth, uid: m.uid, evaluation });

      const copy = vipNotificationCopy("vip_expired", m.planName || m.planId, m.expiresAt);
      await dispatchIdempotentUserNotification(db, messaging, m.uid, {
        notificationId: `vip_expired_${m.membershipId}`,
        title: copy.title,
        message: copy.message,
        type: "announcement",
        vipEvent: "vip_expired",
        link: "/vip"
      });
      await writeVipAudit(db, {
        actorUid: "system_expiry_job",
        actorEmail: "system",
        targetUid: m.uid,
        action: "vip.membership.expired",
        entity: m.membershipId,
        before: { status: "active", expiresAt: m.expiresAt },
        after: { status: "expired" }
      });
      expiredCount++;
    } else if (expMs - nowMs <= 3 * DAY_MS) {
      const copy = vipNotificationCopy("vip_expiring_soon", m.planName || m.planId, m.expiresAt);
      const res = await dispatchIdempotentUserNotification(db, messaging, m.uid, {
        notificationId: `vip_expiring_soon_${m.membershipId}`,
        title: copy.title,
        message: copy.message,
        type: "announcement",
        vipEvent: "vip_expiring_soon",
        link: "/vip"
      });
      if (res.created) remindedCount++;
    }
  }

  return {
    checked: snap.size,
    expiredCount,
    remindedCount
  };
}

export async function redeemVipCodeTransaction(opts: {
  db: Firestore;
  auth: Auth | null;
  messaging: Messaging | null;
  uid: string;
  userEmail: string;
  code: string;
  nowMs?: number;
}): Promise<
  | {
      ok: true;
      code: string;
      membershipId: string;
      planName: string;
      durationDays: number;
      expiresAt: string;
    }
  | {
      ok: false;
      errorCode: string;
      message: string;
      status: number;
    }
> {
  const { db, auth, messaging, uid, userEmail } = opts;
  const nowMs = opts.nowMs ?? Date.now();
  const normalizedCode = opts.code.trim().toUpperCase();
  const codeRef = db.collection("vipRedeemCodes").doc(normalizedCode);

  try {
    const txRes = await db.runTransaction(async (tx) => {
      const codeSnap = await tx.get(codeRef);
      if (!codeSnap.exists) {
        throw new Error("REDEEM_NOT_FOUND");
      }
      const c = codeSnap.data() || {};
      if (c.isActive === false) {
        throw new Error("REDEEM_DISABLED");
      }
      const codeExpiresIso = toIsoStringSafe(c.expiresAt);
      if (codeExpiresIso && Date.parse(codeExpiresIso) <= nowMs) {
        throw new Error("REDEEM_EXPIRED");
      }
      const maxUses = Math.max(1, Number(c.maxUses || 1));
      const usedCount = Number(c.usedCount || 0);
      const redeemedByUids = Array.isArray(c.redeemedByUids) ? c.redeemedByUids.map(String) : [];
      if (usedCount >= maxUses) {
        throw new Error("REDEEM_EXHAUSTED");
      }
      if (redeemedByUids.includes(uid)) {
        throw new Error("REDEEM_ALREADY_CLAIMED");
      }

      const durationDays = Math.max(1, Number(c.durationDays || 7));
      const planName = String(c.planName || "VIP Redeem Pass");

      const existingMembershipsSnap = await tx.get(
        db.collection("vipMemberships").where("uid", "==", uid).limit(10)
      );
      const existingList = existingMembershipsSnap.docs.map((d) =>
        normalizeMembershipDoc(d.id, d.data())
      );
      const activeExisting =
        existingList.find(
          (m) => m.status === "active" && Date.parse(m.expiresAt) > nowMs
        ) || null;

      const window = computeMembershipWindow({
        existing: activeExisting,
        durationDays,
        renewalMode: "extend_from_current",
        nowMs
      });

      const membershipRef = activeExisting
        ? db.collection("vipMemberships").doc(activeExisting.membershipId)
        : db.collection("vipMemberships").doc();
      const membershipId = membershipRef.id;
      const startsAtIso = new Date(window.startsAtMs).toISOString();
      const expiresAtIso = new Date(window.expiresAtMs).toISOString();

      tx.set(
        membershipRef,
        {
          membershipId,
          uid,
          planId: `redeem_${normalizedCode}`,
          planName,
          status: "active",
          source: "redeem_code",
          startsAt: startsAtIso,
          expiresAt: expiresAtIso,
          paymentReference: `code:${normalizedCode}`,
          grantedBy: String(c.createdBy || "admin"),
          lastModifiedBy: `redeem:${uid}`,
          updatedAt: FieldValue.serverTimestamp(),
          ...(activeExisting ? {} : { createdAt: FieldValue.serverTimestamp() })
        },
        { merge: true }
      );

      const nextUsedCount = usedCount + 1;
      const redemptions = Array.isArray(c.redemptions) ? [...c.redemptions] : [];
      redemptions.push({
        uid,
        email: userEmail || "",
        redeemedAt: new Date(nowMs).toISOString(),
        membershipId
      });

      tx.set(
        codeRef,
        {
          usedCount: nextUsedCount,
          redeemedByUids: [...redeemedByUids, uid],
          redemptions,
          status: nextUsedCount >= maxUses ? "exhausted" : "active",
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );

      return {
        membershipId,
        planName,
        durationDays,
        expiresAtIso,
        isRenewal: window.isRenewal
      };
    });

    const { evaluation } = await getUserVipEvaluation(db, uid, nowMs);
    await syncUserVipMirrorAndClaim({ db, auth, uid, evaluation });

    const notifEvent = txRes.isRenewal ? "vip_renewed" : "vip_activated";
    const copy = vipNotificationCopy(notifEvent, `${txRes.planName} (${txRes.durationDays}d)`, txRes.expiresAtIso);
    await dispatchIdempotentUserNotification(db, messaging, uid, {
      notificationId: `vip_redeem_${normalizedCode}_${uid}`,
      title: copy.title,
      message: copy.message,
      type: "announcement",
      vipEvent: notifEvent,
      link: "/vip"
    });

    await writeVipAudit(db, {
      actorUid: uid,
      actorEmail: userEmail,
      targetUid: uid,
      action: "vip.code.redeemed",
      entity: normalizedCode,
      after: {
        membershipId: txRes.membershipId,
        durationDays: txRes.durationDays,
        expiresAt: txRes.expiresAtIso
      }
    });

    return {
      ok: true,
      code: normalizedCode,
      membershipId: txRes.membershipId,
      planName: txRes.planName,
      durationDays: txRes.durationDays,
      expiresAt: txRes.expiresAtIso
    };
  } catch (err) {
    const codeMsg = err instanceof Error ? err.message : "REDEEM_FAILED";
    if (codeMsg === "REDEEM_NOT_FOUND") {
      return { ok: false, errorCode: "REDEEM_NOT_FOUND", message: "Invalid redeem code.", status: 404 };
    }
    if (codeMsg === "REDEEM_DISABLED") {
      return { ok: false, errorCode: "REDEEM_DISABLED", message: "This redeem code has been disabled by an administrator.", status: 403 };
    }
    if (codeMsg === "REDEEM_EXPIRED") {
      return { ok: false, errorCode: "REDEEM_EXPIRED", message: "This redeem code has expired.", status: 410 };
    }
    if (codeMsg === "REDEEM_EXHAUSTED") {
      return { ok: false, errorCode: "REDEEM_EXHAUSTED", message: "This redeem code has reached its maximum usage limit.", status: 409 };
    }
    if (codeMsg === "REDEEM_ALREADY_CLAIMED") {
      return { ok: false, errorCode: "REDEEM_ALREADY_CLAIMED", message: "You have already redeemed this code on your account.", status: 409 };
    }
    return { ok: false, errorCode: "REDEEM_FAILED", message: codeMsg, status: 500 };
  }
}
