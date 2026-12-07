import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { AdminGatewayConfigSchema } from "@/lib/schemas/vip";
import { loadServerGatewaySecrets, maskSecret } from "@/services/vip/payments";
import { writeVipAudit } from "@/services/audit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;

  const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
  const secrets = await loadServerGatewaySecrets(db);
  const origin = (process.env.NEXT_PUBLIC_APP_URL || new URL(request.url).origin).replace(/\/$/, "");

  return NextResponse.json({
    firebaseAdminConfigured: Boolean(db),
    gateways: {
      zapupi: {
        provider: "zapupi",
        label: "ZapUPI (INR / UPI)",
        configured: Boolean(secrets.zapupi.apiKey),
        enabled: secrets.zapupi.enabled,
        source: secrets.zapupi.source,
        maskedKey: maskSecret(secrets.zapupi.apiKey),
        hasWebhookSecret: Boolean(secrets.zapupi.webhookSecret),
        maskedWebhookSecret: maskSecret(secrets.zapupi.webhookSecret),
        webhookUrl: `${origin}/api/webhooks/payments/zapupi`
      },
      stripe: {
        provider: "stripe",
        label: "Stripe (INR / Cards)",
        configured: Boolean(secrets.stripe.secretKey && secrets.stripe.webhookSecret),
        enabled: secrets.stripe.enabled,
        source: secrets.stripe.source,
        maskedKey: maskSecret(secrets.stripe.secretKey),
        hasWebhookSecret: Boolean(secrets.stripe.webhookSecret),
        maskedWebhookSecret: maskSecret(secrets.stripe.webhookSecret),
        webhookUrl: `${origin}/api/webhooks/payments/stripe`
      }
    }
  });
}

export async function POST(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError(
      "FIREBASE_ADMIN_NOT_CONFIGURED",
      "Saving gateway credentials in Admin Panel requires Firebase Admin SDK credentials.",
      503
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = AdminGatewayConfigSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid gateway configuration.", 422);
  }

  const db = getAdminDb();
  const docRef = db.collection("privateServerConfig").doc("paymentGateways");
  const snap = await docRef.get();
  const existing = (snap.exists ? snap.data() : {}) || {};
  const data = parsed.data;

  if (data.provider === "zapupi") {
    const prev = (existing.zapupi || {}) as Record<string, any>;
    const nextZap = data.clear
      ? { zapKey: "", webhookSecret: "", enabled: false }
      : {
          zapKey: data.zapKey ? data.zapKey.trim() : String(prev.zapKey || ""),
          webhookSecret:
            data.zapWebhookSecret !== undefined
              ? data.zapWebhookSecret.trim()
              : String(prev.webhookSecret || ""),
          enabled: data.enabled
        };

    await docRef.set(
      {
        zapupi: nextZap,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: authRes.actor.uid
      },
      { merge: true }
    );

    await writeVipAudit(db, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: data.clear ? "vip.gateway.zapupi.cleared" : "vip.gateway.zapupi.updated",
      entity: "paymentGateways/zapupi",
      after: {
        configured: Boolean(nextZap.zapKey),
        enabled: nextZap.enabled,
        maskedKey: maskSecret(nextZap.zapKey),
        hasWebhookSecret: Boolean(nextZap.webhookSecret)
      }
    });
  } else if (data.provider === "stripe") {
    const prev = (existing.stripe || {}) as Record<string, any>;
    const nextStripe = data.clear
      ? { secretKey: "", webhookSecret: "", enabled: false }
      : {
          secretKey: data.stripeSecretKey ? data.stripeSecretKey.trim() : String(prev.secretKey || ""),
          webhookSecret: data.stripeWebhookSecret
            ? data.stripeWebhookSecret.trim()
            : String(prev.webhookSecret || ""),
          enabled: data.enabled
        };

    await docRef.set(
      {
        stripe: nextStripe,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: authRes.actor.uid
      },
      { merge: true }
    );

    await writeVipAudit(db, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: data.clear ? "vip.gateway.stripe.cleared" : "vip.gateway.stripe.updated",
      entity: "paymentGateways/stripe",
      after: {
        configured: Boolean(nextStripe.secretKey && nextStripe.webhookSecret),
        enabled: nextStripe.enabled,
        maskedKey: maskSecret(nextStripe.secretKey)
      }
    });
  }

  return NextResponse.json({ ok: true, provider: data.provider });
}

export async function PATCH(request: NextRequest) {
  return POST(request);
}
