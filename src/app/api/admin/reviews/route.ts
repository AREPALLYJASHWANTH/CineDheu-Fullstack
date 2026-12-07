import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { writeAdminAudit } from "@/services/audit";
import { toIsoStringSafe } from "@/lib/utils";

const ModerateReviewSchema = z.object({
  id: z.string().min(1).max(128),
  status: z.enum(["pending", "approved", "rejected", "hidden"])
});

async function recalculateReviewSummary(db: Firestore, mediaId: string) {
  if (!mediaId) return;
  const snap = await db
    .collection("reviews")
    .where("mediaId", "==", mediaId)
    .where("status", "==", "approved")
    .limit(500)
    .get();

  const ratings = snap.docs.map((d) => Number(d.data().rating) || 0).filter((n) => n >= 1 && n <= 10);
  const approvedCount = ratings.length;
  const averageRating = approvedCount
    ? Number((ratings.reduce((sum, n) => sum + n, 0) / approvedCount).toFixed(2))
    : 0;
  const mustWatchCount = ratings.filter((r) => r >= 8).length;
  const goodCount = ratings.filter((r) => r >= 5 && r < 8).length;
  const averageBucketCount = ratings.filter((r) => r < 5).length;

  await db.collection("reviewSummaries").doc(mediaId).set(
    {
      mediaId,
      approvedCount,
      averageRating,
      mustWatchCount,
      goodCount,
      averageBucketCount,
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );
}

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const db = getAdminDb();
  let snap;
  try {
    snap = await db.collection("reviews").orderBy("createdAt", "desc").limit(300).get();
  } catch {
    snap = await db.collection("reviews").limit(300).get();
  }

  const reviews = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      mediaId: String(data.mediaId || ""),
      contentUrl: String(data.contentUrl || ""),
      title: String(data.title || ""),
      uid: String(data.uid || ""),
      authorName: String(data.authorName || ""),
      authorIsVip: Boolean(data.authorIsVip),
      rating: Number(data.rating || 0),
      comment: String(data.comment || ""),
      status: String(data.status || "pending"),
      moderatedBy: data.moderatedBy || null,
      createdAt: toIsoStringSafe(data.createdAt),
      updatedAt: toIsoStringSafe(data.updatedAt)
    };
  });

  return NextResponse.json({ reviews });
}

export async function PATCH(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = ModerateReviewSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Invalid review moderation payload.", 422);
  }

  const db = getAdminDb();
  const ref = db.collection("reviews").doc(parsed.data.id);
  const snap = await ref.get();
  if (!snap.exists) {
    return jsonError("NOT_FOUND", "Review not found.", 404);
  }
  const before = snap.data() || {};

  await ref.set(
    {
      status: parsed.data.status,
      moderatedBy: authRes.actor.uid,
      moderatedAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  if (before.mediaId) {
    await recalculateReviewSummary(db, String(before.mediaId));
  }

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "review.moderate",
    entity: parsed.data.id,
    before: { status: before.status || "pending" },
    after: { status: parsed.data.status }
  });

  return NextResponse.json({ ok: true, id: parsed.data.id, status: parsed.data.status });
}

export async function DELETE(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { searchParams } = new URL(request.url);
  const id = (searchParams.get("id") || "").trim();
  if (!id) return jsonError("VALIDATION_ERROR", "Review id is required.", 422);

  const db = getAdminDb();
  const ref = db.collection("reviews").doc(id);
  const snap = await ref.get();
  if (!snap.exists) return jsonError("NOT_FOUND", "Review not found.", 404);
  const before = snap.data() || {};

  await ref.delete();
  if (before.mediaId) {
    await recalculateReviewSummary(db, String(before.mediaId));
  }
  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "review.delete",
    entity: id,
    before
  });

  return NextResponse.json({ ok: true });
}
