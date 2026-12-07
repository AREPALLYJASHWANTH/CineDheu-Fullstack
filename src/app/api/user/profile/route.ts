import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireUser } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { sanitizePlainText, toIsoStringSafe } from "@/lib/utils";

const UpdateProfileSchema = z.object({
  displayName: z.string().trim().min(1).max(60).optional(),
  photoURL: z.string().trim().max(1000).optional()
});

export async function GET(request: NextRequest) {
  const authRes = await requireUser(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json({
      uid: authRes.actor.uid,
      email: authRes.actor.email,
      role: authRes.actor.role,
      emailVerified: authRes.actor.emailVerified,
      profile: null,
      firebaseAdminConfigured: false
    });
  }

  const db = getAdminDb();
  const ref = db.collection("users").doc(authRes.actor.uid);
  const snap = await ref.get();
  if (!snap.exists) {
    const initial = {
      uid: authRes.actor.uid,
      email: authRes.actor.email,
      displayName: authRes.actor.email.split("@")[0] || "CineDheu member",
      photoURL: "",
      role: authRes.actor.role,
      accountStatus: "active",
      membershipType: "FREE",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      lastSeenAt: FieldValue.serverTimestamp()
    };
    await ref.set(initial, { merge: true });
    return NextResponse.json({
      uid: authRes.actor.uid,
      email: authRes.actor.email,
      role: authRes.actor.role,
      emailVerified: authRes.actor.emailVerified,
      profile: {
        ...initial,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      }
    });
  }

  const d = snap.data() || {};
  return NextResponse.json({
    uid: authRes.actor.uid,
    email: authRes.actor.email,
    role: authRes.actor.role,
    emailVerified: authRes.actor.emailVerified,
    profile: {
      ...d,
      createdAt: toIsoStringSafe(d.createdAt),
      updatedAt: toIsoStringSafe(d.updatedAt),
      lastSeenAt: toIsoStringSafe(d.lastSeenAt)
    }
  });
}

export async function PATCH(request: NextRequest) {
  const authRes = await requireUser(request, { requireCsrfForCookie: true });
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

  const parsed = UpdateProfileSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Invalid profile fields.", 422);
  }

  const db = getAdminDb();
  const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (parsed.data.displayName !== undefined) {
    patch.displayName = sanitizePlainText(parsed.data.displayName, 60);
  }
  if (parsed.data.photoURL !== undefined) {
    patch.photoURL = parsed.data.photoURL;
  }

  await db.collection("users").doc(authRes.actor.uid).set(patch, { merge: true });
  return NextResponse.json({ ok: true });
}
