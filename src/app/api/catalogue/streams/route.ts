import { NextResponse, type NextRequest } from "next/server";
import { enforceCatalogueAccessGate, getPublicAppConfig } from "@/services/maintenance";
import { fetchDetailsCatalogue, fetchStreamsCatalogue, isUpstreamWafOrTransient, UpstreamApiError } from "@/lib/api/catalogue";
import { jsonError, resolveActorFromRequest } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { checkContentEntitlement } from "@/services/vip/entitlements";
import { hashString, normalizeUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const maint = await enforceCatalogueAccessGate(request);
  if (maint) return maint;

  const { searchParams } = new URL(request.url);
  const url = normalizeUrl(searchParams.get("url") || "");
  const ep = (searchParams.get("ep") || "0").trim();
  const season = searchParams.get("season")?.trim() || undefined;
  const force = searchParams.get("force") === "1";

  if (!url) {
    return jsonError("VALIDATION_ERROR", "A valid HTTPS content url parameter is required.", 422);
  }

  try {
    const [{ actor, error: authError }, cfg] = await Promise.all([
      resolveActorFromRequest(request),
      getPublicAppConfig()
    ]);

    if (authError && request.headers.get("authorization")) {
      return authError;
    }

    const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
    const stableId = hashString(url);

    // Resolve genres from details if needed for VIP category enforcement
    let genres: string[] = [];
    if (cfg.vipCategories.length) {
      const det = await fetchDetailsCatalogue(url, false).catch(() => null);
      genres = det?.data?.genres || [];
    }

    // Check hidden / disabled overrides
    if (db) {
      const ovSnap = await db.collection("catalogueOverrides").doc(stableId).get().catch(() => null);
      if (ovSnap?.exists) {
        const ov = ovSnap.data() || {};
        if ((ov.hidden || ov.published === false) && !actor?.isAdmin) {
          return jsonError("NOT_FOUND", "This title is currently unavailable.", 404);
        }
        if (Array.isArray(ov.genres) && ov.genres.length) genres = ov.genres.map(String);
      }
    }

    const entitlement = await checkContentEntitlement({
      db,
      contentUrl: url,
      seasonNum: season,
      episodeId: ep !== "0" ? ep : undefined,
      genres,
      vipCategories: cfg.vipCategories,
      uid: actor?.uid || null,
      isAdmin: actor?.isAdmin || false
    });

    if (!entitlement.allowed) {
      return NextResponse.json(
        {
          vipLocked: true,
          accessLevel: "vip_only",
          error: {
            code: entitlement.statusCode === 401 ? "AUTH_REQUIRED" : "VIP_REQUIRED",
            message: entitlement.reason
          }
        },
        { status: entitlement.statusCode, headers: { "Cache-Control": "no-store" } }
      );
    }

    // Check custom streams / stream deactivation overrides
    try {
      const streamsRes = await fetchStreamsCatalogue(url, ep, force);
      const data = streamsRes.data;

      if (!cfg.featureFlags.downloadsEnabled && !actor?.isAdmin) {
        data.downloads = [];
        data.streams = data.streams.map((s) => ({ ...s, downloadUrl: "" }));
      }

      if (db) {
        const streamOverrideSnap = await db.collection("streamOverrides").doc(stableId).get().catch(() => null);
        if (streamOverrideSnap?.exists) {
          const so = streamOverrideSnap.data() || {};
          const disabledServers = new Set(Array.isArray(so.disabledServers) ? so.disabledServers.map(String) : []);
          if (disabledServers.size) {
            data.streams = data.streams.filter((s) => !disabledServers.has(s.server));
          }
          if (Array.isArray(so.extraStreams)) {
            data.streams = [...so.extraStreams, ...data.streams];
          }
        }
      }

      return NextResponse.json(
        {
          ...data,
          accessLevel: entitlement.accessLevel,
          vipLocked: false,
          cached: streamsRes.cached,
          stale: streamsRes.stale
        },
        { headers: { "Cache-Control": entitlement.accessLevel === "vip_only" ? "no-store" : "private, max-age=60" } }
      );
    } catch (streamErr) {
      if (streamErr instanceof UpstreamApiError && isUpstreamWafOrTransient(streamErr)) {
        // Server has already verified Maintenance Mode AND VIP entitlement === allowed!
        return NextResponse.json(
          {
            error: { code: "UPSTREAM_WAF_BLOCKED", message: streamErr.message },
            upstreamStatus: streamErr.status,
            fallbackAllowed: true,
            authorized: true,
            accessLevel: entitlement.accessLevel,
            downloadsEnabled: cfg.featureFlags.downloadsEnabled || Boolean(actor?.isAdmin)
          },
          { status: 502, headers: { "Cache-Control": "no-store" } }
        );
      }
      throw streamErr;
    }
  } catch (err) {
    if (err instanceof UpstreamApiError) {
      return jsonError(err.code, err.message, err.status);
    }
    return jsonError("STREAMS_ERROR", "Could not load stream sources.", 502);
  }
}
