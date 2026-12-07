import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/auth/server";
import { getAdminAuth, getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { VerifyPaymentRequestSchema } from "@/lib/schemas/vip";
import { applyVerifiedPaymentOutcome, resolvePaymentAdapter } from "@/services/vip/payments";

export async function POST(request: NextRequest) {
  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;

  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK credentials are required.", 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = VerifyPaymentRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Valid orderId and provider are required.", 422);
  }

  const { orderId, provider, providerSessionId, providerTransactionId } = parsed.data;
  const db = getAdminDb();
  const paySnap = await db.collection("vipPayments").doc(orderId).get();
  if (!paySnap.exists) {
    return jsonError("NOT_FOUND", "Payment order not found.", 404);
  }
  const pay = paySnap.data() || {};
  if (pay.uid !== authRes.actor.uid && !authRes.actor.isAdmin) {
    return jsonError("PERMISSION_DENIED", "You do not own this payment order.", 403);
  }

  if (pay.status === "verified") {
    return NextResponse.json({
      ok: true,
      verified: true,
      status: "verified",
      membershipId: pay.membershipId || null,
      alreadyVerified: true
    });
  }

  const adapter = await resolvePaymentAdapter(provider, db);
  if (!adapter || !adapter.isConfigured()) {
    return jsonError(
      "PAYMENT_PROVIDER_NOT_CONFIGURED",
      `Cannot verify payment: provider '${provider}' is not configured on the server.`,
      503
    );
  }

  const check = await adapter.verifyServerOrder({
    orderId,
    providerSessionId: providerSessionId || pay.providerSessionId,
    providerTransactionId: providerTransactionId || pay.providerTransactionId,
    expectedAmount: Number(pay.amount || 0),
    expectedCurrency: String(pay.currency || "INR")
  });

  if (!check.verified) {
    return NextResponse.json(
      {
        ok: false,
        verified: false,
        status: check.status,
        message: check.reason || "Payment has not been verified by the payment provider."
      },
      { status: 402 }
    );
  }

  const result = await applyVerifiedPaymentOutcome({
    db,
    auth: getAdminAuth(),
    messaging: getAdminMessaging(),
    eventId: `server_verify_${provider}_${orderId}`,
    orderId,
    outcome: "verified",
    provider,
    providerSessionId: providerSessionId || pay.providerSessionId,
    providerTransactionId: check.providerTransactionId
  });

  return NextResponse.json({
    ok: true,
    verified: true,
    status: result.status,
    membershipId: result.membershipId,
    duplicate: result.duplicate
  });
}
