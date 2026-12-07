import { NextResponse, type NextRequest } from "next/server";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") === "vip" ? "vipAudit" : "adminAudit";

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
