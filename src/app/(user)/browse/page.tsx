"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Crown, Film, SlidersHorizontal, Tv } from "lucide-react";
import type { CatalogueItem, HomeResponse } from "@/lib/schemas/catalogue";
import { dedupeByLink } from "@/lib/schemas/catalogue";
import { useAuth } from "@/lib/client/auth-context";
import { fetchDetailsWithFallback, fetchHomeWithFallback } from "@/lib/client/catalogue-fetch";
import { isSeriesType, qualityRank } from "@/lib/utils";
import { PosterCard } from "@/components/shared/poster-card";
import { RequestTitleModal } from "@/components/shared/request-title-modal";
import { Button, ErrorBanner, SkeletonCard } from "@/components/shared/ui";

function BrowseInner() {
  const searchParams = useSearchParams();
  const ott = searchParams.get("ott") || "";
  const sectionId = searchParams.get("section") || "";
  const url = searchParams.get("url") || "";
  const titleParam = searchParams.get("title") || "";
  const vipOnlyFilter = searchParams.get("vip") === "1";
  const typeParam = searchParams.get("type");
  const initialTypeFilter =
    vipOnlyFilter
      ? "vip"
      : typeParam === "movie" || typeParam === "series" || typeParam === "vip" || typeParam === "free"
        ? typeParam
        : "all";

  const [typeFilter, setTypeFilter] = useState<"all" | "movie" | "series" | "vip" | "free">(initialTypeFilter);

  useEffect(() => {
    setTypeFilter(initialTypeFilter);
    setPage(1);
  }, [initialTypeFilter]);
  const [sortBy, setSortBy] = useState<"default" | "title" | "rating" | "quality">("default");
  const [showFilters, setShowFilters] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [page, setPage] = useState(1);
  const pageSize = 24;

  const { user, authFetch } = useAuth();
  const fetcher = user ? authFetch : fetch;

  const { data: homeMeta } = useQuery<HomeResponse & { stale?: boolean }>({
    queryKey: ["catalogue-home", Boolean(user)],
    queryFn: () => fetchHomeWithFallback(null, { fetcher })
  });

  const { data, isLoading, error, refetch } = useQuery<{ title: string; subtitle: string; items: CatalogueItem[] }>({
    queryKey: ["browse", ott, sectionId, url, titleParam, Boolean(user)],
    queryFn: async () => {
      if (ott) {
        const json = await fetchHomeWithFallback(ott, { fetcher });
        return {
          title: titleParam || ott,
          subtitle: `Titles available under ${titleParam || ott}.`,
          items: json.results || []
        };
      }
      if (url) {
        const json = await fetchDetailsWithFallback(fetcher, url);
        return {
          title: titleParam || json.title || "Collection",
          subtitle: json.synopsis || "Browse titles in this category.",
          items: json.related || []
        };
      }
      const home = await fetchHomeWithFallback(null, { fetcher });
      if (sectionId) {
        const sec = home.sections.find((s) => s.id === sectionId);
        return {
          title: titleParam || sec?.title || "Section",
          subtitle: `${sec?.items.length || 0} titles in this row.`,
          items: sec?.items || []
        };
      }
      return {
        title: titleParam || "Browse Catalogue",
        subtitle: "All movies, series, Bengali natok, and anime across NovaFilm.",
        items: dedupeByLink(home.sections.flatMap((s) => s.items))
      };
    }
  });

  const filtered = useMemo(() => {
    let list = [...(data?.items || [])];
    if (typeFilter === "movie") list = list.filter((i) => !isSeriesType(i.type));
    else if (typeFilter === "series") list = list.filter((i) => isSeriesType(i.type));
    else if (typeFilter === "vip") list = list.filter((i) => i.accessLevel === "vip_only");
    else if (typeFilter === "free") list = list.filter((i) => i.accessLevel !== "vip_only");

    if (sortBy === "title") list.sort((a, b) => a.title.localeCompare(b.title));
    else if (sortBy === "rating") list.sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0));
    else if (sortBy === "quality") list.sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality));
    return list;
  }, [data?.items, typeFilter, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const visible = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  if (isLoading) {
    return (
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6">
        {Array.from({ length: 12 }).map((_, i) => (
          <SkeletonCard key={i} />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <ErrorBanner
        title="Could not load collection"
        message={error instanceof Error ? error.message : "Catalogue error"}
        onRetry={() => refetch()}
      />
    );
  }

  return (
    <div className="space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h1 className="truncate font-display text-xl font-extrabold text-white md:text-2xl">
              {data?.title}
            </h1>
            <span className="flex-none rounded-md bg-white/10 px-1.5 py-0.5 text-[11px] font-semibold text-[#A1A1AA]">
              {filtered.length}
            </span>
          </div>
          {(ott || url || sectionId) && data?.subtitle && (
            <p className="mt-0.5 line-clamp-1 text-xs text-[#71717A]">{data.subtitle}</p>
          )}
        </div>
        <div className="flex flex-none items-center gap-1.5">
          {(homeMeta?.genres?.length || homeMeta?.languages?.length) ? (
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              aria-expanded={showFilters}
              className={`focus-ring inline-flex h-8 items-center gap-1.5 rounded-xl border px-2.5 text-xs font-semibold transition-colors ${
                showFilters
                  ? "border-[#E50936]/60 bg-[#E50936]/15 text-white"
                  : "border-white/10 bg-[#11131A] text-[#E4E4E7] hover:border-white/25"
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              <span>Genres</span>
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${showFilters ? "rotate-180" : ""}`} />
            </button>
          ) : null}
          <select
            aria-label="Sort titles"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as typeof sortBy);
              setPage(1);
            }}
            className="h-8 rounded-xl border border-white/10 bg-[#11131A] px-2.5 text-xs font-semibold text-white"
          >
            <option value="default">Default</option>
            <option value="title">A–Z</option>
            <option value="rating">Top Rated</option>
            <option value="quality">Quality</option>
          </select>
          <Button size="sm" variant="secondary" onClick={() => setRequestOpen(true)}>
            Request Title
          </Button>
        </div>
      </div>

      {showFilters && (homeMeta?.genres?.length || homeMeta?.languages?.length) ? (
        <div className="space-y-3 rounded-2xl border border-white/10 bg-[#11131A] p-3.5">
          {homeMeta?.genres && homeMeta.genres.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#71717A]">Genres</div>
              <div className="flex flex-wrap gap-1.5">
                {homeMeta.genres.map((g) => (
                  <Link
                    key={g.url}
                    href={`/browse?url=${encodeURIComponent(g.url)}&title=${encodeURIComponent(g.name)}`}
                    onClick={() => setPage(1)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${
                      url === g.url
                        ? "border-[#E50936] bg-[#E50936] text-white"
                        : "border-white/10 bg-[#181B25] text-[#D4D4D8] hover:border-white/30 hover:text-white"
                    }`}
                  >
                    {g.accessLevel === "vip_only" && <Crown className="h-3 w-3 text-[#FBBF24]" />}
                    <span>{g.name}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
          {homeMeta?.languages && homeMeta.languages.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#71717A]">Languages</div>
              <div className="flex flex-wrap gap-1.5">
                {homeMeta.languages.map((l) => (
                  <Link
                    key={l.url}
                    href={`/browse?url=${encodeURIComponent(l.url)}&title=${encodeURIComponent(l.name)}`}
                    onClick={() => setPage(1)}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                      url === l.url
                        ? "border-[#E50936] bg-[#E50936] text-white"
                        : "border-white/10 bg-[#0D0F17] text-[#A1A1AA] hover:border-white/30 hover:text-white"
                    }`}
                  >
                    {l.accessLevel === "vip_only" && <Crown className="h-3 w-3 text-[#FBBF24]" />}
                    <span>{l.name}</span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : null}

      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        {[
          { key: "all", label: "All" },
          { key: "movie", label: "Movies", icon: Film },
          { key: "series", label: "Series & Natok", icon: Tv },
          { key: "vip", label: "VIP Only", icon: Crown },
          { key: "free", label: "Free" }
        ].map((f) => {
          const Icon = f.icon;
          const active = typeFilter === f.key;
          return (
            <button
              key={f.key}
              type="button"
              onClick={() => {
                setTypeFilter(f.key as typeof typeFilter);
                setPage(1);
              }}
              className={`inline-flex flex-none items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                active
                  ? "border-[#E50936] bg-[#E50936] text-white"
                  : "border-white/10 bg-[#11131A] text-[#A1A1AA] hover:text-white"
              }`}
            >
              {Icon && <Icon className="h-3 w-3" />}
              {f.label}
            </button>
          );
        })}
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11131A] p-10 text-center">
          <p className="text-sm font-semibold text-white">No titles matched these filters.</p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => setTypeFilter("all")}>
            Reset filters
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
          {visible.map((item) => (
            <PosterCard key={item.link} item={item} />
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-2 pt-2">
          <Button
            size="sm"
            variant="secondary"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Prev
          </Button>
          <span className="text-xs text-[#A1A1AA]">
            Page {safePage} of {totalPages}
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={safePage >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </Button>
        </div>
      )}

      <RequestTitleModal open={requestOpen} onClose={() => setRequestOpen(false)} />
    </div>
  );
}

export default function BrowsePage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-[#A1A1AA]">Loading catalogue…</div>}>
      <BrowseInner />
    </Suspense>
  );
}
