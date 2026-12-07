import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin, jsonError } from "@/lib/auth/server";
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
    const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
    if (authRes.error) return authRes.error;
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
