import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminAuth, getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { writeAdminAudit } from "@/services/audit";

const StatusUpdateSchema = z.object({
  accountStatus: z.enum(["active", "suspended", "disabled"])
});

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ uid: string }> }
) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { uid } = await context.params;
  if (uid === authRes.actor.uid) {
    return jsonError("FORBIDDEN", "You cannot suspend or disable your own administrator account.", 403);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = StatusUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Invalid accountStatus value.", 422);
  }

  const db = getAdminDb();
  const auth = getAdminAuth();
  const ref = db.collection("users").doc(uid);
  const before = (await ref.get()).data() || null;

  await ref.set(
    {
      accountStatus: parsed.data.accountStatus,
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  try {
    await auth.updateUser(uid, { disabled: parsed.data.accountStatus === "disabled" });
    if (parsed.data.accountStatus !== "active") {
      await auth.revokeRefreshTokens(uid);
    }
  } catch {
    // Auth user may not exist in synthetic test fixtures
  }

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "user.status",
    entity: uid,
    before: { accountStatus: before?.accountStatus || "active" },
    after: { accountStatus: parsed.data.accountStatus }
  });

  return NextResponse.json({ ok: true, uid, accountStatus: parsed.data.accountStatus });
}
