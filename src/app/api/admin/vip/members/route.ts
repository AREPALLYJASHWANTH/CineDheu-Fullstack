import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { evaluateMembershipStatus, normalizeMembershipDoc } from "@/services/vip/entitlements";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim().toLowerCase();
  const statusFilter = (searchParams.get("status") || "all").toLowerCase();
  const format = (searchParams.get("format") || "json").toLowerCase();

  const db = getAdminDb();
  const nowMs = Date.now();
  const [usersSnap, membershipsSnap, paymentsSnap] = await Promise.all([
    db.collection("users").limit(500).get(),
    db.collection("vipMemberships").limit(500).get(),
    db.collection("vipPayments").limit(500).get()
  ]);

  const membershipsByUid = new Map<string, ReturnType<typeof normalizeMembershipDoc>[]>();
  membershipsSnap.docs.forEach((d) => {
    const m = normalizeMembershipDoc(d.id, d.data());
    const list = membershipsByUid.get(m.uid) || [];
    list.push(m);
    membershipsByUid.set(m.uid, list);
  });

  const paymentsByUid = new Map<string, Array<Record<string, unknown>>>();
  paymentsSnap.docs.forEach((d) => {
    const p = d.data();
    const uid = String(p.uid || "");
    const list = paymentsByUid.get(uid) || [];
    list.push({
      orderId: String(p.orderId || d.id),
      planId: String(p.planId || ""),
      amount: Number(p.amount || 0),
      currency: String(p.currency || "INR"),
      provider: String(p.provider || ""),
      status: String(p.status || "created"),
      createdAt: toIsoStringSafe(p.createdAt)
    });
    paymentsByUid.set(uid, list);
  });

  let rows = usersSnap.docs.map((d) => {
    const u = d.data();
    const uid = String(u.uid || d.id);
    const history = membershipsByUid.get(uid) || [];
    const evalRes = evaluateMembershipStatus(history, nowMs);
    return {
      uid,
      email: String(u.email || ""),
      displayName: String(u.displayName || ""),
      accountStatus: String(u.accountStatus || "active"),
      membershipType: evalRes.membershipType,
      effectiveStatus: evalRes.effectiveStatus,
      remainingDays: evalRes.remainingDays,
      activeMembership: evalRes.activeMembership,
      membershipHistory: history,
      paymentHistory: paymentsByUid.get(uid) || []
    };
  });

  if (q) {
    rows = rows.filter((r) =>
      `${r.uid} ${r.email} ${r.displayName} ${r.activeMembership?.planName || ""}`.toLowerCase().includes(q)
    );
  }
  if (statusFilter !== "all") {
    rows = rows.filter((r) => r.effectiveStatus === statusFilter);
  }

  if (format === "csv") {
    const header = [
      "uid",
      "email",
      "displayName",
      "membershipType",
      "effectiveStatus",
      "planId",
      "source",
      "startsAt",
      "expiresAt",
      "remainingDays"
    ].join(",");
    const csvRows = rows.map((r) =>
      [
        r.uid,
        r.email,
        r.displayName,
        r.membershipType,
        r.effectiveStatus,
        r.activeMembership?.planId || "",
        r.activeMembership?.source || "",
        r.activeMembership?.startsAt || "",
        r.activeMembership?.expiresAt || "",
        r.remainingDays
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(",")
    );
    return new NextResponse([header, ...csvRows].join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="cinedheu-vip-members-${new Date().toISOString().slice(0, 10)}.csv"`
      }
    });
  }

  return NextResponse.json({
    members: rows,
    serverTime: new Date(nowMs).toISOString()
  });
}
