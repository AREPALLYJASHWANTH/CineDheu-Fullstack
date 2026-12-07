"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Bookmark, Check, Crown, Play, Star } from "lucide-react";
import type { CatalogueItem } from "@/lib/schemas/catalogue";
import { cleanDisplayTitle, isSeriesType, mediaTypeLabel, shortQuality } from "@/lib/utils";
import { useLibrary } from "@/lib/client/library-store";

const FALLBACK_POSTER =
  "data:image/svg+xml;charset=utf-8," +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="600"><rect width="400" height="600" fill="#181B25"/><circle cx="200" cy="275" r="46" fill="none" stroke="#2D3244" stroke-width="3"/><path d="M188 255v40l36-20-36-20Z" fill="#2D3244"/></svg>'
  );

export function PosterCard({
  item,
  progressPct
}: {
  item: CatalogueItem;
  progressPct?: number;
}) {
  const { isInWatchlist, toggleWatchlist } = useLibrary();
  const [imgSrc, setImgSrc] = useState(item.image || FALLBACK_POSTER);
  const inWatchlist = isInWatchlist(item.link);
  const detailsUrl = `/details?url=${encodeURIComponent(item.link)}`;
  const playUrl = isSeriesType(item.type)
    ? detailsUrl
    : `/watch?url=${encodeURIComponent(item.link)}&title=${encodeURIComponent(item.title)}`;
  const quality = shortQuality(item.quality);

  return (
    <article className="group relative flex flex-col overflow-hidden rounded-xl border border-white/10 bg-[#12141E] transition-all duration-300 hover:-translate-y-1 hover:border-white/30 hover:shadow-[0_14px_34px_rgba(0,0,0,0.85)]">
      <div className="relative aspect-[2/3] w-full overflow-hidden bg-[#181B25]">
        <Link href={detailsUrl} aria-label={item.title} className="block h-full w-full">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={imgSrc}
            alt={cleanDisplayTitle(item.title)}
            loading="lazy"
            onError={() => setImgSrc(FALLBACK_POSTER)}
            className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090D] via-[#08090D]/20 to-black/30 opacity-95" />
        </Link>

        {/* Top badges */}
        <div className="pointer-events-none absolute left-1.5 right-1.5 top-1.5 flex flex-wrap items-center justify-between gap-1">
          <div className="flex flex-wrap items-center gap-1">
            {item.accessLevel === "vip_only" && (
              <span className="inline-flex items-center gap-0.5 rounded-md bg-gradient-to-r from-[#FBBF24] to-[#D97706] px-1 py-0.5 text-[9px] font-extrabold text-black shadow">
                <Crown className="h-2.5 w-2.5" /> VIP
              </span>
            )}
            {quality && (
              <span className="rounded-md bg-black/75 px-1 py-0.5 text-[9px] font-bold text-white backdrop-blur-sm">
                {quality}
              </span>
            )}
          </div>
          {item.rating && (
            <span className="inline-flex items-center gap-0.5 rounded-md bg-black/75 px-1 py-0.5 text-[9px] font-bold text-[#FBBF24] backdrop-blur-sm">
              <Star className="h-2.5 w-2.5 fill-current" />
              {item.rating}
            </span>
          )}
        </div>

        {/* Hover actions */}
        <div className="absolute bottom-1.5 right-1.5 flex items-center gap-1 opacity-95 md:opacity-0 md:transition-opacity md:group-hover:opacity-100">
          <Link
            href={playUrl}
            aria-label={`Play ${item.title}`}
            className="focus-ring flex h-6 w-6 items-center justify-center rounded-full bg-[#E50936] text-white shadow-lg hover:bg-[#B3062A] sm:h-7 sm:w-7"
          >
            <Play className="h-3 w-3 fill-current" />
          </Link>
          <button
            type="button"
            onClick={(e) => {
              e.preventDefault();
              toggleWatchlist(item);
            }}
            aria-label={inWatchlist ? "Remove from watchlist" : "Add to watchlist"}
            className={`focus-ring flex h-6 w-6 items-center justify-center rounded-full border backdrop-blur-md transition-colors sm:h-7 sm:w-7 ${
              inWatchlist
                ? "border-[#E50936] bg-[#E50936]/30 text-white"
                : "border-white/25 bg-black/65 text-white hover:bg-black/85"
            }`}
          >
            {inWatchlist ? <Check className="h-3 w-3" /> : <Bookmark className="h-3 w-3" />}
          </button>
        </div>

        {progressPct !== undefined && progressPct > 0 && (
          <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/15">
            <div className="h-full bg-[#E50936]" style={{ width: `${Math.min(100, progressPct)}%` }} />
          </div>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-0.5 p-1.5 sm:p-2">
        <Link
          href={detailsUrl}
          className="line-clamp-2 text-[11px] font-semibold leading-tight text-white hover:text-[#FF2D55] sm:text-xs"
        >
          {cleanDisplayTitle(item.title)}
        </Link>
        <div className="mt-auto flex items-center gap-1 pt-0.5 text-[9px] text-[#71717A] sm:text-[10px]">
          <span>{mediaTypeLabel(item.type)}</span>
          {item.language && (
            <>
              <span>·</span>
              <span className="truncate">{item.language}</span>
            </>
          )}
        </div>
      </div>
    </article>
  );
}
