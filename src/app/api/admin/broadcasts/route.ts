import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { BroadcastCreateSchema } from "@/lib/schemas/admin";
import { getPublicAppConfig } from "@/services/maintenance";
import { publishBroadcastById } from "@/services/notifications";
import { writeAdminAudit } from "@/services/audit";
import { sanitizePlainText, toIsoStringSafe, validateAllowedDownloadUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  const db = getAdminDb();
  let snap;
  try {
    snap = await db.collection("broadcasts").orderBy("createdAt", "desc").limit(100).get();
  } catch {
    snap = await db.collection("broadcasts").limit(100).get();
  }

  const broadcasts = snap.docs.map((d) => {
    const data = d.data();
    return {
      id: d.id,
      title: String(data.title || ""),
      message: String(data.message || ""),
      type: String(data.type || "announcement"),
      version: String(data.version || ""),
      channel: String(data.channel || ""),
      downloadUrl: String(data.downloadUrl || ""),
      releaseNotes: String(data.releaseNotes || ""),
      link: String(data.link || ""),
      audience: String(data.audience || "all_active_users"),
      status: String(data.status || "draft"),
      targetCount: Number(data.targetCount || 0),
      inboxCount: Number(data.inboxCount || 0),
      fcmAccepted: Number(data.fcmAccepted || 0),
      fcmFailed: Number(data.fcmFailed || 0),
      invalidTokensRemoved: Number(data.invalidTokensRemoved || 0),
      scheduledFor: toIsoStringSafe(data.scheduledFor),
      createdAt: toIsoStringSafe(data.createdAt),
      publishedAt: toIsoStringSafe(data.publishedAt),
      cancelledAt: toIsoStringSafe(data.cancelledAt)
    };
  });

  return NextResponse.json({ broadcasts });
}

export async function POST(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required.", 503);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = BroadcastCreateSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid broadcast payload.", 422);
  }

  if (parsed.data.scheduledFor) {
    const scheduledMs = Date.parse(parsed.data.scheduledFor);
    if (!Number.isFinite(scheduledMs) || scheduledMs <= Date.now() + 30_000) {
      return jsonError("INVALID_SCHEDULE_TIME", "Scheduled time must be in the future.", 422);
    }
  }

  const cfg = await getPublicAppConfig();
  const urlCheck = validateAllowedDownloadUrl(parsed.data.downloadUrl || "", cfg.allowedDownloadHosts);
  if (!urlCheck.valid) {
    return jsonError("INVALID_DOWNLOAD_URL", urlCheck.reason || "Download host is not allowlisted.", 422);
  }

  const db = getAdminDb();
  const data = parsed.data;
  const docId = data.idempotencyKey ? `bcast_${data.idempotencyKey}` : db.collection("broadcasts").doc().id;
  const ref = db.collection("broadcasts").doc(docId);

  const existing = await ref.get();
  if (existing.exists && data.idempotencyKey) {
    return NextResponse.json({
      ok: true,
      id: docId,
      duplicate: true,
      status: existing.data()?.status || "draft"
    });
  }

  const initialStatus = data.scheduledFor ? "scheduled" : "draft";
  await ref.set({
    title: sanitizePlainText(data.title, 120),
    message: sanitizePlainText(data.message, 2000),
    type: data.type,
    version: sanitizePlainText(data.version, 40),
    channel: data.channel || "",
    downloadUrl: urlCheck.url,
    releaseNotes: sanitizePlainText(data.releaseNotes, 2000),
    link: sanitizePlainText(data.link, 500),
    audience: data.audience,
    scheduledFor: data.scheduledFor || null,
    status: initialStatus,
    createdBy: authRes.actor.uid,
    createdByEmail: authRes.actor.email,
    targetCount: 0,
    inboxCount: 0,
    fcmAccepted: 0,
    fcmFailed: 0,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp()
  });

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "broadcast.create",
    entity: docId,
    after: { title: data.title, type: data.type, status: initialStatus }
  });

  if (data.publishImmediately && !data.scheduledFor) {
    try {
      const pubRes = await publishBroadcastById(
        db,
        getAdminMessaging(),
        docId,
        { uid: authRes.actor.uid, email: authRes.actor.email },
        cfg.allowedDownloadHosts
      );
      return NextResponse.json(pubRes);
    } catch (err) {
      return jsonError(
        "PUBLISH_ERROR",
        err instanceof Error ? err.message : "Failed to publish broadcast.",
        422
      );
    }
  }

  return NextResponse.json({ ok: true, id: docId, status: initialStatus });
}
