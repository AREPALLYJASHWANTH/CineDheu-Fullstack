import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { requireUser, jsonError } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { sanitizePlainText, toIsoStringSafe } from "@/lib/utils";

const DeviceRegisterSchema = z.object({
  installationId: z.string().trim().min(4).max(128).regex(/^[a-zA-Z0-9_-]+$/),
  token: z.string().trim().min(10).max(4096),
  platform: z.enum(["web", "android", "ios"]).default("web"),
  pushEnabled: z.boolean().default(true)
});

export async function GET(request: NextRequest) {
  const authRes = await requireUser(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const db = getAdminDb();
  const snap = await db.collection("users").doc(authRes.actor.uid).collection("devices").limit(20).get();
  const devices = snap.docs.map((d) => {
    const data = d.data();
    return {
      installationId: d.id,
      platform: String(data.platform || "web"),
      pushEnabled: data.pushEnabled !== false,
      tokenSuffix: typeof data.token === "string" ? data.token.slice(-6) : "",
      updatedAt: toIsoStringSafe(data.updatedAt)
    };
  });
  return NextResponse.json({ devices });
}

export async function POST(request: NextRequest) {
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

  const parsed = DeviceRegisterSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Valid installationId and FCM token are required.", 422);
  }

  const db = getAdminDb();
  const ref = db
    .collection("users")
    .doc(authRes.actor.uid)
    .collection("devices")
    .doc(parsed.data.installationId);
  const existing = await ref.get();

  await ref.set(
    {
      token: parsed.data.token,
      platform: parsed.data.platform,
      pushEnabled: parsed.data.pushEnabled,
      userAgent: sanitizePlainText(request.headers.get("user-agent") || "", 240),
      updatedAt: FieldValue.serverTimestamp(),
      ...(existing.exists ? {} : { createdAt: FieldValue.serverTimestamp() })
    },
    { merge: true }
  );

  return NextResponse.json({
    ok: true,
    installationId: parsed.data.installationId,
    pushEnabled: parsed.data.pushEnabled
  });
}
