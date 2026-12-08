import { NextResponse } from "next/server";
import { getAdminDb, getFirebaseAdminStatus, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { getConfiguredPaymentProviders, toPublicPaymentProviders } from "@/services/vip/payments";
import { APP_VERSION, PUBLIC_FIREBASE_VAPID_KEY } from "@/lib/constants";
import { getIndependentClientRegistry } from "@/lib/api/independent-clients";

export async function GET() {
  const adminStatus = getFirebaseAdminStatus();
  const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
  const paymentProviders = toPublicPaymentProviders(await getConfiguredPaymentProviders(db));
  return NextResponse.json(
    {
      ok: true,
      service: "cinedheu-web",
      version: APP_VERSION,
      serverTime: new Date().toISOString(),
      firebaseAdmin: adminStatus,
      tmdbConfigured: Boolean(process.env.TMDB_API_KEY?.trim()),
      openSubtitlesConfigured: Boolean(process.env.OPENSUBTITLES_API_KEY?.trim()),
      githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
      vapidConfigured: Boolean(PUBLIC_FIREBASE_VAPID_KEY.trim()),
      independentClients: getIndependentClientRegistry(),
      paymentProviders
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
