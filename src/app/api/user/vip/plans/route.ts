import { NextResponse } from "next/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { DEFAULT_VIP_PLANS } from "@/services/vip/entitlements";
import { getConfiguredPaymentProviders, toPublicPaymentProviders } from "@/services/vip/payments";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
  const providers = toPublicPaymentProviders(await getConfiguredPaymentProviders(db));

  if (!db) {
    return NextResponse.json({
      plans: DEFAULT_VIP_PLANS.map((p) => ({ ...p, createdAt: null, updatedAt: null })),
      source: "default_catalog",
      providers
    });
  }

  const snap = await db.collection("vipPlans").where("isActive", "==", true).limit(30).get();
  if (snap.empty) {
    return NextResponse.json({
      plans: DEFAULT_VIP_PLANS.map((p) => ({ ...p, createdAt: null, updatedAt: null })),
      source: "default_catalog",
      providers
    });
  }

  const plans = snap.docs
    .map((d) => {
      const data = d.data();
      return {
        planId: String(data.planId || d.id),
        name: String(data.name || ""),
        description: String(data.description || ""),
        price: Number(data.price || 0),
        currency: String(data.currency || "INR"),
        durationDays: Number(data.durationDays || 30),
        preset: String(data.preset || "custom_duration"),
        benefits: data.benefits || {},
        isActive: Boolean(data.isActive),
        createdAt: toIsoStringSafe(data.createdAt),
        updatedAt: toIsoStringSafe(data.updatedAt)
      };
    })
    .sort((a, b) => a.durationDays - b.durationDays);

  return NextResponse.json({
    plans,
    source: "firestore",
    providers
  });
}
