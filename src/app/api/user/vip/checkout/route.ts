import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { checkRateLimit, getClientIp, jsonError, requireUser } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { CheckoutRequestSchema, type VipPlan } from "@/lib/schemas/vip";
import { DEFAULT_VIP_PLANS } from "@/services/vip/entitlements";
import { resolvePaymentAdapter } from "@/services/vip/payments";
import { enforceMaintenanceGate, getPublicAppConfig } from "@/services/maintenance";

export async function POST(request: NextRequest) {
  const maint = await enforceMaintenanceGate(request);
  if (maint) return maint;

  const authRes = await requireUser(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;

  const cfg = await getPublicAppConfig();
  if (!cfg.featureFlags.vipSubscriptionsEnabled) {
    return jsonError("VIP_DISABLED", "VIP subscriptions are currently disabled.", 403);
  }

  const ip = getClientIp(request);
  const rl = checkRateLimit(`vip_checkout:${authRes.actor.uid}:${ip}`, 10, 60_000);
  if (!rl.allowed) {
    return jsonError("RATE_LIMITED", "Too many checkout requests. Please wait.", 429);
  }

  if (!isFirebaseAdminConfigured()) {
    return jsonError(
      "FIREBASE_ADMIN_NOT_CONFIGURED",
      "Server payment order creation requires Firebase Admin SDK credentials.",
      503
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = CheckoutRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid checkout request.", 422);
  }

  const { planId, provider, renewalMode } = parsed.data;
  const db = getAdminDb();

  // Resolve authoritative server plan pricing (never trust client price/duration)
  const planSnap = await db.collection("vipPlans").doc(planId).get();
  let plan: VipPlan | null = null;
  if (planSnap.exists) {
    const d = planSnap.data() || {};
    if (d.isActive !== false) {
      plan = {
        planId: String(d.planId || planSnap.id),
        name: String(d.name || planId),
        description: String(d.description || ""),
        price: Number(d.price || 0),
        currency: String(d.currency || "INR"),
        durationDays: Number(d.durationDays || 30),
        preset: (d.preset || "custom_duration") as VipPlan["preset"],
        benefits: d.benefits || {},
        isActive: true,
        createdAt: null,
        updatedAt: null
      };
    }
  } else {
    const fallback = DEFAULT_VIP_PLANS.find((p) => p.planId === planId && p.isActive);
    if (fallback) {
      plan = { ...fallback, createdAt: null, updatedAt: null };
    }
  }

  if (!plan) {
    return jsonError("NOT_FOUND", "Selected VIP plan was not found or is inactive.", 404);
  }

  const adapter = await resolvePaymentAdapter(provider, db);
  if (!adapter || !adapter.isConfigured()) {
    return NextResponse.json(
      {
        configured: false,
        provider,
        error: {
          code: "PAYMENT_PROVIDER_NOT_CONFIGURED",
          message: adapter
            ? `Payment provider '${provider}' is not configured. ${adapter.configurationInstructions()}`
            : `Provider '${provider}' requires manual verification by an administrator.`
        }
      },
      { status: 503 }
    );
  }

  const orderId = `ord_${Date.now().toString(36)}_${crypto.randomBytes(6).toString("hex")}`;
  const appBaseUrl = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");

  const orderDoc = {
    paymentId: orderId,
    orderId,
    uid: authRes.actor.uid,
    planId: plan.planId,
    planName: plan.name,
    durationDays: plan.durationDays,
    amount: plan.price,
    currency: plan.currency,
    provider,
    renewalMode,
    status: "created",
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  };

  await db.collection("vipPayments").doc(orderId).set(orderDoc);

  try {
    const checkout = await adapter.createCheckout({
      orderId,
      uid: authRes.actor.uid,
      email: authRes.actor.email,
      plan,
      appBaseUrl,
      renewalMode
    });

    await db.collection("vipPayments").doc(orderId).set(
      {
        status: checkout.status,
        providerSessionId: checkout.providerSessionId || "",
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );

    return NextResponse.json({
      ok: true,
      orderId,
      provider,
      status: checkout.status,
      checkoutUrl: checkout.checkoutUrl,
      providerSessionId: checkout.providerSessionId,
      message: checkout.message
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Checkout session creation failed.";
    await db.collection("vipPayments").doc(orderId).set(
      {
        status: "failed",
        failureReason: reason,
        updatedAt: FieldValue.serverTimestamp()
      },
      { merge: true }
    );
    return jsonError("CHECKOUT_FAILED", reason, 502);
  }
}
