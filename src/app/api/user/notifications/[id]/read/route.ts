import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireUser, jsonError } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { id } = await context.params;
  const db = getAdminDb();
  const ref = db.collection("users").doc(authRes.actor.uid).collection("notifications").doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    return jsonError("NOT_FOUND", "Notification not found.", 404);
  }

  await ref.set(
    {
      read: true,
      readAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  return NextResponse.json({ ok: true, id, read: true });
}
