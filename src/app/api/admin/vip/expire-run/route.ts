import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { jsonError, resolveActorFromRequest } from "@/lib/auth/server";
import { getAdminAuth, getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { runVipExpirySweep } from "@/services/vip/entitlements";

export async function POST(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim() || "";
  const suppliedSecret = request.headers.get("x-cron-secret") || "";
  const hasValidCronSecret =
    Boolean(cronSecret && suppliedSecret) &&
    cronSecret.length === suppliedSecret.length &&
    crypto.timingSafeEqual(Buffer.from(cronSecret), Buffer.from(suppliedSecret));

  if (!hasValidCronSecret) {
    const { actor, error } = await resolveActorFromRequest(request);
    if (error) return error;
    if (!actor?.isAdmin) {
      return jsonError("PERMISSION_DENIED", "Admin privilege or valid CRON_SECRET is required.", 403);
    }
  }

  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const result = await runVipExpirySweep(
    getAdminDb(),
    getAdminAuth(),
    getAdminMessaging(),
    Date.now()
  );

  return NextResponse.json({
    ok: true,
    ...result,
    serverTime: new Date().toISOString()
  });
}
