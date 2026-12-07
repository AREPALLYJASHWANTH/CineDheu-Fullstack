import crypto from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { CreateRedeemCodeSchema } from "@/lib/schemas/vip";
import { writeVipAudit } from "@/services/audit";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

function generateReadableCode(): string {
  const bytes = crypto.randomBytes(4).toString("hex").toUpperCase();
  return `CDVIP-${bytes.slice(0, 4)}-${bytes.slice(4, 8)}`;
}

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const db = getAdminDb();
  let snap;
  try {
    snap = await db.collection("vipRedeemCodes").orderBy("createdAt", "desc").limit(150).get();
  } catch {
    snap = await db.collection("vipRedeemCodes").limit(150).get();
  }

  const nowMs = Date.now();
  const codes = snap.docs.map((d) => {
    const data = d.data();
    const expiresAt = toIsoStringSafe(data.expiresAt);
    const maxUses = Math.max(1, Number(data.maxUses || 1));
    const usedCount = Number(data.usedCount || 0);
    const isActive = data.isActive !== false;
    const isExpired = Boolean(expiresAt && Date.parse(expiresAt) <= nowMs);
    const isExhausted = usedCount >= maxUses;

    const effectiveStatus = !isActive
      ? "disabled"
      : isExhausted
        ? "exhausted"
        : isExpired
          ? "expired"
          : "active";

    return {
      code: String(data.code || d.id),
      durationDays: Number(data.durationDays || 7),
      maxUses,
      usedCount,
      remainingUses: Math.max(0, maxUses - usedCount),
      expiresAt,
      isActive,
      effectiveStatus,
      planName: String(data.planName || "VIP Redeem Pass"),
      notes: String(data.notes || ""),
      redemptions: Array.isArray(data.redemptions) ? data.redemptions : [],
      createdAt: toIsoStringSafe(data.createdAt),
      createdByEmail: String(data.createdByEmail || "")
    };
  });

  return NextResponse.json({ codes, serverTime: new Date(nowMs).toISOString() });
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

  const parsed = CreateRedeemCodeSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid redeem code payload.", 422);
  }

  const db = getAdminDb();
  const code = parsed.data.code || generateReadableCode();
  const ref = db.collection("vipRedeemCodes").doc(code);
  const existing = await ref.get();
  if (existing.exists) {
    return jsonError("CONFLICT", `Redeem code '${code}' already exists.`, 409);
  }

  await ref.set({
    code,
    durationDays: parsed.data.durationDays,
    maxUses: parsed.data.maxUses,
    usedCount: 0,
    redeemedByUids: [],
    redemptions: [],
    expiresAt: parsed.data.expiresAt,
    planName: parsed.data.planName || "VIP Redeem Pass",
    notes: parsed.data.notes || "",
    isActive: parsed.data.isActive,
    status: "active",
    createdBy: authRes.actor.uid,
    createdByEmail: authRes.actor.email,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });

  await writeVipAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "vip.code.create",
    entity: code,
    after: {
      durationDays: parsed.data.durationDays,
      maxUses: parsed.data.maxUses,
      expiresAt: parsed.data.expiresAt
    }
  });

  return NextResponse.json({
    ok: true,
    code,
    durationDays: parsed.data.durationDays,
    maxUses: parsed.data.maxUses,
    expiresAt: parsed.data.expiresAt
  });
}

const PatchCodeSchema = z.object({
  code: z.string().trim().toUpperCase().min(4).max(32),
  isActive: z.boolean().optional(),
  maxUses: z.number().int().min(1).max(10000).optional(),
  expiresAt: z.string().datetime().nullable().optional()
});

export async function PATCH(request: NextRequest) {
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

  const parsed = PatchCodeSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid update payload.", 422);
  }

  const db = getAdminDb();
  const ref = db.collection("vipRedeemCodes").doc(parsed.data.code);
  const existing = await ref.get();
  if (!existing.exists) {
    return jsonError("NOT_FOUND", "Redeem code not found.", 404);
  }

  const patch: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
  if (parsed.data.isActive !== undefined) patch.isActive = parsed.data.isActive;
  if (parsed.data.maxUses !== undefined) patch.maxUses = parsed.data.maxUses;
  if (parsed.data.expiresAt !== undefined) patch.expiresAt = parsed.data.expiresAt;

  await ref.set(patch, { merge: true });
  await writeVipAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "vip.code.update",
    entity: parsed.data.code,
    before: existing.data(),
    after: patch
  });

  return NextResponse.json({ ok: true, code: parsed.data.code });
}

export async function DELETE(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { searchParams } = new URL(request.url);
  const code = (searchParams.get("code") || "").trim().toUpperCase();
  if (!code) {
    return jsonError("VALIDATION_ERROR", "Query parameter 'code' is required.", 422);
  }

  const db = getAdminDb();
  const ref = db.collection("vipRedeemCodes").doc(code);
  const existing = await ref.get();
  if (!existing.exists) {
    return jsonError("NOT_FOUND", "Redeem code not found.", 404);
  }

  await ref.delete();
  await writeVipAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "vip.code.delete",
    entity: code,
    before: existing.data()
  });

  return NextResponse.json({ ok: true, code });
}
