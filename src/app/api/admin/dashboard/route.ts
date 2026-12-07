import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestListCollection } from "@/lib/firebase/firestore-rest";
import { fetchHomeCatalogue } from "@/lib/api/catalogue";
import { getPublicAppConfig } from "@/services/maintenance";
import { evaluateMembershipStatus, normalizeMembershipDoc } from "@/services/vip/entitlements";
import type { HomeResponse } from "@/lib/schemas/catalogue";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;

  const started = Date.now();
  let home: HomeResponse | null = null;
  let apiHealth: { ok: boolean; latencyMs: number; error?: string } = { ok: false, latencyMs: 0 };

  try {
    const res = await fetchHomeCatalogue(null, false);
    home = res.data as HomeResponse;
    apiHealth = { ok: true, latencyMs: Date.now() - started };
  } catch (err) {
    apiHealth = {
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "Catalogue API unreachable"
    };
  }

  const cfg = await getPublicAppConfig();
  const catalogueItems = home ? home.sections.flatMap((s) => s.items) : [];
  const uniqueLinks = new Set(catalogueItems.map((i) => i.link));

  if (!isFirebaseAdminConfigured()) {
    const token = authRes.actor.bearerToken;
    let usersList: Array<Record<string, any>> = [];
    let reviewsList: Array<Record<string, any>> = [];
    let aiList: Array<Record<string, any>> = [];
    let auditList: Array<Record<string, any>> = [];
    if (token) {
      const [uDocs, rDocs, aiDocs, audDocs] = await Promise.all([
        fsRestListCollection("users", token, 200).catch(() => []),
        fsRestListCollection("reviews", token, 200).catch(() => []),
        fsRestListCollection("aiKnowledge", token, 200).catch(() => []),
        fsRestListCollection("adminAudit", token, 50).catch(() => [])
      ]);
      usersList = uDocs.map((d) => d.data);
      reviewsList = rDocs.map((d) => d.data);
      aiList = aiDocs.map((d) => d.data);
      auditList = audDocs
        .map((d) => ({
          id: d.id,
          action: String(d.data.action || ""),
          actorUid: String(d.data.actorUid || ""),
          actorEmail: String(d.data.actorEmail || ""),
          entity: String(d.data.entity || ""),
          createdAt: toIsoStringSafe(d.data.createdAt)
        }))
        .sort((a, b) => (Date.parse(b.createdAt || "0") || 0) - (Date.parse(a.createdAt || "0") || 0))
        .slice(0, 15);
    }

    return NextResponse.json({
      apiHealth,
      catalogue: {
        totalTitles: uniqueLinks.size,
        totalSections: home?.sections.length || 0,
        ottPlatforms: home?.ottPlatforms.length || 0,
        genres: home?.genres.length || 0,
        languages: home?.languages.length || 0,
        topTitles: catalogueItems.slice(0, 6),
        topGenres: home?.genres.slice(0, 8) || [],
        topOtt: home?.ottPlatforms.slice(0, 8) || []
      },
      firebaseAdminConfigured: false,
      maintenance: {
        active: cfg.maintenanceMode,
        headline: cfg.maintenanceHeadline,
        message: cfg.maintenanceMessage,
        expectedReopenAt: cfg.expectedReopenAt,
        updatedAt: cfg.updatedAt
      },
      users: {
        total: usersList.length,
        active: usersList.filter((u) => (u.accountStatus || "active") === "active").length,
        admins: usersList.filter((u) => u.role === "admin").length
      },
      vip: { totalMembers: 0, active: 0, expired: 0, suspended: 0, revoked: 0, revenueByCurrency: {} },
      reviews: {
        pending: reviewsList.filter((r) => r.status === "pending").length,
        approved: reviewsList.filter((r) => r.status === "approved").length,
        total: reviewsList.length
      },
      broadcasts: { total: 0, recent: [] },
      ai: { knowledgeEntries: aiList.length, totalChats: 0 },
      recentAudit: auditList
    });
  }

  const db = getAdminDb();
  const nowMs = Date.now();
  const [usersSnap, reviewsSnap, broadcastsSnap, auditSnap, aiSnap, vipMembersSnap, vipPaymentsSnap, aiStatsSnap] =
    await Promise.all([
      db.collection("users").limit(500).get(),
      db.collection("reviews").limit(300).get(),
      db.collection("broadcasts").orderBy("createdAt", "desc").limit(200).get().catch(() => db.collection("broadcasts").limit(200).get()),
      db.collection("adminAudit").orderBy("createdAt", "desc").limit(20).get().catch(() => db.collection("adminAudit").limit(20).get()),
      db.collection("aiKnowledge").limit(300).get(),
      db.collection("vipMemberships").limit(500).get(),
      db.collection("vipPayments").where("status", "==", "verified").limit(500).get(),
      db.collection("aiStats").doc("daily").get().catch(() => null)
    ]);

  const users = usersSnap.docs.map((d) => d.data());
  const reviews = reviewsSnap.docs.map((d) => d.data());
  const memberships = vipMembersSnap.docs.map((d) => normalizeMembershipDoc(d.id, d.data()));

  // Count distinct membership statuses using server time
  let vipActive = 0;
  let vipExpired = 0;
  let vipSuspended = 0;
  let vipRevoked = 0;
  for (const m of memberships) {
    const ev = evaluateMembershipStatus([m], nowMs);
    if (ev.effectiveStatus === "active") vipActive++;
    else if (ev.effectiveStatus === "expired") vipExpired++;
    else if (ev.effectiveStatus === "suspended") vipSuspended++;
    else if (ev.effectiveStatus === "revoked") vipRevoked++;
  }

  const revenueByCurrency: Record<string, number> = {};
  vipPaymentsSnap.docs.forEach((d) => {
    const p = d.data();
    const cur = String(p.currency || "INR").toUpperCase();
    revenueByCurrency[cur] = (revenueByCurrency[cur] || 0) + (Number(p.amount) || 0);
  });

  const recentAudit = auditSnap.docs.map((d) => {
    const a = d.data();
    return {
      id: d.id,
      action: String(a.action || ""),
      actorUid: String(a.actorUid || ""),
      actorEmail: String(a.actorEmail || ""),
      entity: String(a.entity || ""),
      createdAt: toIsoStringSafe(a.createdAt)
    };
  });

  return NextResponse.json({
    apiHealth,
    firebaseAdminConfigured: true,
    catalogue: {
      totalTitles: uniqueLinks.size,
      totalSections: home?.sections.length || 0,
      ottPlatforms: home?.ottPlatforms.length || 0,
      genres: home?.genres.length || 0,
      languages: home?.languages.length || 0,
      topTitles: catalogueItems.slice(0, 6),
      topGenres: home?.genres.slice(0, 8) || [],
      topOtt: home?.ottPlatforms.slice(0, 8) || []
    },
    maintenance: {
      active: cfg.maintenanceMode,
      headline: cfg.maintenanceHeadline,
      message: cfg.maintenanceMessage,
      expectedReopenAt: cfg.expectedReopenAt,
      updatedAt: cfg.updatedAt,
      updatedBy: cfg.updatedBy || null
    },
    users: {
      total: users.length,
      active: users.filter((u) => (u.accountStatus || "active") === "active").length,
      admins: users.filter((u) => u.role === "admin").length
    },
    vip: {
      totalMembers: memberships.length,
      active: vipActive,
      expired: vipExpired,
      suspended: vipSuspended,
      revoked: vipRevoked,
      revenueByCurrency
    },
    reviews: {
      pending: reviews.filter((r) => r.status === "pending").length,
      approved: reviews.filter((r) => r.status === "approved").length,
      total: reviews.length
    },
    broadcasts: {
      total: broadcastsSnap.size,
      recent: broadcastsSnap.docs.slice(0, 5).map((d) => ({
        id: d.id,
        title: d.data().title,
        status: d.data().status,
        type: d.data().type,
        createdAt: toIsoStringSafe(d.data().createdAt)
      }))
    },
    ai: {
      knowledgeEntries: aiSnap.size,
      totalChats: Number(aiStatsSnap?.data()?.totalChats || 0)
    },
    recentAudit
  });
}
