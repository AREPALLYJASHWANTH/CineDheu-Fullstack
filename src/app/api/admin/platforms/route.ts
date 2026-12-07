import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestCreateDoc, fsRestPatchDoc } from "@/lib/firebase/firestore-rest";
import { fetchHomeCatalogue } from "@/lib/api/catalogue";
import { getPublicAppConfig, invalidateMaintenanceCache } from "@/services/maintenance";
import { buildAdminDiscoveryRows } from "@/lib/admin/discovery-helpers";
import type { HomeResponse } from "@/lib/schemas/catalogue";
import { writeAdminAudit, writeAdminAuditViaRest } from "@/services/audit";

export const dynamic = "force-dynamic";

const PlatformsPatchSchema = z.object({
  hiddenOtt: z.array(z.string()).optional(),
  ottOrder: z.array(z.string()).optional(),
  hiddenGenres: z.array(z.string()).optional(),
  genreOrder: z.array(z.string()).optional(),
  hiddenLanguages: z.array(z.string()).optional(),
  languageOrder: z.array(z.string()).optional(),
  vipCategories: z.array(z.string()).optional()
});

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;

  const [homeRes, cfg] = await Promise.all([
    fetchHomeCatalogue(null, false).catch(() => null),
    getPublicAppConfig(true)
  ]);
  const home = homeRes?.data as HomeResponse | null;

  return NextResponse.json({
    ott: home
      ? buildAdminDiscoveryRows({
          kind: "ott",
          items: home.ottPlatforms || [],
          hidden: cfg.hiddenOtt,
          order: cfg.ottOrder,
          vipCategories: cfg.vipCategories
        })
      : [],
    genres: home
      ? buildAdminDiscoveryRows({
          kind: "named",
          items: home.genres || [],
          hidden: cfg.hiddenGenres,
          order: cfg.genreOrder,
          vipCategories: cfg.vipCategories
        })
      : [],
    languages: home
      ? buildAdminDiscoveryRows({
          kind: "named",
          items: home.languages || [],
          hidden: cfg.hiddenLanguages,
          order: cfg.languageOrder,
          vipCategories: cfg.vipCategories
        })
      : [],
    vipCategories: cfg.vipCategories,
    rules: {
      hiddenOtt: cfg.hiddenOtt,
      ottOrder: cfg.ottOrder,
      hiddenGenres: cfg.hiddenGenres,
      genreOrder: cfg.genreOrder,
      hiddenLanguages: cfg.hiddenLanguages,
      languageOrder: cfg.languageOrder
    }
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

  const parsed = PlatformsPatchSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Invalid platforms payload.", 422);
  }

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    const cfg = await getPublicAppConfig(true);
    await fsRestPatchDoc(
      "appConfig/public",
      {
        ...parsed.data,
        updatedAt: new Date().toISOString(),
        updatedBy: authRes.actor.uid
      },
      authRes.actor.bearerToken
    ).catch(async () => {
      await fsRestCreateDoc(
        "appConfig",
        {
          ...cfg,
          ...parsed.data,
          updatedAt: new Date().toISOString(),
          updatedBy: authRes.actor.uid
        },
        authRes.actor.bearerToken!,
        "public"
      );
    });
    invalidateMaintenanceCache();
    await writeAdminAuditViaRest(authRes.actor.bearerToken, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "platforms.update",
      entity: "appConfig/public",
      after: parsed.data
    });
    return NextResponse.json({ ok: true });
  }

  const db = getAdminDb();
  await db.doc("appConfig/public").set(
    {
      ...parsed.data,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: authRes.actor.uid
    },
    { merge: true }
  );
  invalidateMaintenanceCache();
  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "platforms.update",
    entity: "appConfig/public",
    after: parsed.data
  });

  return NextResponse.json({ ok: true });
}
