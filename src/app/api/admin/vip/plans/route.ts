import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { VipPlanInputSchema } from "@/lib/schemas/vip";
import { DEFAULT_VIP_PLANS } from "@/services/vip/entitlements";
import { writeVipAudit } from "@/services/audit";
import { hashString, toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const db = getAdminDb();
  const snap = await db.collection("vipPlans").limit(50).get();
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
        isActive: data.isActive !== false,
        createdAt: toIsoStringSafe(data.createdAt),
        updatedAt: toIsoStringSafe(data.updatedAt)
      };
    })
    .sort((a, b) => a.durationDays - b.durationDays);

  return NextResponse.json({ plans });
}

export async function POST(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const db = getAdminDb();

  if (body.seedDefaults === true) {
    const batch = db.batch();
    for (const plan of DEFAULT_VIP_PLANS) {
      batch.set(
        db.collection("vipPlans").doc(plan.planId),
        {
          ...plan,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
    }
    await batch.commit();
    await writeVipAudit(db, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "vip.plans.seed_defaults",
      entity: "vipPlans",
      after: { count: DEFAULT_VIP_PLANS.length }
    });
    return NextResponse.json({ ok: true, seeded: DEFAULT_VIP_PLANS.length });
  }

  const parsed = VipPlanInputSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid VIP plan payload.", 422);
  }

  const planId = parsed.data.planId || `vip_${parsed.data.durationDays}d_${hashString(parsed.data.name)}`;
  const ref = db.collection("vipPlans").doc(planId);
  const existing = await ref.get();

  await ref.set(
    {
      ...parsed.data,
      planId,
      updatedAt: FieldValue.serverTimestamp(),
      ...(existing.exists ? {} : { createdAt: FieldValue.serverTimestamp() })
    },
    { merge: true }
  );

  await writeVipAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: existing.exists ? "vip.plan.update" : "vip.plan.create",
    entity: planId,
    before: existing.exists ? existing.data() : null,
    after: { ...parsed.data, planId }
  });

  return NextResponse.json({ ok: true, planId });
}

export async function PATCH(request: NextRequest) {
  return POST(request);
}

export async function DELETE(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { searchParams } = new URL(request.url);
  const planId = (searchParams.get("planId") || "").trim();
  if (!planId) {
    return jsonError("VALIDATION_ERROR", "Query parameter 'planId' is required.", 422);
  }

  const db = getAdminDb();
  const ref = db.collection("vipPlans").doc(planId);
  const existing = await ref.get();
  if (!existing.exists) {
    return jsonError("NOT_FOUND", "VIP plan not found.", 404);
  }

  await ref.delete();
  await writeVipAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "vip.plan.delete",
    entity: planId,
    before: existing.data()
  });

  return NextResponse.json({ ok: true, planId });
}
