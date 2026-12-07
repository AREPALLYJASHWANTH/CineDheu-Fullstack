import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { AppConfigPatchSchema } from "@/lib/schemas/admin";
import { getPublicAppConfig, invalidateMaintenanceCache } from "@/services/maintenance";
import { writeAdminAudit } from "@/services/audit";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  const cfg = await getPublicAppConfig(true);
  return NextResponse.json({
    settings: cfg,
    firebaseAdminConfigured: isFirebaseAdminConfigured()
  });
}

export async function PATCH(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required to save settings.", 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = AppConfigPatchSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid settings payload.", 422);
  }

  const db = getAdminDb();
  const before = await getPublicAppConfig(true);
  const patch = parsed.data;

  await db.doc("appConfig/public").set(
    {
      ...patch,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: authRes.actor.uid,
      updatedByEmail: authRes.actor.email
    },
    { merge: true }
  );

  invalidateMaintenanceCache();

  if (patch.maintenanceMode !== undefined && patch.maintenanceMode !== before.maintenanceMode) {
    await writeAdminAudit(db, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: patch.maintenanceMode ? "maintenance.enable" : "maintenance.disable",
      entity: "appConfig/public",
      before: {
        maintenanceMode: before.maintenanceMode,
        maintenanceMessage: before.maintenanceMessage,
        expectedReopenAt: before.expectedReopenAt
      },
      after: {
        maintenanceMode: patch.maintenanceMode,
        maintenanceMessage: patch.maintenanceMessage ?? before.maintenanceMessage,
        expectedReopenAt: patch.expectedReopenAt ?? before.expectedReopenAt
      }
    });
  } else {
    await writeAdminAudit(db, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "settings.update",
      entity: "appConfig/public",
      before,
      after: patch
    });
  }

  const updated = await getPublicAppConfig(true);
  return NextResponse.json({ ok: true, settings: updated });
}
