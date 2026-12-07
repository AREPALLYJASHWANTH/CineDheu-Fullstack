import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireUser } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";

const SyncPayloadSchema = z.object({
  watchlist: z
    .array(
      z.object({
        stableId: z.string().min(1).max(128),
        title: z.string().min(1).max(240),
        contentUrl: z.string().url().max(1000),
        posterUrl: z.string().max(1000).optional().default(""),
        backdropUrl: z.string().max(1000).optional().default(""),
        mediaType: z.string().max(40).optional().default(""),
        overview: z.string().max(2000).optional().default(""),
        rating: z.string().max(20).optional().default(""),
        quality: z.string().max(60).optional().default(""),
        language: z.string().max(80).optional().default(""),
        addedAt: z.string().max(64),
        folderIds: z.array(z.string().min(1).max(128)).max(50).optional()
      })
    )
    .max(200)
    .optional(),
  progress: z
    .array(
      z.object({
        progressKey: z.string().min(1).max(128),
        mediaId: z.string().max(1000),
        episodeId: z.string().max(128).optional().default(""),
        title: z.string().min(1).max(240),
        subtitle: z.string().max(240).optional().default(""),
        contentUrl: z.string().url().max(1000),
        seriesUrl: z.string().max(1000).optional().default(""),
        posterUrl: z.string().max(1000).optional().default(""),
        backdropUrl: z.string().max(1000).optional().default(""),
        mediaType: z.string().max(40).optional().default(""),
        positionMs: z.number().nonnegative(),
        durationMs: z.number().nonnegative(),
        watched: z.boolean().optional(),
        updatedAt: z.string().max(64)
      })
    )
    .max(100)
    .optional(),
  preferences: z.record(z.any()).optional()
});

export async function GET(request: NextRequest) {
  const authRes = await requireUser(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Cloud sync API requires Firebase Admin SDK.", 503);
  }
  const db = getAdminDb();
  const userRef = db.collection("users").doc(authRes.actor.uid);
  const [wlSnap, progSnap, prefSnap] = await Promise.all([
    userRef.collection("watchlist").limit(200).get(),
    userRef.collection("progress").limit(100).get(),
    userRef.collection("preferences").doc("main").get()
  ]);

  return NextResponse.json({
    watchlist: wlSnap.docs.map((d) => ({ stableId: d.id, ...d.data() })),
    progress: progSnap.docs.map((d) => ({ progressKey: d.id, ...d.data() })),
    preferences: prefSnap.exists ? prefSnap.data() : null
  });
}

export async function POST(request: NextRequest) {
  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Cloud sync API requires Firebase Admin SDK.", 503);
  }

  let rawBody: unknown;
  try {
    rawBody = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = SyncPayloadSchema.safeParse(rawBody);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid sync payload.", 422);
  }

  const db = getAdminDb();
  const userRef = db.collection("users").doc(authRes.actor.uid);
  const batch = db.batch();

  if (parsed.data.watchlist) {
    for (const item of parsed.data.watchlist) {
      batch.set(
        userRef.collection("watchlist").doc(item.stableId),
        { ...item, updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );
    }
  }
  if (parsed.data.progress) {
    for (const prog of parsed.data.progress) {
      batch.set(
        userRef.collection("progress").doc(prog.progressKey),
        { ...prog, updatedAt: FieldValue.serverTimestamp() },
        { merge: true }
      );
    }
  }
  if (parsed.data.preferences) {
    batch.set(
      userRef.collection("preferences").doc("main"),
      { ...parsed.data.preferences, updatedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  }

  await batch.commit();
  return NextResponse.json({ ok: true });
}
