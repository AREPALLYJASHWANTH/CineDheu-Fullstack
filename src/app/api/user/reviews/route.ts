import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { checkRateLimit, getClientIp, jsonError, requireUser, resolveActorFromRequest } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { ReviewSubmissionSchema } from "@/lib/schemas/admin";
import { getPublicAppConfig } from "@/services/maintenance";
import { getUserVipEvaluation } from "@/services/vip/entitlements";
import { hashString, sanitizePlainText, toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const mediaId = sanitizePlainText(searchParams.get("mediaId") || "", 128);
  if (!mediaId) {
    return jsonError("VALIDATION_ERROR", "mediaId is required.", 422);
  }
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json({ reviews: [], myReview: null, summary: null });
  }

  const db = getAdminDb();
  const { actor } = await resolveActorFromRequest(request);
  let snap;
  try {
    snap = await db
      .collection("reviews")
      .where("mediaId", "==", mediaId)
      .where("status", "==", "approved")
      .orderBy("createdAt", "desc")
      .limit(50)
      .get();
  } catch {
    snap = await db.collection("reviews").where("mediaId", "==", mediaId).limit(50).get();
  }

  const reviews = snap.docs
    .map((d) => ({ id: d.id, ...d.data() }))
    .filter((r: any) => r.status === "approved")
    .map((r: any) => ({
      id: r.id,
      mediaId: r.mediaId,
      authorName: String(r.authorName || "NovaFilm member"),
      authorPhoto: String(r.authorPhoto || ""),
      authorIsVip: Boolean(r.authorIsVip),
      rating: Number(r.rating) || 0,
      comment: String(r.comment || ""),
      status: r.status,
      createdAt: toIsoStringSafe(r.createdAt),
      updatedAt: toIsoStringSafe(r.updatedAt)
    }));

  let myReview = null;
  if (actor) {
    const myId = hashString(`${mediaId}_${actor.uid}`);
    const mySnap = await db.collection("reviews").doc(myId).get();
    if (mySnap.exists) {
      const d = mySnap.data() || {};
      myReview = {
        id: mySnap.id,
        ...d,
        createdAt: toIsoStringSafe(d.createdAt),
        updatedAt: toIsoStringSafe(d.updatedAt)
      };
    }
  }

  const summarySnap = await db.collection("reviewSummaries").doc(mediaId).get().catch(() => null);
  return NextResponse.json({
    reviews,
    myReview,
    summary: summarySnap?.exists ? summarySnap.data() : null
  });
}

export async function POST(request: NextRequest) {
  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;

  const cfg = await getPublicAppConfig();
  if (!cfg.featureFlags.reviewsEnabled) {
    return jsonError("REVIEWS_DISABLED", "Member reviews are currently disabled.", 403);
  }
  if (cfg.featureFlags.requireEmailVerification && !authRes.actor.emailVerified) {
    return jsonError("EMAIL_VERIFICATION_REQUIRED", "Verify your email address before submitting a review.", 403);
  }

  const ip = getClientIp(request);
  const rl = checkRateLimit(`review:${authRes.actor.uid}:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return jsonError("RATE_LIMITED", "Too many review submissions. Please wait.", 429);
  }

  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Review submission API requires Firebase Admin SDK.", 503);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = ReviewSubmissionSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid review payload.", 422);
  }

  const db = getAdminDb();
  const { uid } = authRes.actor;
  const userSnap = await db.collection("users").doc(uid).get();
  const userData = userSnap.data() || {};
  if (userData.accountStatus === "suspended" || userData.accountStatus === "disabled") {
    return jsonError("ACCOUNT_SUSPENDED", "Your account is suspended and cannot submit reviews.", 403);
  }

  const vipEval = await getUserVipEvaluation(db, uid).catch(() => null);
  const reviewId = hashString(`${parsed.data.mediaId}_${uid}`);
  const ref = db.collection("reviews").doc(reviewId);
  const existing = await ref.get();

  const payload = {
    mediaId: parsed.data.mediaId,
    contentUrl: parsed.data.contentUrl,
    title: sanitizePlainText(parsed.data.title, 200),
    uid,
    authorName: sanitizePlainText(userData.displayName || authRes.actor.email.split("@")[0] || "NovaFilm member", 60),
    authorPhoto: String(userData.photoURL || ""),
    authorIsVip: Boolean(vipEval?.evaluation.isVip),
    rating: parsed.data.rating,
    comment: sanitizePlainText(parsed.data.comment, 1200),
    status: "pending",
    updatedAt: FieldValue.serverTimestamp(),
    ...(existing.exists ? {} : { createdAt: FieldValue.serverTimestamp() })
  };

  await ref.set(payload, { merge: true });
  return NextResponse.json({
    ok: true,
    reviewId,
    status: "pending",
    updated: existing.exists
  });
}
