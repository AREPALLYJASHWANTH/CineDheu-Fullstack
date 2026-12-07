import { NextResponse, type NextRequest } from "next/server";
import { enforceCatalogueAccessGate, getPublicAppConfig } from "@/services/maintenance";
import { fetchHomeCatalogue, isUpstreamWafOrTransient, UpstreamApiError } from "@/lib/api/catalogue";
import { getAdminDb, isFirebaseAdminConfigured } from "@/lib/firebase/admin";
import { jsonError } from "@/lib/auth/server";
import type { CatalogueItem, HomeResponse } from "@/lib/schemas/catalogue";
import { loadSerializedItemRules } from "@/services/catalogue/decorations";
import { decorateCatalogueItem } from "@/services/catalogue/item-rules";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const gate = await enforceCatalogueAccessGate(request);
  if (gate) return gate;

  const { searchParams } = new URL(request.url);
  const ott = searchParams.get("ott")?.trim() || null;
  const force = searchParams.get("force") === "1";
  const db = isFirebaseAdminConfigured() ? getAdminDb() : null;

  try {
    const [result, cfg, itemRules] = await Promise.all([
      fetchHomeCatalogue(ott, force),
      getPublicAppConfig(),
      loadSerializedItemRules(db)
    ]);

    const vipCategories = new Set(cfg.vipCategories.map((c) => c.toLowerCase()));

    if (ott) {
      const ottData = result.data as { source: string; ott: string; total?: number; results: CatalogueItem[] };
      const isVipOtt = vipCategories.has(ott.toLowerCase());
      const decorated = ottData.results
        .map((i) => decorateCatalogueItem(i, itemRules, { sectionVip: isVipOtt }))
        .filter((x): x is CatalogueItem => x !== null);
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
      .filter((s) => !hiddenSec.has(s.id) && !hiddenSec.has(s.title))
      .map((s) => {
        const secVip = vipCategories.has(s.title.toLowerCase()) || vipCategories.has(s.id.toLowerCase());
        return {
          ...s,
          accessLevel: (secVip ? "vip_only" : "free") as "free" | "vip_only",
          items: s.items
            .map((item) => decorateCatalogueItem(item, itemRules, { sectionVip: secVip }))
            .filter((x): x is CatalogueItem => x !== null)
        };
      })
      .filter((s) => s.items.length > 0)
      .sort((a, b) => orderIdx(cfg.sectionOrder, a.id) - orderIdx(cfg.sectionOrder, b.id));

    if (itemRules.customItems.length) {
      const decoratedCustom = itemRules.customItems
        .map((item) => decorateCatalogueItem(item, itemRules))
        .filter((x): x is CatalogueItem => x !== null);
      if (decoratedCustom.length > 0) {
        sections.unshift({
          id: "cinedheu-curated",
          title: "NovaFilm Curated",
          viewMore: "",
          count: decoratedCustom.length,
          items: decoratedCustom,
          accessLevel: "free"
        });
      }
    }

    const ottPlatforms = home.ottPlatforms
      .filter((p) => !hiddenOtt.has(p.slug) && !hiddenOtt.has(p.name))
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
        const [cfg, itemRules] = await Promise.all([
          getPublicAppConfig().catch(() => null),
          loadSerializedItemRules(db).catch(() => null)
        ]);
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
                  vipCategories: cfg.vipCategories,
                  itemRules
                }
              : itemRules
                ? { itemRules }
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
