"use client";

import { API_BASE_URL } from "@/lib/constants";
import { decorateCatalogueItem, type SerializedCatalogueItemRules } from "@/services/catalogue/item-rules";
import {
  normalizeDetailsResponse,
  normalizeEpisodesResponse,
  normalizeHomeResponse,
  normalizeOttResponse,
  normalizeSearchResponse,
  normalizeStreamsResponse,
  type CatalogueItem,
  type DetailsResponse,
  type EpisodesResponse,
  type HomeResponse,
  type SearchResponse,
  type StreamsResponse
} from "@/lib/schemas/catalogue";

export interface AppConfigVisibilityRules {
  hiddenSections?: string[];
  sectionOrder?: string[];
  hiddenOtt?: string[];
  ottOrder?: string[];
  hiddenGenres?: string[];
  genreOrder?: string[];
  hiddenLanguages?: string[];
  languageOrder?: string[];
  vipCategories?: string[];
  itemRules?: SerializedCatalogueItemRules | null;
}

export class CatalogueHttpError extends Error {
  status: number;
  code: string;
  vipLocked: boolean;
  constructor(message: string, status: number, code = "CATALOGUE_ERROR", vipLocked = false) {
    super(message);
    this.status = status;
    this.code = code;
    this.vipLocked = vipLocked;
  }
}

function applyHomeRules(home: HomeResponse, rules?: AppConfigVisibilityRules | null): HomeResponse {
  if (!rules) return home;
  const orderIdx = (order: string[] | undefined, key: string) => {
    const i = (order || []).indexOf(key);
    return i < 0 ? 9999 : i;
  };
  const vipSet = new Set((rules.vipCategories || []).map((c) => c.trim().toLowerCase()));
  const hiddenSec = new Set(rules.hiddenSections || []);
  const hiddenOtt = new Set(rules.hiddenOtt || []);
  const hiddenGenres = new Set(rules.hiddenGenres || []);
  const hiddenLangs = new Set(rules.hiddenLanguages || []);

  const sections = home.sections
    .filter((s) => !hiddenSec.has(s.id) && !hiddenSec.has(s.title))
    .map((s) => {
      const secVip = vipSet.has(s.title.toLowerCase()) || vipSet.has(s.id.toLowerCase());
      return {
        ...s,
        accessLevel: (secVip ? "vip_only" : "free") as "free" | "vip_only",
        items: s.items
          .map((it) => decorateCatalogueItem(it, rules.itemRules, { sectionVip: secVip }))
          .filter((x): x is CatalogueItem => x !== null)
      };
    })
    .filter((s) => s.items.length > 0)
    .sort((a, b) => orderIdx(rules.sectionOrder, a.id) - orderIdx(rules.sectionOrder, b.id));

  if (rules.itemRules?.customItems?.length) {
    const decoratedCustom = rules.itemRules.customItems
      .map((it) => decorateCatalogueItem(it, rules.itemRules))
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
    .filter((o) => !hiddenOtt.has(o.slug) && !hiddenOtt.has(o.name))
    .sort((a, b) => orderIdx(rules.ottOrder, a.slug) - orderIdx(rules.ottOrder, b.slug));

  const genres = home.genres
    .filter((g) => !hiddenGenres.has(g.name) && !hiddenGenres.has(g.url))
    .map((g) => ({
      ...g,
      accessLevel: (vipSet.has(g.name.toLowerCase()) ? "vip_only" : "free") as "free" | "vip_only"
    }))
    .sort((a, b) => orderIdx(rules.genreOrder, a.name) - orderIdx(rules.genreOrder, b.name));

  const languages = home.languages
    .filter((l) => !hiddenLangs.has(l.name) && !hiddenLangs.has(l.url))
    .map((l) => ({
      ...l,
      accessLevel: (vipSet.has(l.name.toLowerCase()) ? "vip_only" : "free") as "free" | "vip_only"
    }))
    .sort((a, b) => orderIdx(rules.languageOrder, a.name) - orderIdx(rules.languageOrder, b.name));

  return { ...home, sections, ottPlatforms, genres, languages };
}

function shouldFallback(res: Response, json: Record<string, any>): boolean {
  return res.status === 502 && json?.error?.code === "UPSTREAM_WAF_BLOCKED" && json?.fallbackAllowed === true;
}

export async function fetchHomeWithFallback(
  ott?: string | null,
  options?: { raw?: boolean; fetcher?: SimpleFetcher }
): Promise<HomeResponse & { stale?: boolean; results?: HomeResponse["sections"][0]["items"] }> {
  const endpoint = ott ? `/api/catalogue/home?ott=${encodeURIComponent(ott)}` : "/api/catalogue/home";
  const fetcher = options?.fetcher || fetch;
  const res = await fetcher(endpoint);
  const json = await res.json().catch(() => ({}));

  if (res.ok && !options?.raw) return json;

  if (shouldFallback(res, json) || (options?.raw && !ott && res.status !== 401 && res.status !== 503)) {
    const targetUrl = ott ? `${API_BASE_URL}home?ott=${encodeURIComponent(ott)}` : `${API_BASE_URL}home`;
    const directRes = await fetch(targetUrl, { cache: "no-store" });
    if (directRes.ok) {
      const raw = await directRes.json();
      if (ott) {
        const normalized = normalizeOttResponse(raw);
        const rules = json.appConfigRules as AppConfigVisibilityRules | null | undefined;
        const vipSet = new Set((rules?.vipCategories || []).map((c) => c.trim().toLowerCase()));
        const isVipOtt = vipSet.has(ott.toLowerCase());
        return {
          ...(normalized as unknown as HomeResponse),
          results: normalized.results
            .map((i) => decorateCatalogueItem(i, rules?.itemRules, { sectionVip: isVipOtt }))
            .filter((x): x is CatalogueItem => x !== null)
        };
      }
      const normalizedHome = normalizeHomeResponse(raw);
      return options?.raw ? normalizedHome : applyHomeRules(normalizedHome, json.appConfigRules);
    }
    if (res.ok) return json;
  }

  throw new CatalogueHttpError(
    json?.error?.message || `Failed to load catalogue (HTTP ${res.status})`,
    res.status,
    json?.error?.code || "CATALOGUE_ERROR"
  );
}

export type SimpleFetcher = (input: string, init?: RequestInit) => Promise<Response>;

export async function fetchDetailsWithFallback(
  fetcher: SimpleFetcher,
  contentUrl: string
): Promise<DetailsResponse & Record<string, any>> {
  const res = await fetcher(`/api/catalogue/details?url=${encodeURIComponent(contentUrl)}`);
  const json = await res.json().catch(() => ({}));
  if (res.ok) return json;

  if (shouldFallback(res, json)) {
    const directRes = await fetch(`${API_BASE_URL}details?url=${encodeURIComponent(contentUrl)}`, {
      cache: "no-store"
    });
    if (directRes.ok) {
      const normalized = normalizeDetailsResponse(await directRes.json());
      return {
        ...normalized,
        accessLevel: json.accessLevel || "free",
        vipLocked: Boolean(json.vipLocked),
        vipGateReason: json.vipGateReason || null,
        tmdb: null,
        tmdbStatus: "UNAVAILABLE"
      };
    }
  }

  throw new CatalogueHttpError(
    json?.error?.message || `Could not load details (HTTP ${res.status}).`,
    res.status,
    json?.error?.code || "DETAILS_ERROR",
    Boolean(json?.vipLocked)
  );
}

export async function fetchEpisodesWithFallback(
  fetcher: SimpleFetcher,
  contentUrl: string
): Promise<EpisodesResponse & { vipLocked?: boolean; vipGateReason?: string }> {
  const res = await fetcher(`/api/catalogue/episodes?url=${encodeURIComponent(contentUrl)}`);
  const json = await res.json().catch(() => ({}));
  if (res.ok) return json;

  if (shouldFallback(res, json) && !json?.vipLocked) {
    const directRes = await fetch(`${API_BASE_URL}episodes?url=${encodeURIComponent(contentUrl)}`, {
      cache: "no-store"
    });
    if (directRes.ok) {
      return { ...normalizeEpisodesResponse(await directRes.json()), vipLocked: false };
    }
  }

  throw new CatalogueHttpError(
    json?.error?.message || `Could not load episodes (HTTP ${res.status}).`,
    res.status,
    json?.error?.code || "EPISODES_ERROR",
    Boolean(json?.vipLocked)
  );
}

export async function fetchSearchWithFallback(
  queryText: string,
  signal?: AbortSignal,
  fetcher: SimpleFetcher = fetch
): Promise<SearchResponse> {
  const res = await fetcher(`/api/catalogue/search?q=${encodeURIComponent(queryText)}`, { signal });
  const json = await res.json().catch(() => ({}));

  if (res.ok && (!json?.fallbackSuggested || (Array.isArray(json?.results) && json.results.length > 0))) {
    return json as SearchResponse;
  }

  if (shouldFallback(res, json) || (res.ok && json?.fallbackSuggested)) {
    const directRes = await fetch(`${API_BASE_URL}search?q=${encodeURIComponent(queryText)}`, {
      signal,
      cache: "no-store"
    });
    if (directRes.ok) {
      const normalized = normalizeSearchResponse(await directRes.json());
      const itemRules = (json?.itemRules || null) as SerializedCatalogueItemRules | null;
      return {
        ...normalized,
        results: normalized.results
          .map((item) => decorateCatalogueItem(item, itemRules))
          .filter((x): x is CatalogueItem => x !== null)
      };
    }
    if (res.ok) return json as SearchResponse;
  }

  throw new CatalogueHttpError(
    json?.error?.message || `Search failed (HTTP ${res.status})`,
    res.status,
    json?.error?.code || "SEARCH_ERROR"
  );
}

export async function fetchStreamsWithFallback(
  fetcher: SimpleFetcher,
  contentUrl: string,
  ep = "0",
  season?: string
): Promise<StreamsResponse & { accessLevel?: "free" | "vip_only"; vipLocked?: boolean }> {
  const seasonPart = season ? `&season=${encodeURIComponent(season)}` : "";
  const res = await fetcher(
    `/api/catalogue/streams?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(ep)}${seasonPart}`
  );
  const json = await res.json().catch(() => ({}));

  if (res.status === 401 || res.status === 403 || json?.vipLocked) {
    throw new CatalogueHttpError(
      json?.error?.message || "VIP membership required to play this content.",
      res.status,
      json?.error?.code || "VIP_REQUIRED",
      true
    );
  }

  if (res.ok) return json;

  // Strictly permit browser stream fallback ONLY when server confirmed authorization & maintenance cleared!
  if (shouldFallback(res, json) && json?.authorized === true) {
    const directRes = await fetch(
      `${API_BASE_URL}streams?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(ep)}`,
      { cache: "no-store" }
    );
    if (directRes.ok) {
      const normalized = normalizeStreamsResponse(await directRes.json());
      if (json.downloadsEnabled === false) {
        normalized.downloads = [];
        normalized.streams = normalized.streams.map((s) => ({ ...s, downloadUrl: "" }));
      }
      return {
        ...normalized,
        accessLevel: json.accessLevel || "free",
        vipLocked: false
      };
    }
  }

  throw new CatalogueHttpError(
    json?.error?.message || `Could not load streams (HTTP ${res.status}).`,
    res.status,
    json?.error?.code || "STREAMS_ERROR"
  );
}
