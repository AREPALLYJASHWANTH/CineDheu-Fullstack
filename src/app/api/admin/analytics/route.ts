import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { toIsoStringSafe } from "@/lib/utils";
import { aggregatePlaybackEvents, type PlaybackAnalyticsInput } from "@/services/analytics/playback-analytics";

export const dynamic = "force-dynamic";

const EXPORT_AND_SCAN_LIMIT = 5000;

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin is required.", 503);

  const { searchParams } = new URL(request.url);
  const query = (searchParams.get("q") || "").trim().toLowerCase();
  const episodeBreakdown = searchParams.get("episodes") !== "false";
  const db = getAdminDb();
  let snap;
  try {
    snap = await db.collection("playbackEvents").orderBy("createdAt", "desc").limit(EXPORT_AND_SCAN_LIMIT).get();
  } catch {
    snap = await db.collection("playbackEvents").limit(EXPORT_AND_SCAN_LIMIT).get();
  }

  const events: PlaybackAnalyticsInput[] = snap.docs.map((doc) => {
    const data = doc.data();
    return {
      event: String(data.event || ""),
      contentUrl: String(data.contentUrl || ""),
      title: String(data.title || ""),
      episodeId: String(data.episodeId || "0"),
      episodeTitle: String(data.episodeTitle || ""),
      sessionId: String(data.sessionId || doc.id),
      uid: String(data.uid || ""),
      createdAt: toIsoStringSafe(data.createdAt)
    };
  });

  let report = aggregatePlaybackEvents(events);
  if (query) {
    report = {
      ...report,
      titles: report.titles.filter(
        (title) => title.title.toLowerCase().includes(query) || title.contentUrl.toLowerCase().includes(query)
      )
    };
  }
  if (!episodeBreakdown) report = { ...report, titles: report.titles.map((title) => ({ ...title, episodes: [] })) };

  return NextResponse.json(report);
}
