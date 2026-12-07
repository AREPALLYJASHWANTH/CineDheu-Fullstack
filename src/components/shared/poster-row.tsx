"use client";

import React, { useRef } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Crown } from "lucide-react";
import type { CatalogueItem } from "@/lib/schemas/catalogue";
import { PosterCard } from "./poster-card";

export function PosterRow({
  title,
  subtitle,
  items,
  seeAllHref,
  isVipSection = false
}: {
  title: string;
  subtitle?: string;
  items: CatalogueItem[];
  seeAllHref?: string;
  isVipSection?: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  if (!items.length) return null;

  const scrollBy = (dir: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({ left: dir * Math.max(260, el.clientWidth * 0.8), behavior: "smooth" });
  };

  return (
    <section className="space-y-3">
      <div className="flex items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="font-display text-lg font-bold tracking-tight text-white md:text-xl">
              {title}
            </h2>
            {isVipSection && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#FBBF24]/35 bg-[#FBBF24]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#FBBF24]">
                <Crown className="h-3 w-3" /> VIP
              </span>
            )}
            <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] font-semibold text-[#A1A1AA]">
              {items.length}
            </span>
          </div>
          {subtitle && <p className="text-xs text-[#71717A]">{subtitle}</p>}
        </div>

        <div className="flex items-center gap-2">
          {seeAllHref && (
            <Link
              href={seeAllHref}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#A1A1AA] transition-colors hover:text-white"
            >
              See all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}
          <div className="hidden items-center gap-1 md:flex">
            <button
              type="button"
              onClick={() => scrollBy(-1)}
              aria-label={`Scroll ${title} left`}
              className="focus-ring flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-[#11131A] text-[#A1A1AA] hover:border-white/25 hover:text-white"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollBy(1)}
              aria-label={`Scroll ${title} right`}
              className="focus-ring flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-[#11131A] text-[#A1A1AA] hover:border-white/25 hover:text-white"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div
        ref={scrollerRef}
        className="no-scrollbar flex gap-3 overflow-x-auto pb-2 snap-x snap-mandatory"
      >
        {items.map((item) => (
          <div key={item.link} className="w-[142px] flex-none snap-start sm:w-[162px] md:w-[180px]">
            <PosterCard item={item} />
          </div>
        ))}
      </div>
    </section>
  );
}
