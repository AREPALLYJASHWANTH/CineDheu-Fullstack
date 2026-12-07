import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestCreateDoc, fsRestDeleteDoc, fsRestListCollection, fsRestPatchDoc } from "@/lib/firebase/firestore-rest";
import { AI_KNOWLEDGE_CATEGORIES } from "@/lib/constants";
import { AiKnowledgeInputSchema } from "@/lib/schemas/admin";
import { writeAdminAudit, writeAdminAuditViaRest } from "@/services/audit";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;

  if (!isFirebaseAdminConfigured()) {
    const entries = authRes.actor.bearerToken
      ? (await fsRestListCollection("aiKnowledge", authRes.actor.bearerToken, 300).catch(() => [])).map((d) => ({
          id: d.id,
          category: String(d.data.category || "app_overview"),
          question: String(d.data.question || ""),
          answer: String(d.data.answer || ""),
          keywordsEn: Array.isArray(d.data.keywordsEn) ? d.data.keywordsEn.map(String) : [],
          keywordsBn: Array.isArray(d.data.keywordsBn) ? d.data.keywordsBn.map(String) : [],
          active: d.data.active !== false,
          createdAt: toIsoStringSafe(d.data.createdAt),
          updatedAt: toIsoStringSafe(d.data.updatedAt)
        }))
      : [];
    return NextResponse.json({
      categories: AI_KNOWLEDGE_CATEGORIES,
      entries,
      stats: { totalChats: 0, enChats: 0, bnChats: 0 },
      firebaseAdminConfigured: false
    });
  }

  const db = getAdminDb();
  const [snap, statsSnap] = await Promise.all([
    db.collection("aiKnowledge").orderBy("updatedAt", "desc").limit(300).get().catch(() => db.collection("aiKnowledge").limit(300).get()),
    db.collection("aiStats").doc("daily").get().catch(() => null)
  ]);

  const entries = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      category: String(data.category || "app_overview"),
      question: String(data.question || ""),
      answer: String(data.answer || ""),
      keywordsEn: Array.isArray(data.keywordsEn) ? data.keywordsEn.map(String) : [],
      keywordsBn: Array.isArray(data.keywordsBn) ? data.keywordsBn.map(String) : [],
      active: data.active !== false,
      createdAt: toIsoStringSafe(data.createdAt),
      updatedAt: toIsoStringSafe(data.updatedAt)
    };
  });

  const stats = statsSnap?.exists ? statsSnap.data() : { totalChats: 0, enChats: 0, bnChats: 0 };
  return NextResponse.json({
    categories: AI_KNOWLEDGE_CATEGORIES,
    entries,
    stats,
    firebaseAdminConfigured: true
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
    const parsed = AiKnowledgeInputSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid AI entry.", 422);
    }
    const nowIso = new Date().toISOString();
    const id = await fsRestCreateDoc(
      "aiKnowledge",
      { ...parsed.data, createdAt: nowIso, updatedAt: nowIso },
      authRes.actor.bearerToken
    );
    await writeAdminAuditViaRest(authRes.actor.bearerToken, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "ai.create",
      entity: id,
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

  const db = getAdminDb();

  if (body && typeof body === "object" && Array.isArray((body as { importEntries?: unknown[] }).importEntries)) {
    const items = (body as { importEntries: unknown[] }).importEntries.slice(0, 200);
    const batch = db.batch();
    let count = 0;
    for (const item of items) {
      const parsed = AiKnowledgeInputSchema.safeParse(item);
      if (!parsed.success) continue;
      const ref = db.collection("aiKnowledge").doc();
      batch.set(ref, {
        ...parsed.data,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp()
      });
      count++;
    }
    await batch.commit();
    await writeAdminAudit(db, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "ai.import",
      entity: `${count} entries`,
      after: { count }
    });
    return NextResponse.json({ ok: true, imported: count });
  }

  const parsed = AiKnowledgeInputSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid AI entry.", 422);
  }

  const ref = await db.collection("aiKnowledge").add({
    ...parsed.data,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "ai.create",
    entity: ref.id,
    after: parsed.data
  });

  return NextResponse.json({ ok: true, id: ref.id });
}

export async function PATCH(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    let body: Record<string, unknown>;
    try {
      body = (await request.json()) as Record<string, unknown>;
    } catch {
      return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
    }
    const id = String(body.id || "").trim();
    if (!id) return jsonError("VALIDATION_ERROR", "Entry id is required.", 422);
    const parsed = AiKnowledgeInputSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid AI entry.", 422);
    }
    await fsRestPatchDoc(
      `aiKnowledge/${id}`,
      { ...parsed.data, updatedAt: new Date().toISOString() },
      authRes.actor.bearerToken
    );
    await writeAdminAuditViaRest(authRes.actor.bearerToken, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "ai.update",
      entity: id,
      after: parsed.data
    });
    return NextResponse.json({ ok: true, id });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const id = String(body.id || "").trim();
  if (!id) return jsonError("VALIDATION_ERROR", "Entry id is required.", 422);

  const parsed = AiKnowledgeInputSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid AI entry.", 422);
  }

  const db = getAdminDb();
  const ref = db.collection("aiKnowledge").doc(id);
  const before = (await ref.get()).data() || null;

  await ref.set(
    {
      ...parsed.data,
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "ai.update",
    entity: id,
    before,
    after: parsed.data
  });

  return NextResponse.json({ ok: true, id });
}

export async function DELETE(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  const { searchParams } = new URL(request.url);
  const id = (searchParams.get("id") || "").trim();
  if (!id) return jsonError("VALIDATION_ERROR", "Entry id is required.", 422);

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    await fsRestDeleteDoc(`aiKnowledge/${id}`, authRes.actor.bearerToken);
    await writeAdminAuditViaRest(authRes.actor.bearerToken, {
      actorUid: authRes.actor.uid,
      actorEmail: authRes.actor.email,
      action: "ai.delete",
      entity: id
    });
    return NextResponse.json({ ok: true });
  }

  const db = getAdminDb();
  const ref = db.collection("aiKnowledge").doc(id);
  const before = (await ref.get()).data() || null;
  await ref.delete();

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "ai.delete",
    entity: id,
    before
  });

  return NextResponse.json({ ok: true });
}
