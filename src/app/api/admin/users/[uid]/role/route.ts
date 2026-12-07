import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminAuth, getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { writeAdminAudit } from "@/services/audit";

const RoleChangeSchema = z.object({
  role: z.enum(["user", "admin"])
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { uid } = await context.params;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = RoleChangeSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Role must be 'user' or 'admin'.", 422);
  }

  const nextRole = parsed.data.role;
  if (uid === authRes.actor.uid && nextRole !== "admin") {
    return jsonError("FORBIDDEN", "You cannot remove your own admin role.", 403);
  }

  const auth = getAdminAuth();
  const db = getAdminDb();

  let beforeClaims: Record<string, unknown> = {};
  try {
    const userRecord = await auth.getUser(uid);
    beforeClaims = (userRecord.customClaims || {}) as Record<string, unknown>;
    const updatedClaims = {
      ...beforeClaims,
      admin: nextRole === "admin",
      role: nextRole
    };
    await auth.setCustomUserClaims(uid, updatedClaims);
    await auth.revokeRefreshTokens(uid);
  } catch (err) {
    return jsonError(
      "ROLE_UPDATE_FAILED",
      err instanceof Error ? err.message : "Could not update Firebase Auth custom claims.",
      404
    );
  }

  await db.collection("users").doc(uid).set(
    {
      role: nextRole,
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "user.roleClaim",
    entity: uid,
    before: { role: beforeClaims.role || "user", admin: Boolean(beforeClaims.admin) },
    after: { role: nextRole, admin: nextRole === "admin" }
  });

  return NextResponse.json({
    ok: true,
    uid,
    role: nextRole,
    tokensRevoked: true
  });
}
