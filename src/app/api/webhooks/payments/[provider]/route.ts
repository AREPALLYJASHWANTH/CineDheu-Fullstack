import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/auth/server";
import { getAdminAuth, getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { PaymentProviderSchema } from "@/lib/schemas/vip";
import { applyVerifiedPaymentOutcome, resolvePaymentAdapter } from "@/services/vip/payments";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ provider: string }> }
) {
  const { provider: rawProvider } = await context.params;
  const providerParsed = PaymentProviderSchema.safeParse(rawProvider);
  if (!providerParsed.success) {
    return jsonError("VALIDATION_ERROR", "Unsupported payment provider.", 422);
  }
  const provider = providerParsed.data;
  const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
  const adapter = await resolvePaymentAdapter(provider, db);
  if (!adapter || !adapter.isConfigured()) {
    return jsonError(
      "PAYMENT_PROVIDER_NOT_CONFIGURED",
      `Webhook rejected: '${provider}' credentials are not configured.`,
      503
    );
  }

  if (!db) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required for webhooks.", 503);
  }

  const rawBody = await request.text();
  let outcome;
  try {
    outcome = await adapter.verifyWebhook(request.headers, rawBody);
  } catch (err) {
    return jsonError(
      "WEBHOOK_PARSE_ERROR",
      err instanceof Error ? err.message : "Could not parse webhook payload.",
      400
    );
  }

  if (!outcome.valid) {
    return jsonError("WEBHOOK_SIGNATURE_INVALID", outcome.failureReason || "Invalid webhook signature.", 401);
  }

  if (outcome.outcome === "ignored" || !outcome.orderId || !outcome.eventId) {
    return NextResponse.json({ ok: true, ignored: true });
  }

  try {
    const res = await applyVerifiedPaymentOutcome({
      db,
      auth: getAdminAuth(),
      messaging: getAdminMessaging(),
      eventId: outcome.eventId,
      orderId: outcome.orderId,
      outcome: outcome.outcome,
      provider,
      providerSessionId: outcome.providerSessionId,
      providerTransactionId: outcome.providerTransactionId,
      verifiedAmount: outcome.verifiedAmount,
      failureReason: outcome.failureReason
    });

    return NextResponse.json({
      ok: true,
      duplicate: res.duplicate,
      status: res.status,
      membershipId: res.membershipId || null
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Webhook processing failed.";
    if (msg === "PAYMENT_ORDER_NOT_FOUND") {
      return jsonError("NOT_FOUND", "Referenced payment order does not exist.", 404);
    }
    if (msg === "PAYMENT_AMOUNT_MISMATCH") {
      return jsonError("PAYMENT_AMOUNT_MISMATCH", "Paid amount verified by gateway is below order amount.", 422);
    }
    return jsonError("WEBHOOK_PROCESSING_FAILED", msg, 500);
  }
}
