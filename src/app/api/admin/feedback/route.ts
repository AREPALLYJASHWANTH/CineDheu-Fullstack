import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { FeedbackModerationSchema } from "@/lib/schemas/admin";
import { writeAdminAudit } from "@/services/audit";
import { sanitizePlainText, toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const db = getAdminDb();
  const [reqSnap, repSnap] = await Promise.all([
    db.collection("contentRequests").orderBy("createdAt", "desc").limit(100).get().catch(() => db.collection("contentRequests").limit(100).get()),
    db.collection("streamReports").orderBy("createdAt", "desc").limit(100).get().catch(() => db.collection("streamReports").limit(100).get())
  ]);

  const mapDoc = (d: FirebaseFirestore.QueryDocumentSnapshot) => {
    const data = d.data();
    return {
      ...data,
      id: d.id,
      createdAt: toIsoStringSafe(data.createdAt),
      updatedAt: toIsoStringSafe(data.updatedAt)
    };
  };

  return NextResponse.json({
    requests: reqSnap.docs.map(mapDoc),
    reports: repSnap.docs.map(mapDoc)
  });
}

export async function PATCH(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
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

  const parsed = FeedbackModerationSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid moderation payload.", 422);
  }

  const db = getAdminDb();
  const col = parsed.data.kind === "request" ? "contentRequests" : "streamReports";
  const ref = db.collection(col).doc(parsed.data.id);
  const snap = await ref.get();
  if (!snap.exists) {
    return jsonError("NOT_FOUND", "Entry not found.", 404);
  }
  const existing = snap.data() || {};
  const adminNote = sanitizePlainText(parsed.data.adminNote, 400);

  await ref.set(
    {
      status: parsed.data.status,
      adminNote,
      updatedBy: authRes.actor.uid,
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  // Notify signed-in user via personal inbox when resolved
  const targetUid = typeof existing.uid === "string" ? existing.uid.trim() : "";
  if (targetUid && (parsed.data.status === "resolved" || parsed.data.status === "rejected")) {
    const isReq = parsed.data.kind === "request";
    const notifTitle =
      parsed.data.status === "resolved"
        ? isReq
          ? "Title Request Added"
          : "Broken Stream Fixed"
        : isReq
          ? "Title Request Update"
          : "Stream Report Reviewed";
    const notifMessage =
      parsed.data.status === "resolved"
        ? isReq
          ? `"${existing.title || "Requested title"}" has been fulfilled.${adminNote ? ` Note: ${adminNote}` : ""}`
          : `The playback issue reported on "${existing.title || "Title"}" (${existing.server || "stream"}) has been resolved.${adminNote ? ` ${adminNote}` : ""}`
        : `Update for "${existing.title || "your submission"}": ${adminNote || parsed.data.status}.`;
    const link = isReq
      ? `/search?q=${encodeURIComponent(String(existing.title || ""))}`
      : existing.contentUrl
        ? `/details?url=${encodeURIComponent(String(existing.contentUrl))}`
        : "/notifications";

    await db
      .collection("users")
      .doc(targetUid)
      .collection("notifications")
      .doc()
      .set({
        title: notifTitle,
        message: notifMessage,
        type: "announcement",
        link,
        read: false,
        createdAt: FieldValue.serverTimestamp()
      })
      .catch(() => {});
  }

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: `${parsed.data.kind}.${parsed.data.status}`,
    entity: `${col}/${parsed.data.id}`,
    before: { status: existing.status },
    after: { status: parsed.data.status, adminNote }
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { searchParams } = new URL(request.url);
  const kind = searchParams.get("kind");
  const id = (searchParams.get("id") || "").trim();
  if ((kind !== "request" && kind !== "report") || !id) {
    return jsonError("VALIDATION_ERROR", "kind and id query parameters are required.", 422);
  }

  const db = getAdminDb();
  const col = kind === "request" ? "contentRequests" : "streamReports";
  await db.collection(col).doc(id).delete();
  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: `${kind}.delete`,
    entity: `${col}/${id}`
  });

  return NextResponse.json({ ok: true });
}
