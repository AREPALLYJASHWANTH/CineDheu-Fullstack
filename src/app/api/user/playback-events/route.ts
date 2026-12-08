import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireUser } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { PlaybackEventSchema } from "@/lib/playback-event-schema";

export const dynamic = "force-dynamic";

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
  const parsed = PlaybackEventSchema.safeParse(rawBody);
  if (!parsed.success) return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid playback event.", 422);

  await getAdminDb().collection("playbackEvents").add({
    ...parsed.data,
    uid: authRes.actor.uid,
    createdAt: FieldValue.serverTimestamp()
  });

  return NextResponse.json({ ok: true }, { status: 202 });
}
