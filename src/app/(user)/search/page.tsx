"use client";

import React, { Suspense, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Clock, Compass, Crown, Film, Flame, Mic, Search, Sparkles, Tv, X } from "lucide-react";
import type { CatalogueItem, SearchResponse } from "@/lib/schemas/catalogue";
import { isSeriesType } from "@/lib/utils";
import { useAuth } from "@/lib/client/auth-context";
import { fetchHomeWithFallback, fetchSearchWithFallback } from "@/lib/client/catalogue-fetch";
import { useLibrary } from "@/lib/client/library-store";
import { PosterCard } from "@/components/shared/poster-card";
import { RequestTitleModal } from "@/components/shared/request-title-modal";
import { ErrorBanner, SkeletonCard } from "@/components/shared/ui";
import { toast } from "sonner";

const MOOD_TAGS = [
  { label: "Panchayat", accent: "from-[#E50936]/20 to-[#E50936]/5 border-[#E50936]/30" },
  { label: "Bangla", accent: "from-emerald-500/20 to-emerald-500/5 border-emerald-500/30" },
  { label: "Natok", accent: "from-amber-500/20 to-amber-500/5 border-amber-500/30" },
  { label: "Anime", accent: "from-violet-500/20 to-violet-500/5 border-violet-500/30" },
  { label: "Korean", accent: "from-pink-500/20 to-pink-500/5 border-pink-500/30" },
  { label: "Thriller", accent: "from-cyan-500/20 to-cyan-500/5 border-cyan-500/30" },
  { label: "Action", accent: "from-orange-500/20 to-orange-500/5 border-orange-500/30" },
  { label: "Comedy", accent: "from-indigo-500/20 to-indigo-500/5 border-indigo-500/30" }
];

function SearchInner() {
  const router = useRouter();
  const params = useSearchParams();
  const initialQ = (params.get("q") || "").trim();
  const { user, authFetch } = useAuth();
  const { searchHistory, addSearchHistory, removeSearchHistory, clearSearchHistory } = useLibrary();

  const [queryText, setQueryText] = useState(initialQ);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQ);
  const [resultFilter, setResultFilter] = useState<"all" | "movie" | "series">("all");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [popularItems, setPopularItems] = useState<CatalogueItem[]>([]);
  const [requestModalOpen, setRequestModalOpen] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setVoiceSupported(Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition));
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetchHomeWithFallback(null, { fetcher: user ? authFetch : fetch })
      .then((home) => {
        if (!active) return;
        const seen = new Set<string>();
        const collected: CatalogueItem[] = [];
        for (const sec of home.sections || []) {
          for (const item of sec.items || []) {
            if (seen.has(item.link)) continue;
            seen.add(item.link);
            collected.push(item);
            if (collected.length >= 14) break;
          }
          if (collected.length >= 14) break;
        }
        setPopularItems(collected);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [user, authFetch]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(queryText.trim()), 350);
    return () => clearTimeout(t);
  }, [queryText]);

  useEffect(() => {
    if (!debouncedQuery) {
      setData(null);
      setError("");
      setResultFilter("all");
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError("");
    fetchSearchWithFallback(debouncedQuery, ctrl.signal, user ? authFetch : fetch)
      .then((json) => {
        setData(json);
        addSearchHistory(debouncedQuery);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Search failed");
      })
      .finally(() => setLoading(false));

    return () => ctrl.abort();
  }, [debouncedQuery, addSearchHistory, user, authFetch]);

  const startVoiceSearch = () => {
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) return;
    try {
      const rec = new SR();
      rec.lang = "en-US";
      rec.onstart = () => setListening(true);
      rec.onend = () => setListening(false);
      rec.onerror = () => {
        setListening(false);
        toast.warning("Voice search could not capture audio.");
      };
      rec.onresult = (e: any) => {
        const transcript = e.results?.[0]?.[0]?.transcript || "";
        if (transcript) {
          setQueryText(transcript);
          router.replace(`/search?q=${encodeURIComponent(transcript)}`);
        }
      };
      rec.start();
    } catch {
      toast.warning("Voice search unavailable.");
    }
  };

  const filteredResults = useMemo(() => {
    const all = data?.results || [];
    if (resultFilter === "movie") return all.filter((i) => !isSeriesType(i.type));
    if (resultFilter === "series") return all.filter((i) => isSeriesType(i.type));
    return all;
  }, [data, resultFilter]);

  return (
    <div className="space-y-6">
      {/* Glassy Search Header */}
      <section className="relative overflow-hidden rounded-2xl border border-white/15 bg-gradient-to-br from-[#1A1322]/90 via-[#0E1019]/90 to-[#090B12]/95 p-4 shadow-2xl backdrop-blur-2xl sm:rounded-3xl sm:p-6">
        <div className="pointer-events-none absolute -right-12 -top-12 h-40 w-40 rounded-full bg-[#E50936]/15 blur-3xl" />
        <div className="relative mx-auto max-w-2xl space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E50936]/30 bg-[#E50936]/15 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#FF6B86]">
              <Sparkles className="h-3 w-3" /> Instant Discovery
            </span>
            <Link
              href="/browse"
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#A1A1AA] hover:text-white"
            >
              <Compass className="h-3 w-3" /> Browse all
            </Link>
          </div>

          <h1 className="font-display text-lg font-extrabold tracking-tight text-white sm:text-2xl">
            Find movies, series, natok &amp; anime
          </h1>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = queryText.trim();
              setDebouncedQuery(q);
              router.replace(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
            }}
            className="flex w-full items-center gap-1.5 rounded-2xl border border-white/15 bg-white/[0.06] p-1.5 shadow-inner backdrop-blur-md transition-all focus-within:border-[#E50936]/75 focus-within:bg-white/[0.1] focus-within:ring-2 focus-within:ring-[#E50936]/25"
          >
            <Search className="ml-2 h-4 w-4 flex-none text-[#A1A1AA]" />
            <input
              type="search"
              value={queryText}
              onChange={(e) => setQueryText(e.target.value)}
              placeholder="Search title, genre, language…"
              aria-label="Search titles"
              className="h-9 min-w-0 flex-1 bg-transparent text-xs text-white placeholder-[#A1A1AA] focus:outline-none sm:text-sm"
            />
            {queryText && (
              <button
                type="button"
                onClick={() => {
                  setQueryText("");
                  setDebouncedQuery("");
                  router.replace("/search");
                }}
                aria-label="Clear search"
                className="flex h-8 w-8 flex-none items-center justify-center rounded-xl text-[#A1A1AA] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
            {voiceSupported && (
              <button
                type="button"
                onClick={startVoiceSearch}
                aria-label="Voice search"
                className={`flex h-8 w-8 flex-none items-center justify-center rounded-xl transition-colors ${
                  listening ? "bg-[#E50936] text-white" : "text-[#A1A1AA] hover:bg-white/10 hover:text-white"
                }`}
              >
                <Mic className="h-4 w-4" />
              </button>
            )}
            <button
              type="submit"
              className="flex h-8 flex-none items-center justify-center rounded-xl bg-gradient-to-r from-[#E50936] to-[#B3062A] px-3.5 text-xs font-bold text-white shadow-lg shadow-[#E50936]/25 hover:brightness-110 sm:h-9 sm:px-4"
            >
              Search
            </button>
          </form>
        </div>
      </section>

      {!debouncedQuery ? (
        <div className="space-y-6">
          {searchHistory.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#A1A1AA]">
                  <Clock className="h-3.5 w-3.5" /> Recent Searches
                </h2>
                <button
                  type="button"
                  onClick={clearSearchHistory}
                  className="text-[11px] font-semibold text-[#71717A] hover:text-white"
                >
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((h) => (
                  <span
                    key={h.query}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 py-1 text-xs text-white backdrop-blur-md transition-colors hover:border-white/25"
                  >
                    <button
                      type="button"
                      onClick={() => setQueryText(h.query)}
                      className="font-medium hover:text-[#FF4769]"
                    >
                      {h.query}
                    </button>
                    <button
                      type="button"
                      aria-label={`Remove ${h.query}`}
                      onClick={() => removeSearchHistory(h.query)}
                      className="text-[#71717A] hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            </section>
          )}

          {/* Quick Moods & Hubs */}
          <section className="space-y-2.5">
            <h2 className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#A1A1AA]">
              <Flame className="h-3.5 w-3.5 text-[#E50936]" /> Trending &amp; Moods
            </h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8">
              {MOOD_TAGS.map((tag) => (
                <button
                  key={tag.label}
                  type="button"
                  onClick={() => setQueryText(tag.label)}
                  className={`flex items-center justify-between rounded-xl border bg-gradient-to-br px-3 py-2.5 text-left text-xs font-bold text-white backdrop-blur-md transition-all hover:-translate-y-0.5 hover:brightness-125 ${tag.accent}`}
                >
                  <span className="truncate">{tag.label}</span>
                  <Search className="h-3 w-3 flex-none opacity-60" />
                </button>
              ))}
            </div>

            <div className="grid grid-cols-3 gap-2 pt-1 sm:max-w-lg">
              <Link
                href="/browse?type=movie"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#11131A]/85 px-3 py-2 text-[11px] font-semibold text-[#D4D4D8] hover:border-white/25 hover:text-white"
              >
                <Film className="h-3.5 w-3.5 text-[#E50936]" /> Movies
              </Link>
              <Link
                href="/browse?type=series"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#11131A]/85 px-3 py-2 text-[11px] font-semibold text-[#D4D4D8] hover:border-white/25 hover:text-white"
              >
                <Tv className="h-3.5 w-3.5 text-[#E50936]" /> Series
              </Link>
              <Link
                href="/browse?vip=1"
                className="flex items-center justify-center gap-1.5 rounded-xl border border-[#FBBF24]/25 bg-[#FBBF24]/10 px-3 py-2 text-[11px] font-semibold text-[#FBBF24] hover:bg-[#FBBF24]/15"
              >
                <Crown className="h-3.5 w-3.5" /> VIP Picks
              </Link>
            </div>
          </section>

          {/* Popular Titles Shelf */}
          {popularItems.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-bold text-white sm:text-base">Popular to Watch</h2>
                <Link href="/browse" className="text-xs font-semibold text-[#E50936] hover:underline">
                  View all →
                </Link>
              </div>
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
                {popularItems.map((item) => (
                  <PosterCard key={item.link} item={item} />
                ))}
              </div>
            </section>
          )}
        </div>
      ) : loading ? (
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
          {Array.from({ length: 14 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : error ? (
        <ErrorBanner title="Search failed" message={error} onRetry={() => setDebouncedQuery(queryText.trim())} />
      ) : data && data.results.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11131A] p-8 text-center">
          <p className="text-sm font-bold text-white">No titles matched &ldquo;{debouncedQuery}&rdquo;</p>
          <p className="mt-1 text-xs text-[#71717A]">Try another keyword, explore trending moods, or request this title.</p>
          <button
            type="button"
            onClick={() => setRequestModalOpen(true)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-xl bg-[#E50936] px-3.5 py-2 text-xs font-bold text-white hover:bg-[#B3062A]"
          >
            <Sparkles className="h-3.5 w-3.5" /> Request &ldquo;{debouncedQuery}&rdquo;
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[#A1A1AA]">
              Results for <strong className="text-white">&ldquo;{debouncedQuery}&rdquo;</strong> ({filteredResults.length})
            </span>
            <div className="flex items-center gap-1.5">
              {(["all", "movie", "series"] as const).map((tab) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setResultFilter(tab)}
                  className={`rounded-full px-3 py-1 text-[11px] font-semibold capitalize transition-colors ${
                    resultFilter === tab
                      ? "bg-[#E50936] text-white"
                      : "border border-white/10 bg-white/[0.06] text-[#A1A1AA] hover:text-white"
                  }`}
                >
                  {tab === "all" ? "All" : tab === "movie" ? "Movies" : "Series"}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
            {filteredResults.map((item) => (
              <PosterCard key={item.link} item={item} />
            ))}
          </div>
        </div>
      )}

      <RequestTitleModal
        open={requestModalOpen}
        onClose={() => setRequestModalOpen(false)}
        initialTitle={debouncedQuery || queryText.trim()}
      />
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-[#A1A1AA]">Loading search…</div>}>
      <SearchInner />
    </Suspense>
  );
}
