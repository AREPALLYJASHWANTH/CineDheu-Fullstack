import { NextResponse, type NextRequest } from "next/server";
import { enforceCatalogueAccessGate, getPublicAppConfig } from "@/services/maintenance";
import { fetchEpisodesCatalogue, isUpstreamWafOrTransient, UpstreamApiError } from "@/lib/api/catalogue";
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
  const season = searchParams.get("season")?.trim() || null;
  const force = searchParams.get("force") === "1";

  if (!url) {
    return jsonError("VALIDATION_ERROR", "A valid HTTPS content url parameter is required.", 422);
  }

  try {
    const [{ actor }, cfg, epRes] = await Promise.all([
      resolveActorFromRequest(request),
      getPublicAppConfig(),
      fetchEpisodesCatalogue(url, season, force)
    ]);

    const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
    const entitlement = await checkContentEntitlement({
      db,
      contentUrl: url,
      seasonNum: season || undefined,
      genres: epRes.data.metadata?.genres || [],
      vipCategories: cfg.vipCategories,
      uid: actor?.uid || null,
      isAdmin: actor?.isAdmin || false
    });

    if (!entitlement.allowed) {
      // Return safe season/episode count preview without leaking episode play links
      return NextResponse.json(
        {
          source: epRes.data.source,
          metadata: epRes.data.metadata,
          seasons: epRes.data.seasons.map((s) => ({
            ...s,
            accessLevel: "vip_only" as const,
            episodes: s.episodes.map((ep) => ({
              ...ep,
              link: "",
              accessLevel: "vip_only" as const
            }))
          })),
          episodes: epRes.data.episodes.map((ep) => ({
            ...ep,
            link: "",
            accessLevel: "vip_only" as const
          })),
          vipLocked: true,
          vipGateReason: entitlement.reason
        },
        { status: 200 }
      );
    }

    if (db) {
      const entSnap = await db.collection("contentEntitlements").doc(hashString(url)).get().catch(() => null);
      const entData = entSnap?.exists ? entSnap.data() || {} : null;
      const vipSeasonSet = new Set(Array.isArray(entData?.vipSeasonNumbers) ? entData.vipSeasonNumbers.map(String) : []);
      const vipEpSet = new Set(Array.isArray(entData?.vipEpisodeIds) ? entData.vipEpisodeIds.map(String) : []);
      if (vipSeasonSet.size || vipEpSet.size) {
        const markEp = (ep: (typeof epRes.data.episodes)[0]) => {
          const epVip = (ep.season && vipSeasonSet.has(String(ep.season))) || vipEpSet.has(String(ep.id));
          return epVip ? { ...ep, accessLevel: "vip_only" as const } : ep;
        };
        epRes.data.seasons = epRes.data.seasons.map((s) => ({
          ...s,
          episodes: s.episodes.map(markEp)
        }));
        epRes.data.episodes = epRes.data.episodes.map(markEp);
      }
    }

    return NextResponse.json({
      ...epRes.data,
      vipLocked: false,
      cached: epRes.cached,
      stale: epRes.stale
    });
  } catch (err) {
    if (err instanceof UpstreamApiError) {
      if (isUpstreamWafOrTransient(err)) {
        const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
        const [{ actor }, cfg] = await Promise.all([resolveActorFromRequest(request), getPublicAppConfig()]);
        const ent = await checkContentEntitlement({
          db,
          contentUrl: url,
          seasonNum: season || undefined,
          vipCategories: cfg.vipCategories,
          uid: actor?.uid || null,
          isAdmin: actor?.isAdmin || false
        });
        if (!ent.allowed) {
          return NextResponse.json(
            {
              source: "",
              metadata: null,
              seasons: [],
              episodes: [],
              vipLocked: true,
              vipGateReason: ent.reason
            },
            { status: 200 }
          );
        }
        return NextResponse.json(
          {
            error: { code: "UPSTREAM_WAF_BLOCKED", message: err.message },
            upstreamStatus: err.status,
            fallbackAllowed: true,
            vipLocked: false
          },
          { status: 502 }
        );
      }
      return jsonError(err.code, err.message, err.status);
    }
    return jsonError("EPISODES_ERROR", "Could not load episodes.", 502);
  }
}
