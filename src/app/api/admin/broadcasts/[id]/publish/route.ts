import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { getPublicAppConfig } from "@/services/maintenance";
import { publishBroadcastById } from "@/services/notifications";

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
  const cfg = await getPublicAppConfig();

  try {
    const result = await publishBroadcastById(
      db,
      getAdminMessaging(),
      id,
      { uid: authRes.actor.uid, email: authRes.actor.email },
      cfg.allowedDownloadHosts
    );
    return NextResponse.json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Broadcast failed.";
    if (msg === "BROADCAST_NOT_FOUND") return jsonError("NOT_FOUND", "Broadcast not found.", 404);
    if (msg === "BROADCAST_ALREADY_PUBLISHING") return jsonError("CONFLICT", "Broadcast is already publishing.", 409);
    if (msg === "BROADCAST_CANCELLED") return jsonError("CONFLICT", "Cancelled broadcasts cannot be published.", 409);
    return jsonError("BROADCAST_PUBLISH_FAILED", msg, 500);
  }
}
