import { NextResponse, type NextRequest } from "next/server";
import { jsonError } from "@/lib/auth/server";
import { getAdminDb, getAdminMessaging, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { publishDueScheduledBroadcasts } from "@/services/notifications/scheduled-broadcasts";

export const dynamic = "force-dynamic";

/**
 * Vercel Cron / external scheduler endpoint.
 * Picks up `scheduled` broadcasts whose `scheduledFor` time has passed and
 * fans them out with the same idempotent publisher used by the admin console.
 */
async function handleCron(request: NextRequest) {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) return jsonError("CRON_NOT_CONFIGURED", "CRON_SECRET is required.", 503);

  const authorization = request.headers.get("authorization") || "";
  if (authorization !== `Bearer ${cronSecret}`) {
    return jsonError("UNAUTHENTICATED", "Invalid cron authorization.", 401);
  }
  if (!isFirebaseAdminConfigured()) {
    return jsonError("FIREBASE_ADMIN_NOT_CONFIGURED", "Firebase Admin is required.", 503);
  }

  try {
    const result = await publishDueScheduledBroadcasts(getAdminDb(), getAdminMessaging());
    return NextResponse.json({ ok: true, result });
  } catch {
    return jsonError(
      "SCHEDULED_BROADCAST_PUBLISH_FAILED",
      "Scheduled broadcast run failed; remaining broadcasts were left scheduled.",
      500
    );
  }
}

export async function GET(request: NextRequest) {
  return handleCron(request);
}

export async function POST(request: NextRequest) {
  return handleCron(request);
}
