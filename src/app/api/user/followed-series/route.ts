import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { fetchEpisodesCatalogue } from "@/lib/api/catalogue";
import { jsonError, requireUser } from "@/lib/auth/server";
import { extractEpisodes, followedSeriesId, serializeFollowedSeries, sortFollowedSeriesSummaries } from "@/lib/followed-series";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";

export const dynamic = "force-dynamic";

const ContentUrlSchema = z.string().trim().url().max(1000);
const FollowSchema = z.object({
  contentUrl: ContentUrlSchema,
  title: z.string().trim().min(1).max(240),
  posterUrl: z.string().trim().max(1000).optional().default(""),
  backdropUrl: z.string().trim().max(1000).optional().default("")
});
const UnfollowSchema = z.object({ contentUrl: ContentUrlSchema });

function followedRef(uid: string, contentUrl: string) {
  return getAdminDb().collection("users").doc(uid).collection("followedSeries").doc(followedSeriesId(contentUrl));
}

export async function GET(request: NextRequest) {
  const authRes = await requireUser(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin is required.", 503);

  const { searchParams } = new URL(request.url);
  const contentUrl = searchParams.get("url");

  // No URL means the user's followed-series list (used by /following).
  if (!contentUrl) {
    const snap = await getAdminDb()
      .collection("users")
      .doc(authRes.actor.uid)
      .collection("followedSeries")
      .limit(100)
      .get();

    const series = sortFollowedSeriesSummaries(
      snap.docs.map((doc) => serializeFollowedSeries(doc.id, doc.data() || {}))
    );

    return NextResponse.json({ series });
  }

  const parsed = ContentUrlSchema.safeParse(contentUrl);
  if (!parsed.success) return jsonError("VALIDATION_ERROR", "A valid series URL is required.", 422);

  const snap = await followedRef(authRes.actor.uid, parsed.data).get();
  return NextResponse.json({ following: snap.exists, series: snap.exists ? snap.data() : null });
}

export async function POST(request: NextRequest) {
  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin is required.", 503);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }
  const parsed = FollowSchema.safeParse(rawBody);
  if (!parsed.success) return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid series.", 422);

  const ref = followedRef(authRes.actor.uid, parsed.data.contentUrl);
  const existing = await ref.get();
  if (existing.exists) return NextResponse.json({ following: true, created: false });

  let knownEpisodeIds: string[] = [];
  let baselineReady = false;
  let lastScanError = "";
  try {
    const episodes = await fetchEpisodesCatalogue(parsed.data.contentUrl, null, false);
    knownEpisodeIds = extractEpisodes(episodes.data).map((episode) => episode.id);
    baselineReady = true;
  } catch {
    // The first successful scheduled scan will establish a baseline without replaying existing episodes.
    lastScanError = "BASELINE_SCAN_DEFERRED";
  }

  const now = FieldValue.serverTimestamp();
  await ref.set({
    contentUrl: parsed.data.contentUrl,
    title: parsed.data.title,
    posterUrl: parsed.data.posterUrl,
    backdropUrl: parsed.data.backdropUrl,
    knownEpisodeIds,
    baselineReady,
    lastCheckedAt: baselineReady ? now : null,
    lastScanAttemptAt: now,
    lastScanError,
    createdAt: now,
    updatedAt: now
  });

  return NextResponse.json({ following: true, created: true, baselineReady });
}

export async function DELETE(request: NextRequest) {
  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin is required.", 503);

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }
  const parsed = UnfollowSchema.safeParse(rawBody);
  if (!parsed.success) return jsonError("VALIDATION_ERROR", "A valid series URL is required.", 422);

  await followedRef(authRes.actor.uid, parsed.data.contentUrl).delete();
  return NextResponse.json({ following: false });
}
