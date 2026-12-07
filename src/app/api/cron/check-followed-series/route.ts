import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/auth/server";
import { getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { scanFollowedSeriesForNewEpisodes } from "@/services/notifications/followed-series";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) return jsonError("CRON_NOT_CONFIGURED", "CRON_SECRET is required.", 503);

  const authorization = request.headers.get("authorization") || "";
  if (authorization !== `Bearer ${cronSecret}`) return jsonError("UNAUTHENTICATED", "Invalid cron authorization.", 401);
  if (!isFirebaseAdminConfigured()) return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin is required.", 503);

  try {
    const result = await scanFollowedSeriesForNewEpisodes(getAdminDb(), getAdminMessaging());
    return NextResponse.json({ ok: true, result });
  } catch {
    return jsonError("FOLLOWED_SERIES_SCAN_FAILED", "Followed-series scan failed; baselines were not reset.", 500);
  }
}
