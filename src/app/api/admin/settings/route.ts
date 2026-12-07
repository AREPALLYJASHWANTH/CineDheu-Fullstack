import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestCreateDoc, fsRestPatchDoc } from "@/lib/firebase/firestore-rest";
import { AppConfigPatchSchema } from "@/lib/schemas/admin";
import { getPublicAppConfig, invalidateMaintenanceCache } from "@/services/maintenance";
import { writeAdminAudit, writeAdminAuditViaRest } from "@/services/audit";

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

  const before = await getPublicAppConfig(true);
  const patch = parsed.data;

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required to save settings.", 503);
    }
    await fsRestPatchDoc(
      "appConfig/public",
      {
        ...patch,
        updatedAt: new Date().toISOString(),
        updatedBy: authRes.actor.uid,
        updatedByEmail: authRes.actor.email
      },
      authRes.actor.bearerToken
    ).catch(async () => {
      await fsRestCreateDoc(
        "appConfig",
        {
          ...before,
          ...patch,
          updatedAt: new Date().toISOString(),
          updatedBy: authRes.actor.uid,
          updatedByEmail: authRes.actor.email
        },
        authRes.actor.bearerToken!,
        "public"
      );
    });
    invalidateMaintenanceCache();
    await writeAdminAuditViaRest(authRes.actor.bearerToken, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action:
        patch.maintenanceMode !== undefined && patch.maintenanceMode !== before.maintenanceMode
          ? patch.maintenanceMode
            ? "maintenance.enable"
            : "maintenance.disable"
          : "settings.update",
      entity: "appConfig/public",
      before: { maintenanceMode: before.maintenanceMode },
      after: patch
    });
    const updated = await getPublicAppConfig(true);
    return NextResponse.json({ ok: true, settings: updated });
  }

  const db = getAdminDb();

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
