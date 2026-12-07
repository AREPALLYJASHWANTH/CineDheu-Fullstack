"use client";

import React, { Suspense, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { Crown, Film, Tv } from "lucide-react";
import type { CatalogueItem, HomeResponse } from "@/lib/schemas/catalogue";
import { dedupeByLink } from "@/lib/schemas/catalogue";
import { isSeriesType, qualityRank } from "@/lib/utils";
import { PosterCard } from "@/components/shared/poster-card";
import { Button, ErrorBanner, SkeletonCard } from "@/components/shared/ui";

function BrowseInner() {
  const searchParams = useSearchParams();
  const ott = searchParams.get("ott") || "";
  const sectionId = searchParams.get("section") || "";
  const url = searchParams.get("url") || "";
  const titleParam = searchParams.get("title") || "";
  const vipOnlyFilter = searchParams.get("vip") === "1";

  const [typeFilter, setTypeFilter] = useState<"all" | "movie" | "series" | "vip" | "free">(
    vipOnlyFilter ? "vip" : "all"
  );
  const [sortBy, setSortBy] = useState<"default" | "title" | "rating" | "quality">("default");
  const [page, setPage] = useState(1);
  const pageSize = 24;

  const { data, isLoading, error, refetch } = useQuery<{ title: string; subtitle: string; items: CatalogueItem[] }>({
    queryKey: ["browse", ott, sectionId, url, titleParam],
    queryFn: async () => {
      if (ott) {
        const res = await fetch(`/api/catalogue/home?ott=${encodeURIComponent(ott)}`);
        if (!res.ok) throw new Error("Could not load OTT catalogue.");
        const json = (await res.json()) as { results?: CatalogueItem[] };
        return {
          title: titleParam || ott,
          subtitle: `Titles available under ${titleParam || ott}.`,
          items: json.results || []
        };
      }
      if (url) {
        const res = await fetch(`/api/catalogue/details?url=${encodeURIComponent(url)}`);
        if (!res.ok) throw new Error("Could not load collection.");
        const json = (await res.json()) as { title?: string; synopsis?: string; related?: CatalogueItem[] };
        return {
          title: titleParam || json.title || "Collection",
          subtitle: json.synopsis || "Browse titles in this category.",
          items: json.related || []
        };
      }
      const res = await fetch("/api/catalogue/home");
      if (!res.ok) throw new Error("Could not load catalogue.");
      const home = (await res.json()) as HomeResponse;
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
        subtitle: "All movies, series, Bengali natok, and anime across CineDheu.",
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
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Catalogue</span>
          <h1 className="font-display text-2xl font-extrabold text-white md:text-3xl">{data?.title}</h1>
          <p className="mt-1 text-xs text-[#A1A1AA]">{data?.subtitle}</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            aria-label="Sort titles"
            value={sortBy}
            onChange={(e) => {
              setSortBy(e.target.value as typeof sortBy);
              setPage(1);
            }}
            className="h-9 rounded-xl border border-white/10 bg-[#11131A] px-3 text-xs font-semibold text-white"
          >
            <option value="default">API order</option>
            <option value="title">Title A–Z</option>
            <option value="rating">Highest rated</option>
            <option value="quality">Best quality</option>
          </select>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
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
              className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? "border-[#E50936] bg-[#E50936] text-white"
                  : "border-white/10 bg-[#11131A] text-[#A1A1AA] hover:text-white"
              }`}
            >
              {Icon && <Icon className="h-3.5 w-3.5" />}
              {f.label}
            </button>
          );
        })}
        <span className="ml-auto text-xs text-[#71717A]">{filtered.length} titles</span>
      </div>

      {visible.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11131A] p-10 text-center">
          <p className="text-sm font-semibold text-white">No titles matched these filters.</p>
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => setTypeFilter("all")}>
            Reset filters
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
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
