import { NextResponse, type NextRequest } from "next/server";
import { enforceCatalogueAccessGate, getPublicAppConfig } from "@/services/maintenance";
import { fetchDetailsCatalogue, fetchTmdbEnrichment, isUpstreamWafOrTransient, UpstreamApiError } from "@/lib/api/catalogue";
import { jsonError, resolveActorFromRequest } from "@/lib/auth/server";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { checkContentEntitlement } from "@/services/vip/entitlements";
import { hashString, isSeriesType, normalizeUrl } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const maint = await enforceCatalogueAccessGate(request);
  if (maint) return maint;

  const { searchParams } = new URL(request.url);
  const rawUrl = searchParams.get("url") || "";
  const url = normalizeUrl(rawUrl);
  const force = searchParams.get("force") === "1";

  if (!url) {
    return jsonError("VALIDATION_ERROR", "A valid HTTPS content url parameter is required.", 422);
  }

  try {
    const [{ actor }, cfg] = await Promise.all([
      resolveActorFromRequest(request),
      getPublicAppConfig()
    ]);

    const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
    const stableId = hashString(url);

    let customDetails: Record<string, unknown> | null = null;
    if (db) {
      const customSnap = await db.collection("customCatalogue").doc(stableId).get().catch(() => null);
      if (customSnap?.exists) customDetails = customSnap.data() || null;
    }

    let details;
    let cached = false;
    let stale = false;

    if (customDetails) {
      details = {
        source: "CineDheu",
        url,
        title: String(customDetails.title || "Untitled"),
        subtitle: String(customDetails.subtitle || ""),
        tagline: "",
        type: String(customDetails.type || "movie"),
        status: String(customDetails.status || ""),
        poster: String(customDetails.poster || ""),
        backdrop: String(customDetails.backdrop || ""),
        synopsis: String(customDetails.synopsis || ""),
        rating: String(customDetails.rating || ""),
        tmdbRating: "",
        releaseYear: String(customDetails.releaseYear || ""),
        releaseDate: "",
        duration: String(customDetails.duration || ""),
        certification: String(customDetails.certification || ""),
        director: "",
        studios: [],
        quality: String(customDetails.quality || ""),
        resolution: "",
        country: "",
        seasonTag: "",
        genres: Array.isArray(customDetails.genres) ? customDetails.genres.map(String) : [],
        languages: customDetails.language ? [String(customDetails.language)] : [],
        trailerYoutubeId: String(customDetails.trailerYoutubeId || ""),
        trailerUrl: "",
        cast: [],
        screenshots: [],
        related: [],
        communityVerdict: null
      };
    } else {
      const res = await fetchDetailsCatalogue(url, force);
      details = res.data;
      cached = res.cached;
      stale = res.stale;
    }

    if (db) {
      const ovSnap = await db.collection("catalogueOverrides").doc(stableId).get().catch(() => null);
      if (ovSnap?.exists) {
        const ov = ovSnap.data() || {};
        if (ov.hidden || ov.published === false) {
          if (!actor?.isAdmin) {
            return jsonError("NOT_FOUND", "This title is currently unavailable.", 404);
          }
        }
        if (ov.title) details.title = String(ov.title);
        if (ov.poster) details.poster = String(ov.poster);
        if (ov.backdrop) details.backdrop = String(ov.backdrop);
        if (ov.synopsis) details.synopsis = String(ov.synopsis);
        if (ov.quality) details.quality = String(ov.quality);
        if (ov.language) details.languages = [String(ov.language)];
        if (ov.rating) details.rating = String(ov.rating);
        if (ov.type) details.type = String(ov.type);
        if (Array.isArray(ov.genres) && ov.genres.length) details.genres = ov.genres.map(String);
        if (ov.trailerYoutubeId) details.trailerYoutubeId = String(ov.trailerYoutubeId);
      }
    }

    const entitlement = await checkContentEntitlement({
      db,
      contentUrl: url,
      genres: details.genres,
      vipCategories: cfg.vipCategories,
      uid: actor?.uid || null,
      isAdmin: actor?.isAdmin || false
    });

    const tmdbPromise = fetchTmdbEnrichment(
      details.title,
      isSeriesType(details.type) ? "series" : "movie",
      details.releaseYear
    );

    let memberSummary: Record<string, unknown> | null = null;
    if (db) {
      const sumSnap = await db.collection("reviewSummaries").doc(stableId).get().catch(() => null);
      if (sumSnap?.exists) memberSummary = sumSnap.data() || null;
    }

    const tmdb = await tmdbPromise;

    return NextResponse.json({
      ...details,
      accessLevel: entitlement.accessLevel,
      vipLocked: !entitlement.allowed,
      vipGateReason: entitlement.allowed ? null : entitlement.reason,
      tmdb: tmdb.status === "OK" ? tmdb : null,
      tmdbStatus: tmdb.status,
      memberReviewSummary: memberSummary,
      cached,
      stale
    });
  } catch (err) {
    if (err instanceof UpstreamApiError) {
      if (isUpstreamWafOrTransient(err)) {
        const db = isFirebaseAdminConfigured() ? getAdminDb() : null;
        const { actor } = await resolveActorFromRequest(request);
        const cfg = await getPublicAppConfig();
        const ent = await checkContentEntitlement({
          db,
          contentUrl: url,
          vipCategories: cfg.vipCategories,
          uid: actor?.uid || null,
          isAdmin: actor?.isAdmin || false
        });
        return NextResponse.json(
          {
            error: { code: "UPSTREAM_WAF_BLOCKED", message: err.message },
            upstreamStatus: err.status,
            fallbackAllowed: true,
            accessLevel: ent.accessLevel,
            vipLocked: !ent.allowed,
            vipGateReason: ent.allowed ? null : ent.reason
          },
          { status: 502 }
        );
      }
      return jsonError(err.code, err.message, err.status);
    }
    return jsonError("DETAILS_ERROR", "Could not load title details.", 502);
  }
}
