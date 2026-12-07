import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { id } = await context.params;
  const db = getAdminDb();
  const snap = await db.collection("broadcasts").doc(id).get();
  if (!snap.exists) {
    return jsonError("NOT_FOUND", "Broadcast not found.", 404);
  }

  const d = snap.data() || {};
  let readCount = 0;
  try {
    const notifDocs = await db.collectionGroup("notifications").where("broadcastId", "==", id).where("read", "==", true).limit(500).get();
    readCount = notifDocs.size;
  } catch {
    readCount = 0;
  }

  return NextResponse.json({
    id,
    title: String(d.title || ""),
    status: String(d.status || "draft"),
    audience: String(d.audience || "all_active_users"),
    targetCount: Number(d.targetCount || 0),
    inboxCount: Number(d.inboxCount || 0),
    fcmAccepted: Number(d.fcmAccepted || 0),
    fcmFailed: Number(d.fcmFailed || 0),
    invalidTokensRemoved: Number(d.invalidTokensRemoved || 0),
    confirmedReadCount: readCount,
    deliveryNote: "fcmAccepted represents tokens accepted by the FCM push gateway, distinct from device receipt.",
    createdAt: toIsoStringSafe(d.createdAt),
    publishedAt: toIsoStringSafe(d.publishedAt)
  });
}
