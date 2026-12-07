import { NextResponse, type NextRequest } from "next/server";
import { requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fsRestListCollection } from "@/lib/firebase/firestore-rest";
import { toIsoStringSafe } from "@/lib/utils";
import { auditLogsToCsv, auditLogsToJson, type AuditLogEntry } from "@/lib/audit-export";

export const dynamic = "force-dynamic";

const EXPORT_LIMIT = 5000;

function mapAuditDocument(id: string, data: Record<string, unknown>): AuditLogEntry {
  return {
    id,
    actorUid: String(data.actorUid || ""),
    actorEmail: String(data.actorEmail || ""),
    targetUid: String(data.targetUid || ""),
    action: String(data.action || ""),
    entity: String(data.entity || ""),
    before: data.before ?? null,
    after: data.after ?? null,
    createdAt: toIsoStringSafe(data.createdAt)
  };
}

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;

  const { searchParams } = new URL(request.url);
  const scope = searchParams.get("scope") === "vip" ? "vipAudit" : "adminAudit";
  const requestedFormat = searchParams.get("format");
  const format = requestedFormat === "json" ? "json" : requestedFormat === "csv" ? "csv" : null;
  if (!format) {
    return NextResponse.json(
      { error: { code: "INVALID_FORMAT", message: "Choose format=csv or format=json." } },
      { status: 422 }
    );
  }

  let logs: AuditLogEntry[] = [];

  if (!isFirebaseAdminConfigured()) {
    if (!authRes.actor.bearerToken) {
      return NextResponse.json(
        { error: { code: "FIREBASE_ADMIN_NOT_CONFIGURED", message: "Firebase Admin SDK is required." } },
        { status: 503 }
      );
    }
    const docs = await fsRestListCollection(scope, authRes.actor.bearerToken, EXPORT_LIMIT).catch(() => []);
    logs = docs.map((doc) => mapAuditDocument(doc.id, doc.data));
  } else {
    const db = getAdminDb();
    let snap;
    try {
      snap = await db.collection(scope).orderBy("createdAt", "desc").limit(EXPORT_LIMIT).get();
    } catch {
      snap = await db.collection(scope).limit(EXPORT_LIMIT).get();
    }
    logs = snap.docs.map((doc) => mapAuditDocument(doc.id, doc.data()));
  }

  logs.sort((a, b) => (Date.parse(b.createdAt || "0") || 0) - (Date.parse(a.createdAt || "0") || 0));

  const exportedAt = new Date().toISOString();
  const body = format === "json" ? auditLogsToJson(scope, logs, exportedAt) : auditLogsToCsv(logs);
  const extension = format;
  const filename = `novafilm-${scope}-${exportedAt.slice(0, 10)}.${extension}`;

  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": format === "json" ? "application/json; charset=utf-8" : "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store"
    }
  });
}
