"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Bookmark, Cloud, Compass, Trash2 } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { useLibrary } from "@/lib/client/library-store";
import { isSeriesType } from "@/lib/utils";
import { PosterCard } from "@/components/shared/poster-card";
import { Button } from "@/components/shared/ui";

export default function WatchlistPage() {
  const { user, openAuthModal } = useAuth();
  const { watchlist, clearWatchlist, cloudSyncEnabled, enableCloudSync } = useLibrary();
  const [filter, setFilter] = useState<"all" | "movie" | "series">("all");

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-white/15 bg-[#11131A] p-8 text-center">
        <Bookmark className="mx-auto mb-3 h-10 w-10 text-[#E50936]" />
        <h1 className="font-display text-2xl font-extrabold text-white">Sign in for Cloud Watchlist</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
          Guest browsing is read-only. Sign in to save titles to your synced cloud watchlist across web and Android.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => openAuthModal({ mode: "signin", reason: "Sign in to access your watchlist." })}>
            Sign in
          </Button>
          <Link href="/browse">
            <Button variant="secondary">
              <Compass className="h-4 w-4" /> Browse Catalogue
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const items = watchlist
    .map((w) => ({
      id: w.stableId,
      title: w.title,
      link: w.contentUrl,
      image: w.posterUrl,
      backdrop: w.backdropUrl,
      type: w.mediaType,
      quality: w.quality,
      language: w.language,
      views: "",
      uploadTime: "",
      isPinned: false,
      seasonTag: "",
      episodeTag: "",
      rating: w.rating,
      source: ""
    }))
    .filter((i) => (filter === "all" ? true : filter === "series" ? isSeriesType(i.type) : !isSeriesType(i.type)));

  return (
    <div className="space-y-6">
      {!cloudSyncEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3 text-xs text-[#FCD34D]">
          <span className="flex items-center gap-2">
            <Cloud className="h-4 w-4" /> Cloud sync is off. Watchlist changes are local only.
          </span>
          <Button size="sm" variant="secondary" onClick={() => enableCloudSync(true)}>
            Enable Cloud Sync
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Your Library</span>
          <h1 className="font-display text-2xl font-extrabold text-white">Watchlist</h1>
          <p className="text-xs text-[#A1A1AA]">{watchlist.length} saved titles</p>
        </div>
        {watchlist.length > 0 && (
          <Button size="sm" variant="danger" onClick={clearWatchlist}>
            <Trash2 className="h-3.5 w-3.5" /> Clear Watchlist
          </Button>
        )}
      </div>

      {watchlist.length > 0 && (
        <div className="flex gap-2">
          {(["all", "movie", "series"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize ${
                filter === k ? "bg-[#E50936] text-white" : "border border-white/10 bg-[#11131A] text-[#A1A1AA]"
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11131A] p-10 text-center">
          <p className="text-sm font-bold text-white">Your watchlist is empty</p>
          <p className="mt-1 text-xs text-[#71717A]">Tap the bookmark icon on any movie or series card to add it here.</p>
          <Link href="/browse" className="mt-4 inline-block">
            <Button size="sm">Browse Catalogue</Button>
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
          {items.map((item) => (
            <PosterCard key={item.link} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
