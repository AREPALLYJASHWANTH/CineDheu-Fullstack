import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestCreateDoc, fsRestPatchDoc } from "@/lib/firebase/firestore-rest";
import { fetchHomeCatalogue } from "@/lib/api/catalogue";
import { getPublicAppConfig, invalidateMaintenanceCache } from "@/services/maintenance";
import type { HomeResponse } from "@/lib/schemas/catalogue";
import { writeAdminAudit, writeAdminAuditViaRest } from "@/services/audit";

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
    getPublicAppConfig()
  ]);
  const home = homeRes?.data as HomeResponse | null;
  const vipSet = new Set(cfg.vipCategories.map((c) => c.toLowerCase()));
  const sortWith = <T>(list: T[], order: string[], keyFn: (x: T) => string) =>
    [...list].sort((a, b) => {
      const ai = order.indexOf(keyFn(a));
      const bi = order.indexOf(keyFn(b));
      return (ai < 0 ? 9999 : ai) - (bi < 0 ? 9999 : bi);
    });

  return NextResponse.json({
    ott: sortWith(home?.ottPlatforms || [], cfg.ottOrder, (x) => x.slug).map((p) => ({
      ...p,
      visible: !cfg.hiddenOtt.includes(p.slug),
      vipOnly: vipSet.has(p.slug.toLowerCase()) || vipSet.has(p.name.toLowerCase())
    })),
    genres: sortWith(home?.genres || [], cfg.genreOrder, (x) => x.name).map((g) => ({
      ...g,
      visible: !cfg.hiddenGenres.includes(g.name),
      vipOnly: vipSet.has(g.name.toLowerCase())
    })),
    languages: sortWith(home?.languages || [], cfg.languageOrder, (x) => x.name).map((l) => ({
      ...l,
      visible: !cfg.hiddenLanguages.includes(l.name),
      vipOnly: vipSet.has(l.name.toLowerCase())
    })),
    vipCategories: cfg.vipCategories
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
    const cfg = await getPublicAppConfig();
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
