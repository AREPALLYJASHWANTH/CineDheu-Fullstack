import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminAuth, getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { applyVerifiedPaymentOutcome } from "@/services/vip/payments";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

const PaymentRefundSchema = z.object({
  orderId: z.string().min(3).max(128),
  reason: z.string().trim().max(300).optional().default("Refunded by administrator")
});

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const db = getAdminDb();
  let snap;
  try {
    snap = await db.collection("vipPayments").orderBy("createdAt", "desc").limit(300).get();
  } catch {
    snap = await db.collection("vipPayments").limit(300).get();
  }

  const payments = snap.docs.map((d) => {
    const p = d.data();
    return {
      paymentId: d.id,
      orderId: String(p.orderId || d.id),
      uid: String(p.uid || ""),
      planId: String(p.planId || ""),
      planName: String(p.planName || ""),
      amount: Number(p.amount || 0),
      currency: String(p.currency || "INR"),
      provider: String(p.provider || ""),
      providerTransactionId: p.providerTransactionId || null,
      status: String(p.status || "created"),
      membershipId: p.membershipId || null,
      failureReason: p.failureReason || null,
      createdAt: toIsoStringSafe(p.createdAt),
      verifiedAt: toIsoStringSafe(p.verifiedAt),
      refundedAt: toIsoStringSafe(p.refundedAt)
    };
  });

  return NextResponse.json({ payments });
}

export async function POST(request: NextRequest) {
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

  const parsed = PaymentRefundSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Valid orderId is required.", 422);
  }

  const db = getAdminDb();
  const snap = await db.collection("vipPayments").doc(parsed.data.orderId).get();
  if (!snap.exists) return jsonError("NOT_FOUND", "Payment order not found.", 404);
  const pay = snap.data() || {};

  const res = await applyVerifiedPaymentOutcome({
    db,
    auth: getAdminAuth(),
    messaging: getAdminMessaging(),
    eventId: `admin_refund_${parsed.data.orderId}`,
    orderId: parsed.data.orderId,
    outcome: "refunded",
    provider: (pay.provider || "stripe") as "stripe" | "sslcommerz" | "bkash",
    failureReason: parsed.data.reason
  });

  return NextResponse.json(res);
}
