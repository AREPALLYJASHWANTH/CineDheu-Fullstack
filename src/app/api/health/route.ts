import { NextResponse } from "next/server";
import { getFirebaseAdminStatus } from "@/lib/firebase/admin";
import { getConfiguredPaymentProviders } from "@/services/vip/payments";
import { APP_VERSION } from "@/lib/constants";

export async function GET() {
  const adminStatus = getFirebaseAdminStatus();
  const paymentProviders = getConfiguredPaymentProviders();
  return NextResponse.json(
    {
      ok: true,
      service: "cinedheu-web",
      version: APP_VERSION,
      serverTime: new Date().toISOString(),
      firebaseAdmin: adminStatus,
      tmdbConfigured: Boolean(process.env.TMDB_API_KEY?.trim()),
      githubTokenConfigured: Boolean(process.env.GITHUB_TOKEN?.trim()),
      vapidConfigured: Boolean(process.env.NEXT_PUBLIC_FIREBASE_VAPID_KEY?.trim()),
      paymentProviders
    },
    { status: 200, headers: { "Cache-Control": "no-store" } }
  );
}
