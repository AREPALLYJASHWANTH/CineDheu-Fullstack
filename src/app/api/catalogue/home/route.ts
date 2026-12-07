import { NextResponse, type NextRequest } from "next/server";
import { enforceMaintenanceGate, getPublicAppConfig } from "@/services/maintenance";
import { fetchHomeCatalogue, isUpstreamWafOrTransient, UpstreamApiError } from "@/lib/api/catalogue";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { jsonError } from "@/lib/auth/server";
import type { CatalogueItem, HomeResponse } from "@/lib/schemas/catalogue";
import { hashString } from "@/lib/utils";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const maint = await enforceMaintenanceGate(request);
  if (maint) return maint;

  const { searchParams } = new URL(request.url);
  const ott = searchParams.get("ott")?.trim() || null;
  const force = searchParams.get("force") === "1";

  try {
    const [result, cfg] = await Promise.all([
      fetchHomeCatalogue(ott, force),
      getPublicAppConfig()
    ]);

    const overrides = new Map<string, Record<string, unknown>>();
    const entitlements = new Map<string, string>();
    const customItems: CatalogueItem[] = [];

    if (isFirebaseAdminConfigured()) {
      const db = getAdminDb();
      const [ovSnap, entSnap, customSnap] = await Promise.all([
        db.collection("catalogueOverrides").limit(500).get().catch(() => null),
        db.collection("contentEntitlements").limit(500).get().catch(() => null),
        db.collection("customCatalogue").where("published", "==", true).limit(200).get().catch(() => null)
      ]);

      ovSnap?.forEach((doc) => {
        const d = doc.data();
        const key = String(d.contentUrl || doc.id);
        overrides.set(key, d);
        overrides.set(doc.id, d);
      });
      entSnap?.forEach((doc) => {
        const d = doc.data();
        const key = String(d.contentUrl || doc.id);
        if (d.accessLevel === "vip_only") {
          entitlements.set(key, "vip_only");
          entitlements.set(doc.id, "vip_only");
        }
      });
      customSnap?.forEach((doc) => {
        const d = doc.data();
        if (d.link && d.title) {
          customItems.push({
            id: doc.id,
            title: String(d.title),
            link: String(d.link),
            image: String(d.poster || d.image || ""),
            backdrop: String(d.backdrop || ""),
            type: String(d.type || "movie"),
            quality: String(d.quality || ""),
            language: String(d.language || ""),
            views: String(d.views || ""),
            uploadTime: "Curated",
            isPinned: Boolean(d.pinned),
            seasonTag: "",
            episodeTag: "",
            rating: String(d.rating || ""),
            source: "CineDheu",
            synopsis: String(d.synopsis || ""),
            featured: Boolean(d.featured),
            hidden: Boolean(d.hidden),
            accessLevel: d.accessLevel === "vip_only" ? "vip_only" : "free"
          });
        }
      });
    }

    const vipCategories = new Set(cfg.vipCategories.map((c) => c.toLowerCase()));

    const applyItemDecorations = (item: CatalogueItem, sectionTitle = ""): CatalogueItem | null => {
      const id = hashString(item.link);
      const ov = overrides.get(item.link) || overrides.get(id);
      if (ov?.hidden || ov?.published === false) return null;
      const accessLevel =
        ov?.accessLevel === "vip_only" ||
        entitlements.get(item.link) === "vip_only" ||
        entitlements.get(id) === "vip_only" ||
        (sectionTitle && vipCategories.has(sectionTitle.toLowerCase()))
          ? "vip_only"
          : "free";
      return {
        ...item,
        title: typeof ov?.title === "string" && ov.title ? ov.title : item.title,
        image: typeof ov?.poster === "string" && ov.poster ? ov.poster : item.image,
        backdrop: typeof ov?.backdrop === "string" && ov.backdrop ? ov.backdrop : item.backdrop,
        quality: typeof ov?.quality === "string" && ov.quality ? ov.quality : item.quality,
        language: typeof ov?.language === "string" && ov.language ? ov.language : item.language,
        rating: typeof ov?.rating === "string" && ov.rating ? ov.rating : item.rating,
        type: typeof ov?.type === "string" && ov.type ? ov.type : item.type,
        isPinned: ov?.pinned !== undefined ? Boolean(ov.pinned) : item.isPinned,
        featured: Boolean(ov?.featured),
        accessLevel
      };
    };

    if (ott) {
      const ottData = result.data as { source: string; ott: string; total?: number; results: CatalogueItem[] };
      const isVipOtt = vipCategories.has(ott.toLowerCase());
      const decorated = ottData.results
        .map((i) => applyItemDecorations(i))
        .filter((x): x is CatalogueItem => x !== null)
        .map((i) => (isVipOtt ? { ...i, accessLevel: "vip_only" as const } : i));
      return NextResponse.json({
        ...ottData,
        results: decorated,
        cached: result.cached,
        stale: result.stale
      });
    }

    const home = result.data as HomeResponse;
    const orderIdx = (list: string[], val: string) => {
      const idx = list.indexOf(val);
      return idx < 0 ? 9999 : idx;
    };
    const hiddenSec = new Set(cfg.hiddenSections);
    const hiddenOtt = new Set(cfg.hiddenOtt);
    const hiddenGenres = new Set(cfg.hiddenGenres);
    const hiddenLangs = new Set(cfg.hiddenLanguages);

    const sections = home.sections
      .filter((s) => !hiddenSec.has(s.id))
      .map((s) => ({
        ...s,
        accessLevel: (vipCategories.has(s.title.toLowerCase()) || vipCategories.has(s.id.toLowerCase())
          ? "vip_only"
          : "free") as "free" | "vip_only",
        items: s.items
          .map((item) => applyItemDecorations(item, s.title))
          .filter((x): x is CatalogueItem => x !== null)
      }))
      .filter((s) => s.items.length > 0)
      .sort((a, b) => orderIdx(cfg.sectionOrder, a.id) - orderIdx(cfg.sectionOrder, b.id));

    if (customItems.length) {
      sections.unshift({
        id: "cinedheu-curated",
        title: "CineDheu Curated",
        viewMore: "",
        count: customItems.length,
        items: customItems.filter((i) => !i.hidden),
        accessLevel: "free"
      });
    }

    const ottPlatforms = home.ottPlatforms
      .filter((p) => !hiddenOtt.has(p.slug))
      .map((p) => ({
        ...p,
        accessLevel: (vipCategories.has(p.slug.toLowerCase()) || vipCategories.has(p.name.toLowerCase())
          ? "vip_only"
          : "free") as "free" | "vip_only"
      }))
      .sort((a, b) => orderIdx(cfg.ottOrder, a.slug) - orderIdx(cfg.ottOrder, b.slug));

    const genres = home.genres
      .filter((g) => !hiddenGenres.has(g.name) && !hiddenGenres.has(g.url))
      .map((g) => ({
        ...g,
        accessLevel: (vipCategories.has(g.name.toLowerCase()) ? "vip_only" : "free") as "free" | "vip_only"
      }))
      .sort((a, b) => orderIdx(cfg.genreOrder, a.name) - orderIdx(cfg.genreOrder, b.name));

    const languages = home.languages
      .filter((l) => !hiddenLangs.has(l.name) && !hiddenLangs.has(l.url))
      .map((l) => ({
        ...l,
        accessLevel: (vipCategories.has(l.name.toLowerCase()) ? "vip_only" : "free") as "free" | "vip_only"
      }))
      .sort((a, b) => orderIdx(cfg.languageOrder, a.name) - orderIdx(cfg.languageOrder, b.name));

    return NextResponse.json({
      ...home,
      sections,
      ottPlatforms,
      genres,
      languages,
      cached: result.cached,
      stale: result.stale
    });
  } catch (err) {
    if (err instanceof UpstreamApiError) {
      if (isUpstreamWafOrTransient(err)) {
        const cfg = await getPublicAppConfig().catch(() => null);
        return NextResponse.json(
          {
            error: { code: "UPSTREAM_WAF_BLOCKED", message: err.message },
            upstreamStatus: err.status,
            fallbackAllowed: true,
            ott: ott || null,
            appConfigRules: cfg
              ? {
                  hiddenSections: cfg.hiddenSections,
                  sectionOrder: cfg.sectionOrder,
                  hiddenOtt: cfg.hiddenOtt,
                  ottOrder: cfg.ottOrder,
                  hiddenGenres: cfg.hiddenGenres,
                  genreOrder: cfg.genreOrder,
                  hiddenLanguages: cfg.hiddenLanguages,
                  languageOrder: cfg.languageOrder,
                  vipCategories: cfg.vipCategories
                }
              : null
          },
          { status: 502 }
        );
      }
      return jsonError(err.code, err.message, err.status);
    }
    return jsonError("CATALOGUE_ERROR", "Could not load home catalogue.", 502);
  }
}
