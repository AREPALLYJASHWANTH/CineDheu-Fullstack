import { NextResponse, type NextRequest } from "next/server";
import { checkRateLimit, getClientIp, jsonError, requireUser } from "@/lib/auth/server";
import { getAdminAuth, getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { RedeemCodeRequestSchema } from "@/lib/schemas/vip";
import { enforceMaintenanceGate } from "@/services/maintenance";
import { redeemVipCodeTransaction } from "@/services/vip/entitlements";

export async function POST(request: NextRequest) {
  const maint = await enforceMaintenanceGate(request);
  if (maint) return maint;

  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;

  const ip = getClientIp(request);
  const rl = checkRateLimit(`vip_redeem:${authRes.actor.uid}:${ip}`, 6, 60_000);
  if (!rl.allowed) {
    return jsonError("RATE_LIMITED", "Too many redeem attempts. Please wait one minute.", 429);
  }

  if (!isFirebaseAdminConfigured()) {
    return jsonError(
      "FIREBASE_ADMIN_NOT_CONFIGURED",
      "Redeeming VIP codes requires Firebase Admin SDK credentials on the server.",
      503
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = RedeemCodeRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Enter a valid redeem code (4-32 characters).", 422);
  }

  const res = await redeemVipCodeTransaction({
    db: getAdminDb(),
    auth: getAdminAuth(),
    messaging: getAdminMessaging(),
    uid: authRes.actor.uid,
    userEmail: authRes.actor.email,
    code: parsed.data.code
  });

  if (!res.ok) {
    return jsonError(res.errorCode, res.message, res.status);
  }

  return NextResponse.json(res);
}
