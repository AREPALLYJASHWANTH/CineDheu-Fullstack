import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminAuth, getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { AdminVipActionSchema, type VipNotificationEvent } from "@/lib/schemas/vip";
import {
  computeMembershipWindow,
  DAY_MS,
  DEFAULT_VIP_PLANS,
  getUserVipEvaluation,
  syncUserVipMirrorAndClaim,
  vipNotificationCopy
} from "@/services/vip/entitlements";
import { dispatchIdempotentUserNotification } from "@/services/notifications";
import { writeVipAudit } from "@/services/audit";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { uid } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = AdminVipActionSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid VIP action payload.", 422);
  }

  const db = getAdminDb();
  const auth = getAdminAuth();
  const messaging = getAdminMessaging();
  const nowMs = Date.now();
  const payload = parsed.data;

  const { evaluation } = await getUserVipEvaluation(db, uid, nowMs);
  const current = evaluation.activeMembership;

  const resolvePlan = async (planId: string) => {
    const snap = await db.collection("vipPlans").doc(planId).get();
    if (snap.exists) {
      const d = snap.data() || {};
      return {
        planId: String(d.planId || planId),
        name: String(d.name || planId),
        durationDays: Number(d.durationDays || 30)
      };
    }
    const fallback = DEFAULT_VIP_PLANS.find((p) => p.planId === planId);
    if (fallback) return { planId: fallback.planId, name: fallback.name, durationDays: fallback.durationDays };
    return null;
  };

  let targetMembershipId = current?.membershipId || "";
  let notifEvent: VipNotificationEvent | null = null;
  let planNameForNotif = current?.planName || current?.planId || "NovaFilm VIP";
  let expiresAtIsoForNotif = current?.expiresAt || "";

  if (payload.action === "grant") {
    const plan = await resolvePlan(payload.planId);
    if (!plan) return jsonError("NOT_FOUND", `VIP plan '${payload.planId}' not found.`, 404);
    const days = payload.durationDays ?? plan.durationDays;
    const window = computeMembershipWindow({
      existing: current && current.status === "active" ? current : null,
      durationDays: days,
      renewalMode: "extend_from_current",
      nowMs
    });
    const ref =
      current && current.status === "active" && Date.parse(current.expiresAt) > nowMs
        ? db.collection("vipMemberships").doc(current.membershipId)
        : db.collection("vipMemberships").doc();
    targetMembershipId = ref.id;
    expiresAtIsoForNotif = new Date(window.expiresAtMs).toISOString();
    planNameForNotif = plan.name;

    // Manual grants NEVER fabricate a payment record; source is strictly admin_grant.
    await ref.set(
      {
        membershipId: targetMembershipId,
        uid,
        planId: plan.planId,
        planName: plan.name,
        status: "active",
        source: "admin_grant",
        startsAt: new Date(window.startsAtMs).toISOString(),
        expiresAt: expiresAtIsoForNotif,
        paymentReference: null,
        grantedBy: authRes.actor.uid,
        lastModifiedBy: authRes.actor.uid,
        notes: payload.notes || "",
        updatedAt: FieldValue.serverTimestamp(),
        ...(current && current.status === "active" && Date.parse(current.expiresAt) > nowMs
          ? {}
          : { createdAt: FieldValue.serverTimestamp() })
      },
      { merge: true }
    );
    notifEvent = window.isRenewal ? "vip_renewed" : "vip_activated";
  } else {
    if (!current) {
      return jsonError("NOT_FOUND", "This user has no VIP membership record to modify.", 404);
    }
    const ref = db.collection("vipMemberships").doc(current.membershipId);
    targetMembershipId = current.membershipId;

    if (payload.action === "revoke") {
      await ref.set(
        {
          status: "revoked",
          lastModifiedBy: authRes.actor.uid,
          notes: payload.notes || current.notes || "",
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      notifEvent = "vip_revoked";
    } else if (payload.action === "suspend") {
      await ref.set(
        {
          status: "suspended",
          lastModifiedBy: authRes.actor.uid,
          notes: payload.notes || current.notes || "",
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      notifEvent = "vip_suspended";
    } else if (payload.action === "restore") {
      const expMs = Date.parse(current.expiresAt);
      const nextExpiresAt =
        Number.isFinite(expMs) && expMs > nowMs
          ? current.expiresAt
          : new Date(nowMs + 7 * DAY_MS).toISOString();
      expiresAtIsoForNotif = nextExpiresAt;
      await ref.set(
        {
          status: "active",
          expiresAt: nextExpiresAt,
          lastModifiedBy: authRes.actor.uid,
          notes: payload.notes || current.notes || "",
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      notifEvent = "vip_restored";
    } else if (payload.action === "extend") {
      let nextExpMs: number;
      if (payload.expiresAt) {
        nextExpMs = Date.parse(payload.expiresAt);
      } else {
        const days = payload.extendDays || 30;
        const base = Math.max(nowMs, Date.parse(current.expiresAt) || nowMs);
        nextExpMs = base + days * DAY_MS;
      }
      if (!Number.isFinite(nextExpMs)) {
        return jsonError("VALIDATION_ERROR", "Invalid expiry date.", 422);
      }
      expiresAtIsoForNotif = new Date(nextExpMs).toISOString();
      await ref.set(
        {
          status: nextExpMs > nowMs ? "active" : "expired",
          expiresAt: expiresAtIsoForNotif,
          lastModifiedBy: authRes.actor.uid,
          notes: payload.notes || current.notes || "",
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      notifEvent = "vip_renewed";
    } else if (payload.action === "change_plan") {
      const plan = await resolvePlan(payload.planId);
      if (!plan) return jsonError("NOT_FOUND", `VIP plan '${payload.planId}' not found.`, 404);
      planNameForNotif = plan.name;
      const nextExpiresAt = payload.recalculateExpiry
        ? new Date(nowMs + plan.durationDays * DAY_MS).toISOString()
        : current.expiresAt;
      expiresAtIsoForNotif = nextExpiresAt;
      await ref.set(
        {
          planId: plan.planId,
          planName: plan.name,
          expiresAt: nextExpiresAt,
          lastModifiedBy: authRes.actor.uid,
          notes: payload.notes || current.notes || "",
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      notifEvent = "vip_benefits_announced";
    } else if (payload.action === "update_notes") {
      await ref.set(
        {
          notes: payload.notes,
          lastModifiedBy: authRes.actor.uid,
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    }
  }

  const { evaluation: nextEval } = await getUserVipEvaluation(db, uid, nowMs);
  await syncUserVipMirrorAndClaim({ db, auth, uid, evaluation: nextEval });

  if (notifEvent) {
    const copy = vipNotificationCopy(notifEvent, planNameForNotif, expiresAtIsoForNotif);
    await dispatchIdempotentUserNotification(db, messaging, uid, {
      notificationId: `${notifEvent}_${targetMembershipId}_${nowMs}`,
      title: copy.title,
      message: copy.message,
      type: "announcement",
      vipEvent: notifEvent,
      link: "/vip"
    });
  }

  await writeVipAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    targetUid: uid,
    action: `vip.admin.${payload.action}`,
    entity: targetMembershipId,
    before: current,
    after: { ...payload, resultingEvaluation: nextEval }
  });

  return NextResponse.json({
    ok: true,
    uid,
    membershipId: targetMembershipId,
    evaluation: nextEval
  });
}
