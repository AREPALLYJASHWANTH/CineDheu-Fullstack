import { NextResponse, type NextRequest } from "next/server";
import { FieldValue, type Firestore } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestDeleteDoc, fsRestListCollection, fsRestPatchDoc } from "@/lib/firebase/firestore-rest";
import { writeAdminAudit, writeAdminAuditViaRest } from "@/services/audit";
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
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    const docs = await fsRestListCollection("reviews", authRes.actor.bearerToken, 300).catch(() => []);
    const reviews = docs.map((d) => ({
      id: d.id,
      mediaId: String(d.data.mediaId || ""),
      contentUrl: String(d.data.contentUrl || ""),
      title: String(d.data.title || ""),
      uid: String(d.data.uid || ""),
      authorName: String(d.data.authorName || ""),
      authorIsVip: Boolean(d.data.authorIsVip),
      rating: Number(d.data.rating || 0),
      comment: String(d.data.comment || ""),
      status: String(d.data.status || "pending"),
      moderatedBy: d.data.moderatedBy || null,
      createdAt: toIsoStringSafe(d.data.createdAt),
      updatedAt: toIsoStringSafe(d.data.updatedAt)
    }));
    return NextResponse.json({ reviews });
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
    if (!authRes.actor.bearerToken) {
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
    const nowIso = new Date().toISOString();
    await fsRestPatchDoc(
      `reviews/${parsed.data.id}`,
      { status: parsed.data.status, moderatedBy: authRes.actor.uid, moderatedAt: nowIso, updatedAt: nowIso },
      authRes.actor.bearerToken
    );
    await writeAdminAuditViaRest(authRes.actor.bearerToken, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "review.moderate",
      entity: parsed.data.id,
      after: { status: parsed.data.status }
    });
    return NextResponse.json({ ok: true, id: parsed.data.id, status: parsed.data.status });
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
  const { searchParams } = new URL(request.url);
  const id = (searchParams.get("id") || "").trim();
  if (!id) return jsonError("VALIDATION_ERROR", "Review id is required.", 422);

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    await fsRestDeleteDoc(`reviews/${id}`, authRes.actor.bearerToken);
    await writeAdminAuditViaRest(authRes.actor.bearerToken, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "review.delete",
      entity: id
    });
    return NextResponse.json({ ok: true });
  }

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
