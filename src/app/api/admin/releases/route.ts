import { NextResponse, type NextRequest } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { z } from "zod";
import { jsonError, requireAdmin } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { fetchGithubReleases, verifyGithubReleaseMetadata } from "@/lib/api/catalogue";
import { writeAdminAudit } from "@/services/audit";
import { toIsoStringSafe } from "@/lib/utils";

const ReleaseActionSchema = z.object({
  action: z.enum(["verify", "publish_channel", "rollback"]),
  tagName: z.string().trim().min(1).max(60),
  channel: z.enum(["stable", "beta"]).default("stable")
});

export async function GET(request: NextRequest) {
  const authRes = await requireAdmin(request);
  if (authRes.error) return authRes.error;

  let releases = [] as Awaited<ReturnType<typeof fetchGithubReleases>>;
  try {
    releases = await fetchGithubReleases();
  } catch (err) {
    return jsonError(
      "GITHUB_RELEASES_ERROR",
      err instanceof Error ? err.message : "Failed to fetch GitHub releases.",
      502
    );
  }
  let publishedChannels: Record<string, unknown> = {};
  let storedReleases: Array<Record<string, unknown>> = [];

  if (isFirebaseAdminConfigured()) {
    const db = getAdminDb();
    const [cfgSnap, relSnap] = await Promise.all([
      db.doc("appConfig/public").get().catch(() => null),
      db.collection("releases").limit(40).get().catch(() => null)
    ]);
    publishedChannels = (cfgSnap?.data()?.activeReleases || {}) as Record<string, unknown>;
    storedReleases = (relSnap?.docs || []).map((d) => ({
      id: d.id,
      ...d.data(),
      updatedAt: toIsoStringSafe(d.data().updatedAt)
    }));
  }

  return NextResponse.json({
    releases,
    publishedChannels,
    storedReleases
  });
}

export async function POST(request: NextRequest) {
  const authRes = await requireAdmin(request, { requireCsrfForCookie: true });
  if (authRes.error) return authRes.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("INVALID_JSON", "Invalid JSON payload.", 422);
  }

  const parsed = ReleaseActionSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("VALIDATION_ERROR", "Invalid release action payload.", 422);
  }

  let releases = [] as Awaited<ReturnType<typeof fetchGithubReleases>>;
  try {
    releases = await fetchGithubReleases();
  } catch (err) {
    return jsonError(
      "GITHUB_RELEASES_ERROR",
      err instanceof Error ? err.message : "Failed to fetch GitHub releases.",
      502
    );
  }
  const target = releases.find((r) => r.tagName === parsed.data.tagName);
  if (!target) {
    return jsonError("NOT_FOUND", `Release ${parsed.data.tagName} was not found on GitHub.`, 404);
  }

  const verification = await verifyGithubReleaseMetadata(target);
  if (parsed.data.action === "verify") {
    return NextResponse.json({ ok: true, release: target, verification });
  }

  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin SDK is required to publish/rollback releases.", 503);
  }

  const db = getAdminDb();
  const cfgRef = db.doc("appConfig/public");
  const cfgSnap = await cfgRef.get();
  const beforeChannels = (cfgSnap.data()?.activeReleases || {}) as Record<string, unknown>;

  const nextChannelData = {
    tagName: target.tagName,
    name: target.name,
    apkUrl: target.apkUrl,
    sha256Expected: verification.sha256Expected,
    apkHashVerified: verification.apkHashVerified,
    signingFingerprint: verification.signingFingerprint,
    updatedAt: new Date().toISOString()
  };

  await db.collection("releases").doc(target.tagName).set(
    {
      ...nextChannelData,
      channel: parsed.data.channel,
      releaseManifest: verification.releaseManifest,
      updatedBy: authRes.actor.uid,
      updatedAt: FieldValue.serverTimestamp()
    },
    { merge: true }
  );

  await cfgRef.set(
    {
      activeReleases: {
        ...beforeChannels,
        [parsed.data.channel]: nextChannelData
      },
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: authRes.actor.uid
    },
    { merge: true }
  );

  await writeAdminAudit(db, {
    actorUid: authRes.actor.uid,
    actorEmail: authRes.actor.email,
    action: parsed.data.action === "rollback" ? "release.rollback" : "release.publish",
    entity: `${parsed.data.channel}:${target.tagName}`,
    before: beforeChannels[parsed.data.channel] || null,
    after: nextChannelData
  });

  return NextResponse.json({
    ok: true,
    channel: parsed.data.channel,
    release: nextChannelData,
    verification
  });
}
