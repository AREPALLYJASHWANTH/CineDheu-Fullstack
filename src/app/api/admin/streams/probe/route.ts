import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { writeAdminAudit } from "@/services/audit";
import { hashString, normalizeUrl } from "@/lib/utils";

const ProbeSchema = z.object({
  streamUrl: z.string().trim().url().max(2000)
});

const StreamOverrideSchema = z.object({
  contentUrl: z.string().trim().url().max(1000),
  disabledServers: z.array(z.string().trim()).max(50).optional()
});

export async function POST(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = ProbeSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Valid HTTPS streamUrl is required.", 422);
  }

  const streamUrl = normalizeUrl(parsed.data.streamUrl);
  if (!streamUrl) {
    return jsonError("VALIDATION_ERROR", "Stream URL must use HTTPS.", 422);
  }

  const started = Date.now();
  try {
    const res = await fetch(streamUrl, {
      method: "GET",
      headers: { Range: "bytes=0-1023" },
      signal: AbortSignal.timeout(10000),
      redirect: "follow"
    });
    const latencyMs = Date.now() - started;
    const contentType = res.headers.get("content-type") || "";
    const contentLength = res.headers.get("content-length") || null;
    const acceptRanges = res.headers.get("accept-ranges") || null;
    let preview = "";
    if (contentType.includes("mpegurl") || streamUrl.includes(".m3u8")) {
      preview = (await res.text()).slice(0, 300);
    } else {
      await res.body?.cancel().catch(() => {});
    }

    return NextResponse.json({
      ok: res.ok || res.status === 206,
      status: res.status,
      latencyMs,
      contentType,
      contentLength,
      acceptRanges,
      isHlsManifest: preview.includes("#EXTM3U"),
      finalUrl: res.url
    });
  } catch (err) {
    return NextResponse.json({
      ok: false,
      status: 0,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : "Stream probe failed"
    });
  }
}

export async function PATCH(request: NextRequest) {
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

  const parsed = StreamOverrideSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Invalid stream override payload.", 422);
  }

  const id = hashString(parsed.data.contentUrl);
  const db = getAdminDb();
  await db.collection("streamOverrides").doc(id).set(
    {
      contentUrl: parsed.data.contentUrl,
      disabledServers: parsed.data.disabledServers || [],
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: authRes.actor.uid
    },
    { merge: true }
  );
  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: "streams.override",
    entity: parsed.data.contentUrl,
    after: parsed.data
  });

  return NextResponse.json({ ok: true });
}
