"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Crown, Info, Pause, Play, Star } from "lucide-react";
import type { CatalogueItem } from "@/lib/schemas/catalogue";
import { stepSlideIndex, wrapSlideIndex } from "@/lib/carousel";
import { cleanDisplayTitle, isSeriesType, mediaTypeLabel, shortQuality } from "@/lib/utils";

const AUTOPLAY_MS = 7000;

export function HomeHeroSlider({
  items,
  reduceMotion = false
}: {
  items: CatalogueItem[];
  reduceMotion?: boolean;
}) {
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const [userPaused, setUserPaused] = useState(false);
  const [systemReducedMotion, setSystemReducedMotion] = useState(false);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const motionReduced = reduceMotion || systemReducedMotion;
  const activeIndex = wrapSlideIndex(index, items.length);
  const active = items[activeIndex];
  const paused = hovered || focusWithin || userPaused || motionReduced;
  const canRotate = items.length > 1 && !motionReduced;

  useEffect(() => {
    const query = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    if (!query) return;
    setSystemReducedMotion(query.matches);
    const onChange = (event: MediaQueryListEvent) => setSystemReducedMotion(event.matches);
    query.addEventListener?.("change", onChange);
    return () => query.removeEventListener?.("change", onChange);
  }, []);

  const goTo = useCallback(
    (next: number) => setIndex(wrapSlideIndex(next, items.length)),
    [items.length]
  );

  useEffect(() => {
    setIndex((current) => wrapSlideIndex(current, items.length));
  }, [items.length]);

  // Reset the countdown whenever the slide changes or rotation is paused, so a
  // manual swipe/arrow click always gets a full reading window.
  useEffect(() => {
    if (!canRotate || paused) return;
    const timer = window.setTimeout(() => {
      setIndex((current) => stepSlideIndex(current, items.length, 1));
    }, AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [canRotate, paused, items.length, index]);

  if (!active) return null;

  const previousTitle = items[wrapSlideIndex(activeIndex - 1, items.length)];
  const nextTitle = items[wrapSlideIndex(activeIndex + 1, items.length)];

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (items.length <= 1) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      goTo(activeIndex - 1);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      goTo(activeIndex + 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      goTo(0);
    } else if (event.key === "End") {
      event.preventDefault();
      goTo(items.length - 1);
    }
  };

  const onTouchStart = (event: React.TouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    touchStartRef.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
    setHovered(true);
  };

  const onTouchEnd = (event: React.TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    setHovered(false);
    const touch = event.changedTouches[0];
    if (!start || !touch || items.length <= 1) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    // Only treat clearly horizontal gestures as slide changes so vertical page
    // scrolling on mobile is never hijacked.
    if (Math.abs(dx) >= 45 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      goTo(activeIndex + (dx < 0 ? 1 : -1));
    }
  };

  return (
    <section
      aria-label="Featured titles"
      aria-roledescription="carousel"
      onKeyDown={onKeyDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocusCapture={(event) => {
        // Pause for keyboard focus, but don't stop rotation just because a
        // pointer click left focus on one of the carousel buttons.
        if ((event.target as HTMLElement).matches?.(":focus-visible")) setFocusWithin(true);
      }}
      onBlurCapture={(event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !event.currentTarget.contains(next)) setFocusWithin(false);
      }}
      onTouchStart={onTouchStart}
      onTouchEnd={onTouchEnd}
      onTouchCancel={() => {
        touchStartRef.current = null;
        setHovered(false);
      }}
      className="group/hero relative touch-pan-y overflow-hidden rounded-2xl border border-white/15 bg-[#0C0D14] shadow-[0_24px_60px_rgba(0,0,0,0.8)] md:rounded-3xl"
    >
      <div className="relative min-h-[380px] sm:min-h-[420px] md:min-h-[480px]">
        {/* Stacked backdrops crossfade instead of hard-swapping on every tick. */}
        {items.map((item, idx) => {
          const isActive = idx === activeIndex;
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              key={item.link}
              src={item.backdrop || item.image}
              alt=""
              aria-hidden="true"
              draggable={false}
              loading={idx === 0 ? "eager" : "lazy"}
              decoding="async"
              className={`pointer-events-none absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-700 ease-out ${
                isActive ? "opacity-65" : "opacity-0"
              } ${isActive && !motionReduced ? "hero-kenburns" : ""}`}
            />
          );
        })}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#08090D] via-[#08090D]/80 to-transparent" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#08090D] via-[#08090D]/40 to-black/30" />

        {/* Desktop hover edge chevrons */}
        {items.length > 1 && (
          <>
            <button
              type="button"
              aria-label={`Previous featured title${previousTitle ? `: ${cleanDisplayTitle(previousTitle.title)}` : ""}`}
              onClick={() => goTo(activeIndex - 1)}
              className="focus-ring absolute left-3 top-1/2 z-20 hidden h-11 w-10 -translate-y-1/2 items-center justify-center rounded-xl border border-white/15 bg-black/55 text-white opacity-0 backdrop-blur-md transition-all hover:border-[#E50936] hover:bg-[#E50936] focus-visible:opacity-100 md:flex md:group-hover/hero:opacity-100"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
            <button
              type="button"
              aria-label={`Next featured title${nextTitle ? `: ${cleanDisplayTitle(nextTitle.title)}` : ""}`}
              onClick={() => goTo(activeIndex + 1)}
              className="focus-ring absolute right-3 top-1/2 z-20 hidden h-11 w-10 -translate-y-1/2 items-center justify-center rounded-xl border border-white/15 bg-black/55 text-white opacity-0 backdrop-blur-md transition-all hover:border-[#E50936] hover:bg-[#E50936] focus-visible:opacity-100 md:flex md:group-hover/hero:opacity-100"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          </>
        )}

        <div className="relative z-10 flex min-h-[380px] flex-col justify-end p-5 sm:min-h-[420px] sm:p-7 md:min-h-[480px] md:px-14 md:pb-8 md:pt-12">
          <div key={active.link} className="hero-copy-in max-w-2xl">
            <div className="mb-2.5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-md bg-[#E50936] px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-white shadow">
                N · {isSeriesType(active.type) ? "Series" : "Featured"}
              </span>
              {active.accessLevel === "vip_only" && (
                <span className="inline-flex items-center gap-1 rounded-md bg-[#FBBF24] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-black">
                  <Crown className="h-3 w-3" /> VIP
                </span>
              )}
              {active.quality && (
                <span className="rounded-md border border-white/15 bg-black/50 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm">
                  {shortQuality(active.quality)}
                </span>
              )}
              {active.type && (
                <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-[#D4D4D8]">
                  {mediaTypeLabel(active.type)}
                </span>
              )}
              {active.rating && (
                <span className="inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-bold text-[#FBBF24]">
                  <Star className="h-3 w-3 fill-current" /> {active.rating}
                </span>
              )}
            </div>

            <h1 className="font-display text-2xl font-black leading-tight tracking-tight text-white sm:text-3xl md:text-5xl">
              {cleanDisplayTitle(active.title)}
            </h1>
            <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#D4D4D8] md:text-sm">
              {active.synopsis || active.uploadTime || "Stream in HD on NovaFilm."}
            </p>

            <div className="mt-5 flex flex-wrap items-center gap-2.5">
              <Link
                href={
                  isSeriesType(active.type)
                    ? `/details?url=${encodeURIComponent(active.link)}`
                    : `/watch?url=${encodeURIComponent(active.link)}&title=${encodeURIComponent(active.title)}`
                }
                className="focus-ring inline-flex h-10 items-center gap-2 rounded-xl bg-white px-5 text-sm font-extrabold text-black shadow-xl transition-transform hover:scale-[1.02] hover:bg-white/90 sm:h-11"
              >
                <Play className="h-4 w-4 fill-current" />
                {isSeriesType(active.type) ? "View Episodes" : "Play Now"}
              </Link>
              <Link
                href={`/details?url=${encodeURIComponent(active.link)}`}
                className="focus-ring inline-flex h-10 items-center gap-2 rounded-xl border border-white/20 bg-white/15 px-4 text-sm font-bold text-white backdrop-blur-md transition-colors hover:bg-white/25 sm:h-11"
              >
                <Info className="h-4 w-4" /> More Info
              </Link>
            </div>
          </div>

          {/* Dedicated non-overlapping Netflix-style bottom slider controls */}
          {items.length > 1 && (
            <div className="mt-5 flex items-center justify-between gap-2 border-t border-white/10 pt-3">
              <div className="flex flex-1 items-center gap-0.5" role="group" aria-label="Featured slides">
                {items.map((item, idx) => {
                  const isActive = idx === activeIndex;
                  return (
                    <button
                      key={item.link}
                      type="button"
                      aria-label={`Show slide ${idx + 1} of ${items.length}: ${cleanDisplayTitle(item.title)}`}
                      aria-current={isActive ? "true" : undefined}
                      onClick={() => goTo(idx)}
                      className="focus-ring group/dot flex h-7 items-center px-0.5"
                    >
                      <span
                        className={`relative block h-[3px] overflow-hidden rounded-full transition-all duration-300 ${
                          isActive
                            ? "w-10 bg-white/25"
                            : "w-4 bg-white/30 group-hover/dot:bg-white/60"
                        }`}
                      >
                        {isActive &&
                          (paused ? (
                            <span className="absolute inset-0 rounded-full bg-[#E50936]" />
                          ) : (
                            <span
                              key={`${activeIndex}-progress`}
                              className="hero-progress absolute inset-0 rounded-full bg-[#E50936]"
                              style={{ animationDuration: `${AUTOPLAY_MS}ms` }}
                            />
                          ))}
                      </span>
                    </button>
                  );
                })}
                <span className="ml-2 hidden text-[11px] font-semibold tabular-nums text-[#A1A1AA] min-[400px]:inline">
                  {activeIndex + 1} / {items.length}
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                {canRotate && (
                  <button
                    type="button"
                    aria-label={userPaused ? "Resume featured rotation" : "Pause featured rotation"}
                    aria-pressed={userPaused}
                    onClick={() => setUserPaused((value) => !value)}
                    className="focus-ring flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white backdrop-blur-sm transition-colors hover:border-[#E50936] hover:bg-[#E50936]"
                  >
                    {userPaused ? <Play className="h-3.5 w-3.5 fill-current" /> : <Pause className="h-3.5 w-3.5" />}
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Previous slide"
                  onClick={() => goTo(activeIndex - 1)}
                  className="focus-ring flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white backdrop-blur-sm transition-colors hover:border-[#E50936] hover:bg-[#E50936]"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next slide"
                  onClick={() => goTo(activeIndex + 1)}
                  className="focus-ring flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white backdrop-blur-sm transition-colors hover:border-[#E50936] hover:bg-[#E50936]"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}

          <p className="sr-only" aria-live={paused ? "polite" : "off"}>
            Slide {activeIndex + 1} of {items.length}: {cleanDisplayTitle(active.title)}
          </p>
        </div>
      </div>
    </section>
  );
}
