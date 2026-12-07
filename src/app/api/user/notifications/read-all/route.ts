import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { requireUser, jsonError } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";

export async function POST(request: NextRequest) {
  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const db = getAdminDb();
  const col = db.collection("users").doc(authRes.actor.uid).collection("notifications");
  const snap = await col.where("read", "==", false).limit(300).get();
  if (snap.empty) {
    return NextResponse.json({ ok: true, updated: 0 });
  }

  const batch = db.batch();
  snap.docs.forEach((d) => {
    batch.set(d.ref, { read: true, readAt: FieldValue.serverTimestamp() }, { merge: true });
  });
  await batch.commit();

  return NextResponse.json({ ok: true, updated: snap.size });
}
