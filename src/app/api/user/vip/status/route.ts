import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireUser } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestQueryEquals } from "@/lib/firebase/firestore-rest";
import { evaluateMembershipStatus, getUserVipEvaluation, normalizeMembershipDoc } from "@/services/vip/entitlements";
import { getConfiguredPaymentProviders, toPublicPaymentProviders } from "@/services/vip/payments";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireUser(request);
  if (authRes.error) return authRes.error;

  const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
  const providers = toPublicPaymentProviders(await getConfiguredPaymentProviders(db));

  if (!db) {
    if (authRes.actor.bearerToken) {
      const nowMs = Date.now();
      const [mDocs, pDocs] = await Promise.all([
        fsRestQueryEquals("vipMemberships", "uid", authRes.actor.uid, authRes.actor.bearerToken, 20),
        fsRestQueryEquals("vipPayments", "uid", authRes.actor.uid, authRes.actor.bearerToken, 30)
      ]);
      const history = mDocs.map((d) => normalizeMembershipDoc(d.id, d.data));
      const evaluation = evaluateMembershipStatus(history, nowMs);
      const payments = pDocs
        .map((d) => ({
          paymentId: d.id,
          orderId: String(d.data.orderId || d.id),
          uid: String(d.data.uid || authRes.actor.uid),
          planId: String(d.data.planId || ""),
          planName: String(d.data.planName || ""),
          amount: Number(d.data.amount || 0),
          currency: String(d.data.currency || "INR"),
          provider: String(d.data.provider || "zapupi"),
          status: String(d.data.status || "created"),
          providerTransactionId: d.data.providerTransactionId || null,
          createdAt: toIsoStringSafe(d.data.createdAt),
          updatedAt: toIsoStringSafe(d.data.updatedAt),
          verifiedAt: toIsoStringSafe(d.data.verifiedAt),
          refundedAt: toIsoStringSafe(d.data.refundedAt),
          failureReason: d.data.failureReason || null
        }))
        .sort((a, b) => (Date.parse(b.createdAt || "0") || 0) - (Date.parse(a.createdAt || "0") || 0));

      return NextResponse.json({
        ...evaluation,
        membershipHistory: history,
        paymentHistory: payments,
        providers,
        firebaseAdminConfigured: false
      });
    }
    return jsonError(
      "FIREBASE_ADMIN_NOT_CONFIGURED",
      "Server VIP membership verification requires Firebase Admin SDK credentials.",
      503,
      { providers }
    );
  }

  const { uid } = authRes.actor;
  const nowMs = Date.now();
  const [{ evaluation, history }, paymentsSnap] = await Promise.all([
    getUserVipEvaluation(db, uid, nowMs),
    db.collection("vipPayments").where("uid", "==", uid).limit(30).get()
  ]);

  const payments = paymentsSnap.docs
    .map((d) => {
      const data = d.data();
      return {
        paymentId: d.id,
        orderId: String(data.orderId || d.id),
        uid: String(data.uid || uid),
        planId: String(data.planId || ""),
        planName: String(data.planName || ""),
        amount: Number(data.amount || 0),
        currency: String(data.currency || "INR"),
        provider: String(data.provider || "stripe"),
        status: String(data.status || "created"),
        providerTransactionId: data.providerTransactionId || null,
        createdAt: toIsoStringSafe(data.createdAt),
        updatedAt: toIsoStringSafe(data.updatedAt),
        verifiedAt: toIsoStringSafe(data.verifiedAt),
        refundedAt: toIsoStringSafe(data.refundedAt),
        failureReason: data.failureReason || null
      };
    })
    .sort((a, b) => (Date.parse(b.createdAt || "0") || 0) - (Date.parse(a.createdAt || "0") || 0));

  return NextResponse.json({
    ...evaluation,
    membershipHistory: history,
    paymentHistory: payments,
    providers
  });
}
