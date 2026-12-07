import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestCreateDoc, fsRestDeleteDoc, fsRestListCollection, fsRestPatchDoc } from "@/lib/firebase/firestore-rest";
import { fetchHomeCatalogue } from "@/lib/api/catalogue";
import { CatalogueOverrideInputSchema } from "@/lib/schemas/admin";
import type { HomeResponse } from "@/lib/schemas/catalogue";
import { dedupeByLink } from "@/lib/schemas/catalogue";
import { writeAdminAudit, writeAdminAuditViaRest, writeVipAudit } from "@/services/audit";
import { hashString } from "@/lib/utils";

export const dynamic = "force-dynamic";

const CustomTitleSchema = z.object({
  title: z.string().trim().min(1).max(200),
  link: z.string().trim().url().max(1000),
  poster: z.string().trim().max(1000).optional().default(""),
  backdrop: z.string().trim().max(1000).optional().default(""),
  type: z.string().trim().max(40).default("movie"),
  quality: z.string().trim().max(60).optional().default("1080p"),
  language: z.string().trim().max(80).optional().default(""),
  rating: z.string().trim().max(20).optional().default(""),
  releaseYear: z.string().trim().max(12).optional().default(""),
  synopsis: z.string().trim().max(3000).optional().default(""),
  genres: z.array(z.string().trim()).optional().default([]),
  featured: z.boolean().optional().default(false),
  pinned: z.boolean().optional().default(false),
  published: z.boolean().optional().default(true),
  accessLevel: z.enum(["free", "vip_only"]).optional().default("free")
});

const BulkActionSchema = z.object({
  links: z.array(z.string().url()).min(1).max(200),
  action: z.enum(["feature", "unfeature", "hide", "unhide", "vip_only", "free", "clear"])
});

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;

  const res = await fetchHomeCatalogue(null, false).catch(() => null);
  const home = res?.data as HomeResponse | null;
  const sourceItems = home ? dedupeByLink(home.sections.flatMap((s) => s.items)) : [];

  const overrides: Record<string, Record<string, unknown>> = {};
  const entitlements: Record<string, Record<string, unknown>> = {};
  const customItems: Array<Record<string, unknown>> = [];

  if (isFirebaseAdminConfigured()) {
    const db = getAdminDb();
    const [ovSnap, entSnap, customSnap] = await Promise.all([
      db.collection("catalogueOverrides").limit(500).get(),
      db.collection("contentEntitlements").limit(500).get(),
      db.collection("customCatalogue").limit(300).get()
    ]);
    ovSnap.forEach((d) => {
      const data = d.data();
      overrides[String(data.contentUrl || d.id)] = { id: d.id, ...data };
    });
    entSnap.forEach((d) => {
      const data = d.data();
      entitlements[String(data.contentUrl || d.id)] = { id: d.id, ...data };
    });
    customSnap.forEach((d) => {
      customItems.push({ id: d.id, ...d.data() });
    });
  } else if (authRes.actor.bearerToken) {
    const token = authRes.actor.bearerToken;
    const [ovDocs, entDocs, customDocs] = await Promise.all([
      fsRestListCollection("catalogueOverrides", token, 300).catch(() => []),
      fsRestListCollection("contentEntitlements", token, 300).catch(() => []),
      fsRestListCollection("customCatalogue", token, 300).catch(() => [])
    ]);
    ovDocs.forEach((d) => {
      overrides[String(d.data.contentUrl || d.id)] = { id: d.id, ...d.data };
    });
    entDocs.forEach((d) => {
      entitlements[String(d.data.contentUrl || d.id)] = { id: d.id, ...d.data };
    });
    customDocs.forEach((d) => {
      customItems.push({ id: d.id, ...d.data });
    });
  }

  return NextResponse.json({
    items: sourceItems,
    customItems,
    overrides,
    entitlements
  });
}

export async function POST(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
    }
    const parsed = CustomTitleSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid title payload.", 422);
    }
    const id = hashString(parsed.data.link);
    const nowIso = new Date().toISOString();
    const token = authRes.actor.bearerToken;
    await fsRestPatchDoc(
      `customCatalogue/${id}`,
      { ...parsed.data, id, createdAt: nowIso, updatedAt: nowIso, updatedBy: authRes.actor.uid },
      token
    ).catch(async () => {
      await fsRestCreateDoc(
        "customCatalogue",
        { ...parsed.data, id, createdAt: nowIso, updatedAt: nowIso, updatedBy: authRes.actor.uid },
        token,
        id
      );
    });
    await fsRestPatchDoc(
      `contentEntitlements/${id}`,
      {
        contentId: id,
        contentUrl: parsed.data.link,
        contentType: parsed.data.type === "series" ? "series" : "movie",
        accessLevel: parsed.data.accessLevel,
        updatedAt: nowIso,
        updatedBy: authRes.actor.uid
      },
      token
    ).catch(async () => {
      await fsRestCreateDoc(
        "contentEntitlements",
        {
          contentId: id,
          contentUrl: parsed.data.link,
          contentType: parsed.data.type === "series" ? "series" : "movie",
          accessLevel: parsed.data.accessLevel,
          updatedAt: nowIso,
          updatedBy: authRes.actor.uid
        },
        token,
        id
      );
    });
    await writeAdminAuditViaRest(token, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "catalogue.create",
      entity: parsed.data.link,
      after: parsed.data
    });
    return NextResponse.json({ ok: true, id });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  // Handle bulk import array
  if (Array.isArray((body as { importItems?: unknown[] })?.importItems)) {
    const list = (body as { importItems: unknown[] }).importItems.slice(0, 100);
    const db = getAdminDb();
    const batch = db.batch();
    let count = 0;
    for (const raw of list) {
      const parsed = CustomTitleSchema.safeParse(raw);
      if (!parsed.success) continue;
      const id = hashString(parsed.data.link);
      batch.set(
        db.collection("customCatalogue").doc(id),
        {
          ...parsed.data,
          id,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: authRes.actor.uid,
          createdAt: FieldValue.serverTimestamp()
        },
        { merge: true }
      );
      batch.set(
        db.collection("contentEntitlements").doc(id),
        {
          contentId: id,
          contentUrl: parsed.data.link,
          contentType: parsed.data.type === "series" ? "series" : "movie",
          accessLevel: parsed.data.accessLevel,
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: authRes.actor.uid
        },
        { merge: true }
      );
      count++;
    }
    await batch.commit();
    await writeAdminAudit(db, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "catalogue.import",
      entity: `${count} titles`,
      after: { count }
    });
    return NextResponse.json({ ok: true, imported: count });
  }

  const parsed = CustomTitleSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid title payload.", 422);
  }

  const db = getAdminDb();
  const id = hashString(parsed.data.link);
  await db
    .collection("customCatalogue")
    .doc(id)
    .set(
      {
        ...parsed.data,
        id,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: authRes.actor.uid
      },
      { merge: true }
    );
  await db
    .collection("contentEntitlements")
    .doc(id)
    .set(
      {
        contentId: id,
        contentUrl: parsed.data.link,
        contentType: parsed.data.type === "series" ? "series" : "movie",
        accessLevel: parsed.data.accessLevel,
        updatedAt: FieldValue.serverTimestamp(),
        updatedBy: authRes.actor.uid
      },
      { merge: true }
    );

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "catalogue.create",
    entity: parsed.data.link,
    after: parsed.data
  });

  return NextResponse.json({ ok: true, id });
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

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    const token = authRes.actor.bearerToken;
    const nowIso = new Date().toISOString();
    if (body && typeof body === "object" && "action" in body && "links" in body) {
      const bulkParsed = BulkActionSchema.safeParse(body);
      if (!bulkParsed.success) {
        return jsonError("VALIDATION_ERROR", "Invalid bulk action payload.", 422);
      }
      const { links, action } = bulkParsed.data;
      for (const link of links) {
        const id = hashString(link);
        if (action === "clear") {
          await Promise.all([
            fsRestDeleteDoc(`catalogueOverrides/${id}`, token).catch(() => {}),
            fsRestDeleteDoc(`contentEntitlements/${id}`, token).catch(() => {})
          ]);
        } else if (action === "vip_only" || action === "free") {
          await fsRestPatchDoc(`catalogueOverrides/${id}`, { contentUrl: link, accessLevel: action, updatedAt: nowIso, updatedBy: authRes.actor.uid }, token).catch(async () => {
            await fsRestCreateDoc("catalogueOverrides", { contentUrl: link, accessLevel: action, updatedAt: nowIso, updatedBy: authRes.actor.uid }, token, id);
          });
          await fsRestPatchDoc(`contentEntitlements/${id}`, { contentId: id, contentUrl: link, accessLevel: action, updatedAt: nowIso, updatedBy: authRes.actor.uid }, token).catch(async () => {
            await fsRestCreateDoc("contentEntitlements", { contentId: id, contentUrl: link, accessLevel: action, updatedAt: nowIso, updatedBy: authRes.actor.uid }, token, id);
          });
        } else {
          const patch =
            action === "feature" ? { featured: true } : action === "unfeature" ? { featured: false } : action === "hide" ? { hidden: true } : { hidden: false };
          await fsRestPatchDoc(`catalogueOverrides/${id}`, { contentUrl: link, ...patch, updatedAt: nowIso, updatedBy: authRes.actor.uid }, token).catch(async () => {
            await fsRestCreateDoc("catalogueOverrides", { contentUrl: link, ...patch, updatedAt: nowIso, updatedBy: authRes.actor.uid }, token, id);
          });
        }
      }
      await writeAdminAuditViaRest(token, {
        actorUid: authRes.actor.uid,
        actorEmail: authRes.actor.email,
        action: `catalogue.bulk.${action}`,
        entity: `${links.length} titles`,
        after: { action, count: links.length }
      });
      return NextResponse.json({ ok: true, count: links.length });
    }

    const parsed = CatalogueOverrideInputSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid override payload.", 422);
    }
    const id = hashString(parsed.data.contentUrl);
    await fsRestPatchDoc(`catalogueOverrides/${id}`, { ...parsed.data, updatedAt: nowIso, updatedBy: authRes.actor.uid }, token).catch(async () => {
      await fsRestCreateDoc("catalogueOverrides", { ...parsed.data, updatedAt: nowIso, updatedBy: authRes.actor.uid }, token, id);
    });
    if (parsed.data.accessLevel || parsed.data.vipSeasonNumbers || parsed.data.vipEpisodeIds) {
      await fsRestPatchDoc(
        `contentEntitlements/${id}`,
        {
          contentId: id,
          contentUrl: parsed.data.contentUrl,
          contentType: parsed.data.type === "series" ? "series" : "movie",
          accessLevel: parsed.data.accessLevel || "free",
          vipSeasonNumbers: parsed.data.vipSeasonNumbers || [],
          vipEpisodeIds: parsed.data.vipEpisodeIds || [],
          updatedAt: nowIso,
          updatedBy: authRes.actor.uid
        },
        token
      ).catch(async () => {
        await fsRestCreateDoc(
          "contentEntitlements",
          {
            contentId: id,
            contentUrl: parsed.data.contentUrl,
            contentType: parsed.data.type === "series" ? "series" : "movie",
            accessLevel: parsed.data.accessLevel || "free",
            vipSeasonNumbers: parsed.data.vipSeasonNumbers || [],
            vipEpisodeIds: parsed.data.vipEpisodeIds || [],
            updatedAt: nowIso,
            updatedBy: authRes.actor.uid
          },
          token,
          id
        );
      });
    }
    await writeAdminAuditViaRest(token, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "catalogue.override",
      entity: parsed.data.contentUrl,
      after: parsed.data
    });
    return NextResponse.json({ ok: true, id });
  }

  const db = getAdminDb();

  if (body && typeof body === "object" && "action" in body && "links" in body) {
    const bulkParsed = BulkActionSchema.safeParse(body);
    if (!bulkParsed.success) {
      return jsonError("VALIDATION_ERROR", "Invalid bulk action payload.", 422);
    }
    const { links, action } = bulkParsed.data;
    const batch = db.batch();

    for (const link of links) {
      const id = hashString(link);
      const ovRef = db.collection("catalogueOverrides").doc(id);
      const entRef = db.collection("contentEntitlements").doc(id);

      if (action === "clear") {
        batch.delete(ovRef);
        batch.delete(entRef);
      } else if (action === "vip_only" || action === "free") {
        batch.set(ovRef, { contentUrl: link, accessLevel: action, updatedAt: FieldValue.serverTimestamp(), updatedBy: authRes.actor.uid }, { merge: true });
        batch.set(entRef, { contentId: id, contentUrl: link, accessLevel: action, updatedAt: FieldValue.serverTimestamp(), updatedBy: authRes.actor.uid }, { merge: true });
      } else {
        const patch =
          action === "feature"
            ? { featured: true }
            : action === "unfeature"
              ? { featured: false }
              : action === "hide"
                ? { hidden: true }
                : { hidden: false };
        batch.set(ovRef, { contentUrl: link, ...patch, updatedAt: FieldValue.serverTimestamp(), updatedBy: authRes.actor.uid }, { merge: true });
      }
    }

    await batch.commit();
    await writeAdminAudit(db, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: `catalogue.bulk.${action}`,
      entity: `${links.length} titles`,
      after: { action, count: links.length }
    });
    if (action === "vip_only" || action === "free") {
      await writeVipAudit(db, {
        actorUid: authRes.actor.uid,
        actorEmail: authRes.actor.email,
        action: `vip.content.bulk_${action}`,
        entity: `${links.length} titles`,
        after: { accessLevel: action, links }
      });
    }
    return NextResponse.json({ ok: true, count: links.length });
  }

  const parsed = CatalogueOverrideInputSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid override payload.", 422);
  }

  const id = hashString(parsed.data.contentUrl);
  const ovRef = db.collection("catalogueOverrides").doc(id);
  const beforeSnap = await ovRef.get();
  const before = beforeSnap.exists ? beforeSnap.data() : null;

  await ovRef.set(
    {
      ...parsed.data,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: authRes.actor.uid
    },
    { merge: true }
  );

  if (parsed.data.accessLevel || parsed.data.vipSeasonNumbers || parsed.data.vipEpisodeIds) {
    await db
      .collection("contentEntitlements")
      .doc(id)
      .set(
        {
          contentId: id,
          contentUrl: parsed.data.contentUrl,
          contentType: parsed.data.type === "series" ? "series" : "movie",
          accessLevel: parsed.data.accessLevel || before?.accessLevel || "free",
          vipSeasonNumbers: parsed.data.vipSeasonNumbers || before?.vipSeasonNumbers || [],
          vipEpisodeIds: parsed.data.vipEpisodeIds || before?.vipEpisodeIds || [],
          updatedAt: FieldValue.serverTimestamp(),
          updatedBy: authRes.actor.uid
        },
        { merge: true }
      );
    await writeVipAudit(db, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "vip.content.entitlement",
      entity: parsed.data.contentUrl,
      before: { accessLevel: before?.accessLevel || "free" },
      after: {
        accessLevel: parsed.data.accessLevel || before?.accessLevel || "free",
        vipSeasonNumbers: parsed.data.vipSeasonNumbers || [],
        vipEpisodeIds: parsed.data.vipEpisodeIds || []
      }
    });
  }

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "catalogue.override",
    entity: parsed.data.contentUrl,
    before,
    after: parsed.data
  });

  return NextResponse.json({ ok: true, id });
}

export async function DELETE(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  const { searchParams } = new URL(request.url);
  const url = searchParams.get("url") || "";
  if (!url) return jsonError("VALIDATION_ERROR", "url query parameter is required.", 422);
  const id = hashString(url);

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    const token = authRes.actor.bearerToken;
    await Promise.all([
      fsRestDeleteDoc(`customCatalogue/${id}`, token).catch(() => {}),
      fsRestDeleteDoc(`catalogueOverrides/${id}`, token).catch(() => {}),
      fsRestDeleteDoc(`contentEntitlements/${id}`, token).catch(() => {})
    ]);
    await writeAdminAuditViaRest(token, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "catalogue.delete",
      entity: url
    });
    return NextResponse.json({ ok: true });
  }

  const db = getAdminDb();
  await Promise.all([
    db.collection("customCatalogue").doc(id).delete().catch(() => {}),
    db.collection("catalogueOverrides").doc(id).delete().catch(() => {}),
    db.collection("contentEntitlements").doc(id).delete().catch(() => {})
  ]);
  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "catalogue.delete",
    entity: url
  });
  return NextResponse.json({ ok: true });
}
