import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestListCollection } from "@/lib/firebase/firestore-rest";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") === "vip" ? "vipAudit" : "adminAudit";

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
    }
    const docs = await fsRestListCollection(scope, authRes.actor.bearerToken, 250).catch(() => []);
    const logs = docs
      .map((d) => ({
        id: d.id,
        actorUid: String(d.data.actorUid || ""),
        actorEmail: String(d.data.actorEmail || ""),
        targetUid: String(d.data.targetUid || ""),
        action: String(d.data.action || ""),
        entity: String(d.data.entity || ""),
        before: d.data.before ?? null,
        after: d.data.after ?? null,
        createdAt: toIsoStringSafe(d.data.createdAt)
      }))
      .sort((a, b) => (Date.parse(b.createdAt || "0") || 0) - (Date.parse(a.createdAt || "0") || 0));
    return NextResponse.json({ scope, logs });
  }

  const db = getAdminDb();
  let snap;
  try {
    snap = await db.collection(scope).orderBy("createdAt", "desc").limit(250).get();
  } catch {
    snap = await db.collection(scope).limit(250).get();
  }

  const logs = snap.docs.map((d) => {
    const a = d.data();
    return {
      id: d.id,
      actorUid: String(a.actorUid || ""),
      actorEmail: String(a.actorEmail || ""),
      targetUid: String(a.targetUid || ""),
      action: String(a.action || ""),
      entity: String(a.entity || ""),
      before: a.before ?? null,
      after: a.after ?? null,
      createdAt: toIsoStringSafe(a.createdAt)
    };
  });

  return NextResponse.json({ scope, logs });
}
