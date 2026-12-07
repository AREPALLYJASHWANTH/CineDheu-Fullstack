"use client";

import React, { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Clock, Flame, Mic, Search, X } from "lucide-react";
import type { SearchResponse } from "@/lib/schemas/catalogue";
import { useLibrary } from "@/lib/client/library-store";
import { PosterCard } from "@/components/shared/poster-card";
import { Button, ErrorBanner, SkeletonCard } from "@/components/shared/ui";
import { toast } from "sonner";

function SearchInner() {
  const router = useRouter();
  const params = useSearchParams();
  const initialQ = (params.get("q") || "").trim();
  const { searchHistory, addSearchHistory, removeSearchHistory, clearSearchHistory } = useLibrary();

  const [queryText, setQueryText] = useState(initialQ);
  const [debouncedQuery, setDebouncedQuery] = useState(initialQ);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [data, setData] = useState<SearchResponse | null>(null);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);

  useEffect(() => {
    if (typeof window !== "undefined") {
      setVoiceSupported(Boolean((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition));
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(queryText.trim()), 350);
    return () => clearTimeout(t);
  }, [queryText]);

  useEffect(() => {
    if (!debouncedQuery) {
      setData(null);
      setError("");
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    setError("");
    fetch(`/api/catalogue/search?q=${encodeURIComponent(debouncedQuery)}`, { signal: ctrl.signal })
      .then(async (res) => {
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error?.message || `Search failed (${res.status})`);
        setData(json as SearchResponse);
        addSearchHistory(debouncedQuery);
      })
      .catch((err) => {
        if (err?.name === "AbortError") return;
        setError(err instanceof Error ? err.message : "Search failed");
      })
      .finally(() => setLoading(false));

    return () => ctrl.abort();
  }, [debouncedQuery, addSearchHistory]);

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

  return (
    <div className="space-y-6">
      <div className="mx-auto max-w-2xl text-center">
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Search</span>
        <h1 className="mt-1 font-display text-2xl font-extrabold text-white md:text-3xl">
          Find movies, series, natok &amp; anime
        </h1>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const q = queryText.trim();
            setDebouncedQuery(q);
            router.replace(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
          }}
          className="mt-4 flex items-center gap-2 rounded-2xl border border-white/15 bg-[#11131A] p-2 shadow-xl"
        >
          <Search className="ml-2 h-4 w-4 text-[#71717A]" />
          <input
            type="search"
            value={queryText}
            onChange={(e) => setQueryText(e.target.value)}
            placeholder="Try “Panchayat”, “Bangla Natok”, “Anime”…"
            className="h-9 flex-1 bg-transparent text-sm text-white placeholder-[#71717A] focus:outline-none"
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
              className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          )}
          {voiceSupported && (
            <button
              type="button"
              onClick={startVoiceSearch}
              aria-label="Voice search"
              className={`rounded-lg p-2 ${listening ? "bg-[#E50936] text-white" : "text-[#A1A1AA] hover:text-white"}`}
            >
              <Mic className="h-4 w-4" />
            </button>
          )}
          <Button type="submit" size="sm">
            Search
          </Button>
        </form>
      </div>

      {!debouncedQuery ? (
        <div className="mx-auto max-w-3xl space-y-6">
          {searchHistory.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
                  <Clock className="h-3.5 w-3.5" /> Recent searches
                </h2>
                <button type="button" onClick={clearSearchHistory} className="text-xs text-[#71717A] hover:text-white">
                  Clear all
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {searchHistory.map((h) => (
                  <span
                    key={h.query}
                    className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-[#11131A] px-3 py-1 text-xs text-white"
                  >
                    <button type="button" onClick={() => setQueryText(h.query)} className="hover:text-[#FF2D55]">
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

          <section className="space-y-2.5">
            <h2 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#A1A1AA]">
              <Flame className="h-3.5 w-3.5 text-[#E50936]" /> Trending &amp; Moods
            </h2>
            <div className="flex flex-wrap gap-2">
              {["Panchayat", "Bangla", "Natok", "Anime", "Korean", "Thriller", "Action", "Comedy"].map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setQueryText(tag)}
                  className="rounded-full border border-white/10 bg-[#181B25] px-3.5 py-1.5 text-xs font-semibold text-[#E4E4E7] hover:border-[#E50936]/50 hover:text-white"
                >
                  {tag}
                </button>
              ))}
            </div>
          </section>
        </div>
      ) : loading ? (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {Array.from({ length: 12 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : error ? (
        <ErrorBanner title="Search failed" message={error} onRetry={() => setDebouncedQuery(queryText.trim())} />
      ) : data && data.results.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11131A] p-10 text-center">
          <p className="text-sm font-bold text-white">No titles matched &ldquo;{debouncedQuery}&rdquo;</p>
          <p className="mt-1 text-xs text-[#71717A]">Try a shorter query or browse by category.</p>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
            <span>
              Results for <strong className="text-white">&ldquo;{debouncedQuery}&rdquo;</strong>
            </span>
            <span>{data?.results.length || 0} titles</span>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-6">
            {data?.results.map((item) => (
              <PosterCard key={item.link} item={item} />
            ))}
          </div>
        </div>
      )}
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
