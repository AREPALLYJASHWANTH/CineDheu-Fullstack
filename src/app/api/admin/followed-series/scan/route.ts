import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { scanFollowedSeriesForNewEpisodes } from "@/services/notifications/followed-series";
import { writeAdminAudit } from "@/services/audit";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin is required.", 503);

  const db = getAdminDb();
  const result = await scanFollowedSeriesForNewEpisodes(db, getAdminMessaging());
  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email || "",
    action: "followed_series.scan",
    entity: "followedSeries",
    after: result
  }).catch(() => {});

  return NextResponse.json({ ok: true, result });
}
