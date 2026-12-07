import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { evaluateMembershipStatus, normalizeMembershipDoc } from "@/services/vip/entitlements";
import { getConfiguredPaymentProviders } from "@/services/vip/payments";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;

  const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
  const providers = await getConfiguredPaymentProviders(db);

  if (!db) {
    return jsonError(
      "FIREBASE_ADMIN_NOT_CONFIGURED",
      "VIP administration requires Firebase Admin SDK credentials.",
      503,
      { providers }
    );
  }

  const nowMs = Date.now();
  const [membersSnap, paymentsSnap, auditSnap, plansSnap, usersSnap] = await Promise.all([
    db.collection("vipMemberships").limit(500).get(),
    db.collection("vipPayments").limit(500).get(),
    db.collection("vipAudit").orderBy("createdAt", "desc").limit(50).get().catch(() => db.collection("vipAudit").limit(50).get()),
    db.collection("vipPlans").limit(30).get(),
    db.collection("users").limit(500).get()
  ]);

  const memberships = membersSnap.docs.map((d) => normalizeMembershipDoc(d.id, d.data()));
  let active = 0;
  let expired = 0;
  let suspended = 0;
  let revoked = 0;
  let paidCount = 0;
  let adminGrantCount = 0;
  let expiringSoonCount = 0;
  const planCounts: Record<string, number> = {};
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;

  for (const m of memberships) {
    const ev = evaluateMembershipStatus([m], nowMs);
    if (ev.effectiveStatus === "active") {
      active++;
      const expMs = Date.parse(m.expiresAt || "");
      if (Number.isFinite(expMs) && expMs - nowMs <= sevenDaysMs) {
        expiringSoonCount++;
      }
      const pName = m.planName || m.planId || "VIP";
      planCounts[pName] = (planCounts[pName] || 0) + 1;
    } else if (ev.effectiveStatus === "expired") expired++;
    else if (ev.effectiveStatus === "suspended") suspended++;
    else if (ev.effectiveStatus === "revoked") revoked++;

    if (m.source === "admin_grant") adminGrantCount++;
    else paidCount++;
  }

  const verifiedRevenueByCurrency: Record<string, number> = {};
  const paymentStatusCounts: Record<string, number> = {};
  paymentsSnap.docs.forEach((d) => {
    const p = d.data();
    const st = String(p.status || "created");
    paymentStatusCounts[st] = (paymentStatusCounts[st] || 0) + 1;
    if (st === "verified") {
      const cur = String(p.currency || "INR").toUpperCase();
      verifiedRevenueByCurrency[cur] = (verifiedRevenueByCurrency[cur] || 0) + (Number(p.amount) || 0);
    }
  });

  const recentAudit = auditSnap.docs.map((d) => {
    const a = d.data();
    return {
      id: d.id,
      action: String(a.action || ""),
      actorUid: String(a.actorUid || ""),
      actorEmail: String(a.actorEmail || ""),
      targetUid: String(a.targetUid || ""),
      entity: String(a.entity || ""),
      before: a.before ?? null,
      after: a.after ?? null,
      createdAt: toIsoStringSafe(a.createdAt)
    };
  });

  return NextResponse.json({
    counts: {
      total: memberships.length,
      active,
      expired,
      suspended,
      revoked,
      paidCount,
      adminGrantCount,
      expiringSoonCount,
      totalUsersCount: usersSnap.size,
      conversionPct: usersSnap.size > 0 ? Math.round((active / usersSnap.size) * 100) : 0,
      plansCount: plansSnap.size
    },
    planBreakdown: Object.entries(planCounts)
      .map(([planName, count]) => ({ planName, count }))
      .sort((a, b) => b.count - a.count),
    verifiedRevenueByCurrency,
    paymentStatusCounts,
    recentAudit,
    providers,
    serverTime: new Date(nowMs).toISOString()
  });
}
