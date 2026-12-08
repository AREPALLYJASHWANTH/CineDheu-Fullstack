"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronLeft, ChevronRight, Crown } from "lucide-react";
import type { CatalogueItem } from "@/lib/schemas/catalogue";
import { PosterCard } from "./poster-card";

export function HorizontalSliderRail({
  title,
  subtitle,
  count,
  seeAllHref,
  seeAllLabel = "Explore all",
  isVipSection = false,
  children
}: {
  title: string;
  subtitle?: string;
  count?: number;
  seeAllHref?: string;
  seeAllLabel?: string;
  isVipSection?: boolean;
  children: React.ReactNode;
}) {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const [pageCount, setPageCount] = useState(1);
  const [activePage, setActivePage] = useState(0);

  const syncScrollMetrics = useCallback(() => {
    const el = scrollerRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const left = el.scrollLeft;
    setCanLeft(left > 10);
    setCanRight(maxScroll > 10 && left < maxScroll - 10);

    if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 16) {
      const estPages = Math.max(2, Math.min(6, Math.ceil(el.scrollWidth / (el.clientWidth * 0.85))));
      setPageCount(estPages);
      const ratio = maxScroll > 0 ? left / maxScroll : 0;
      setActivePage(Math.min(estPages - 1, Math.round(ratio * (estPages - 1))));
    } else {
      setPageCount(1);
      setActivePage(0);
    }
  }, []);

  useEffect(() => {
    syncScrollMetrics();
    const el = scrollerRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => syncScrollMetrics());
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncScrollMetrics, count]);

  const scrollByPage = (dir: number) => {
    const el = scrollerRef.current;
    if (!el) return;
    el.scrollBy({
      left: dir * Math.max(260, el.clientWidth * 0.82),
      behavior: "smooth"
    });
  };

  const scrollToPage = (page: number) => {
    const el = scrollerRef.current;
    if (!el || pageCount <= 1) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (maxScroll <= 0) return;
    const target = (maxScroll * Math.min(pageCount - 1, Math.max(0, page))) / (pageCount - 1);
    el.scrollTo({ left: target, behavior: "smooth" });
  };

  return (
    <section className="group/section space-y-2.5">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display text-lg font-extrabold tracking-tight text-white md:text-xl">
              {title}
            </h2>
            {isVipSection && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#FBBF24]/35 bg-[#FBBF24]/15 px-1.5 py-0.5 text-[10px] font-bold text-[#FBBF24]">
                <Crown className="h-3 w-3" /> VIP
              </span>
            )}
            {typeof count === "number" && (
              <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[11px] font-semibold text-[#A1A1AA]">
                {count}
              </span>
            )}
            {seeAllHref && (
              <Link
                href={seeAllHref}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#A1A1AA] transition-all hover:text-[#E50936] md:translate-x-[-4px] md:opacity-0 md:group-hover/section:translate-x-0 md:group-hover/section:opacity-100"
              >
                {seeAllLabel} <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
          {subtitle && <p className="text-xs text-[#71717A]">{subtitle}</p>}
        </div>

        <div className="flex flex-none items-center gap-2.5">
          {/* Netflix-style horizontal row segment bars */}
          {pageCount > 1 && (
            <div className="hidden items-center gap-0.5 sm:flex" role="group" aria-label={`${title} pages`}>
              {Array.from({ length: pageCount }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => scrollToPage(idx)}
                  aria-label={`Go to ${title} page ${idx + 1}`}
                  aria-current={idx === activePage ? "true" : undefined}
                  className="focus-ring group/page flex h-6 items-center px-0.5"
                >
                  <span
                    className={`block h-[3px] rounded-full transition-all duration-300 ${
                      idx === activePage
                        ? "w-5 bg-[#E50936]"
                        : "w-2.5 bg-white/20 group-hover/page:bg-white/50"
                    }`}
                  />
                </button>
              ))}
            </div>
          )}

          {seeAllHref && (
            <Link
              href={seeAllHref}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#A1A1AA] transition-colors hover:text-white md:hidden"
            >
              See all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          )}

          {(canLeft || canRight) && (
            <div className="flex items-center gap-1 md:hidden">
              <button
                type="button"
                disabled={!canLeft}
                onClick={() => scrollByPage(-1)}
                aria-label={`Scroll ${title} left`}
                className="focus-ring flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-[#11131A] text-white disabled:opacity-30"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={!canRight}
                onClick={() => scrollByPage(1)}
                aria-label={`Scroll ${title} right`}
                className="focus-ring flex h-7 w-7 items-center justify-center rounded-full border border-white/15 bg-[#11131A] text-white disabled:opacity-30"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="group/rail relative">
        {canLeft && (
          <div className="pointer-events-none absolute inset-y-0 left-0 z-20 hidden w-14 items-center justify-start bg-gradient-to-r from-[#08090D] via-[#08090D]/75 to-transparent pl-1 opacity-0 transition-opacity duration-200 md:flex md:group-hover/rail:opacity-100">
            <button
              type="button"
              onClick={() => scrollByPage(-1)}
              aria-label={`Scroll ${title} left`}
              className="pointer-events-auto focus-ring flex h-11 w-9 items-center justify-center rounded-xl border border-white/20 bg-black/75 text-white shadow-2xl backdrop-blur-md transition-all hover:scale-105 hover:border-[#E50936] hover:bg-[#E50936]"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          </div>
        )}

        <div
          ref={scrollerRef}
          onScroll={syncScrollMetrics}
          onKeyDown={(event) => {
            if (event.key === "ArrowLeft") {
              event.preventDefault();
              scrollByPage(-1);
            } else if (event.key === "ArrowRight") {
              event.preventDefault();
              scrollByPage(1);
            }
          }}
          role="region"
          aria-roledescription="carousel"
          aria-label={`${title} carousel`}
          tabIndex={0}
          className="no-scrollbar flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain scroll-smooth pb-2 pt-1 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E50936]"
        >
          {children}
        </div>

        {canRight && (
          <div className="pointer-events-none absolute inset-y-0 right-0 z-20 hidden w-14 items-center justify-end bg-gradient-to-l from-[#08090D] via-[#08090D]/75 to-transparent pr-1 opacity-0 transition-opacity duration-200 md:flex md:group-hover/rail:opacity-100">
            <button
              type="button"
              onClick={() => scrollByPage(1)}
              aria-label={`Scroll ${title} right`}
              className="pointer-events-auto focus-ring flex h-11 w-9 items-center justify-center rounded-xl border border-white/20 bg-black/75 text-white shadow-2xl backdrop-blur-md transition-all hover:scale-105 hover:border-[#E50936] hover:bg-[#E50936]"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

export function PosterRow({
  title,
  subtitle,
  items,
  seeAllHref,
  isVipSection = false,
  renderActions
}: {
  title: string;
  subtitle?: string;
  items: CatalogueItem[];
  seeAllHref?: string;
  isVipSection?: boolean;
  renderActions?: (item: CatalogueItem) => React.ReactNode;
}) {
  if (!items.length) return null;

  return (
    <HorizontalSliderRail
      title={title}
      subtitle={subtitle}
      count={items.length}
      seeAllHref={seeAllHref}
      isVipSection={isVipSection}
    >
      {items.map((item) => (
        <div
          key={item.link}
          className="w-[106px] flex-none snap-start sm:w-[126px] md:w-[144px] lg:w-[152px]"
        >
          <PosterCard item={item} />
          {renderActions ? <div className="mt-1 min-w-0">{renderActions(item)}</div> : null}
        </div>
      ))}
    </HorizontalSliderRail>
  );
}
