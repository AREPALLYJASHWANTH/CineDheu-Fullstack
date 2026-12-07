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

const SectionsPatchSchema = z.object({
  hiddenSections: z.array(z.string()).optional(),
  sectionOrder: z.array(z.string()).optional(),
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
  const hidden = new Set(cfg.hiddenSections);
  const vipSet = new Set(cfg.vipCategories.map((c) => c.toLowerCase()));
  const order = cfg.sectionOrder;

  const sections = (home?.sections || [])
    .map((s) => ({
      id: s.id,
      title: s.title,
      count: s.items.length,
      visible: !hidden.has(s.id),
      vipOnly: vipSet.has(s.id.toLowerCase()) || vipSet.has(s.title.toLowerCase())
    }))
    .sort((a, b) => {
      const ai = order.indexOf(a.id);
      const bi = order.indexOf(b.id);
      return (ai < 0 ? 9999 : ai) - (bi < 0 ? 9999 : bi);
    });

  return NextResponse.json({ sections, vipCategories: cfg.vipCategories });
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

  const parsed = SectionsPatchSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Invalid sections payload.", 422);
  }

  const cfg = await getPublicAppConfig();
  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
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
      action: "sections.update",
      entity: "appConfig/public",
      before: { hiddenSections: cfg.hiddenSections, sectionOrder: cfg.sectionOrder },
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
    action: "sections.update",
    entity: "appConfig/public",
    before: { hiddenSections: cfg.hiddenSections, sectionOrder: cfg.sectionOrder },
    after: parsed.data
  });

  return NextResponse.json({ ok: true });
}
