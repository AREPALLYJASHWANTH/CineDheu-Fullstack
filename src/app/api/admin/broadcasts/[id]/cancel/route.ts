import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { writeAdminAudit } from "@/services/audit";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { id } = await context.params;
  const db = getAdminDb();
  const ref = db.collection("broadcasts").doc(id);
  const snap = await ref.get();
  if (!snap.exists) {
    return jsonError("NOT_FOUND", "Broadcast not found.", 404);
  }

  const data = snap.data() || {};
  if (data.status === "sent" || data.status === "partial" || data.status === "publishing") {
    return jsonError(
      "CANNOT_CANCEL_SENT",
      "A broadcast that has already been sent or is publishing cannot be silently recalled.",
      409
    );
  }

  await ref.set(
    {
      status: "cancelled",
      cancelledAt: FieldValue.serverTimestamp(),
      cancelledBy: authRes.actor.uid,
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "broadcast.cancel",
    entity: id,
    before: { status: data.status },
    after: { status: "cancelled" }
  });

  return NextResponse.json({ ok: true, id, status: "cancelled" });
}
