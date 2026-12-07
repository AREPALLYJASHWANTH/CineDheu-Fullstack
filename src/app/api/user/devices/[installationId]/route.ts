import { NextResponse, type NextRequest } from "next/server";
import { requireUser, jsonError } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ installationId: string }> }
) {
  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { installationId } = await context.params;
  const ref = dbRef(authRes.actor.uid, installationId);
  await ref.delete();
  return NextResponse.json({ ok: true, installationId });
}

function dbRef(uid: string, installationId: string) {
  return getAdminDb().collection("users").doc(uid).collection("devices").doc(installationId);
}
