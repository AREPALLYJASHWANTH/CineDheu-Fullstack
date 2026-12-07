import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { checkRateLimit, getClientIp, jsonError, requireUser, resolveActorFromRequest } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { StreamReportInputSchema, UserRequestInputSchema } from "@/lib/schemas/admin";
import { enforceCatalogueAccessGate } from "@/services/maintenance";
import { sanitizePlainText, toIsoStringSafe } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const authRes = await requireUser(request);
  if (authRes.error) return authRes.error;
  if (!isFirebaseAdminConfigured()) {
    return NextResponse.json({ requests: [], firebaseAdminConfigured: false });
  }

  const db = getAdminDb();
  const snap = await db
    .collection("contentRequests")
    .where("uid", "==", authRes.actor.uid)
    .limit(50)
    .get()
    .catch(() => null);

  const requests = (snap?.docs || [])
    .map((d) => {
      const data = d.data();
      return {
        id: d.id,
        title: String(data.title || ""),
        mediaType: String(data.mediaType || "movie"),
        language: String(data.language || ""),
        status: String(data.status || "pending"),
        adminNote: String(data.adminNote || ""),
        createdAt: toIsoStringSafe(data.createdAt)
      };
    })
    .sort((a, b) => Date.parse(b.createdAt || "") - Date.parse(a.createdAt || ""));

  return NextResponse.json({ requests });
}

export async function POST(request: NextRequest) {
  const gate = await enforceCatalogueAccessGate(request);
  if (gate) return gate;

  const ip = getClientIp(request);
  const rl = checkRateLimit(`feedback:${ip}`, 12, 60_000);
  if (!rl.allowed) {
    return jsonError("RATE_LIMITED", "Too many requests. Please wait a minute before submitting again.", 429);
  }

  if (!isFirebaseAdminConfigured()) {
    return jsonError(
      "FIREBASE_ADMIN_NOT_CONFIGURED",
      "Submitting requests and stream reports requires server Firestore configuration.",
      503
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const kind = (body as { kind?: unknown })?.kind;
  const { actor } = await resolveActorFromRequest(request);
  const db = getAdminDb();

  if (kind === "request") {
    const parsed = UserRequestInputSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid request payload.", 422);
    }
    const ref = db.collection("contentRequests").doc();
    await ref.set({
      id: ref.id,
      title: sanitizePlainText(parsed.data.title, 160),
      mediaType: parsed.data.mediaType,
      language: sanitizePlainText(parsed.data.language, 60),
      notes: sanitizePlainText(parsed.data.notes, 500),
      uid: actor?.uid || "",
      email: actor?.email || "",
      status: "pending",
      adminNote: "",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    return NextResponse.json({ ok: true, id: ref.id });
  }

  if (kind === "report") {
    const parsed = StreamReportInputSchema.safeParse(body);
    if (!parsed.success) {
      return jsonError("VALIDATION_ERROR", parsed.error.issues[0]?.message || "Invalid report payload.", 422);
    }
    const ref = db.collection("streamReports").doc();
    await ref.set({
      id: ref.id,
      contentUrl: parsed.data.contentUrl,
      title: sanitizePlainText(parsed.data.title, 200),
      episodeId: sanitizePlainText(parsed.data.episodeId, 60),
      server: sanitizePlainText(parsed.data.server, 120),
      streamUrl: parsed.data.streamUrl,
      reason: sanitizePlainText(parsed.data.reason, 300),
      uid: actor?.uid || "",
      email: actor?.email || "",
      status: "pending",
      adminNote: "",
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    });
    return NextResponse.json({ ok: true, id: ref.id });
  }

  return jsonError("VALIDATION_ERROR", "kind must be 'request' or 'report'.", 422);
}
