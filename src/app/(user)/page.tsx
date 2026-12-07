"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Compass, Crown, Info, Play, Sparkles, Star, ThumbsDown, ThumbsUp, X } from "lucide-react";
import type { CatalogueItem, HomeResponse } from "@/lib/schemas/catalogue";
import { useAuth } from "@/lib/client/auth-context";
import { fetchHomeWithFallback } from "@/lib/client/catalogue-fetch";
import { useLibrary } from "@/lib/client/library-store";
import {
  applyRecommendationFeedback,
  normalizeRecommendationFeedback,
  restoreHiddenRecommendations,
  scoreRecommendation
} from "@/lib/recommendation-feedback";
import { cleanDisplayTitle, isAdultCatalogueItem, isSeriesType, mediaTypeLabel, shortQuality } from "@/lib/utils";
import { HorizontalSliderRail, PosterRow } from "@/components/shared/poster-row";
import { Button, ErrorBanner, SkeletonCard } from "@/components/shared/ui";

function OttLogoThumb({ name, logoUrl }: { name: string; logoUrl: string }) {
  const [broken, setBroken] = useState(false);
  if (!logoUrl || broken) {
    return (
      <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg bg-[#181B25] text-xs font-bold text-white">
        {name.slice(0, 2).toUpperCase()}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={logoUrl}
      alt={name}
      onError={() => setBroken(true)}
      className="h-8 w-8 flex-none rounded-lg bg-white/5 object-contain p-1"
    />
  );
}

export default function HomePage() {
  const { user, appConfig, authFetch, openAuthModal } = useAuth();
  const { watchlist, progress, prefs, removeProgress, updatePrefs } = useLibrary();
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [showWelcomeBar, setShowWelcomeBar] = useState(false);
  const touchStartX = useRef<number | null>(null);

  useEffect(() => {
    if (!user && typeof window !== "undefined") {
      if (localStorage.getItem("cinedheu:v2:welcomeDismissed") !== "1") {
        setShowWelcomeBar(true);
      }
    } else {
      setShowWelcomeBar(false);
    }
  }, [user]);

  const { data, isLoading, error, refetch } = useQuery<HomeResponse & { stale?: boolean }>({
    queryKey: ["catalogue-home", Boolean(user)],
    queryFn: () => fetchHomeWithFallback(null, { fetcher: user ? authFetch : fetch })
  });

  const sections = (data?.sections || []).filter(
    (s) => prefs.showAdult || !isAdultCatalogueItem(s.title, s.title)
  );
  const pinnedPool = sections.flatMap((s) => s.items).filter((i) => i.isPinned || i.featured);
  const heroPool = (pinnedPool.length ? pinnedPool : sections.flatMap((s) => s.items)).slice(0, 5);

  useEffect(() => {
    if (heroPool.length <= 1 || heroPaused || prefs.reduceMotion) return;
    const timer = setInterval(() => {
      setHeroIndex((idx) => (idx + 1) % heroPool.length);
    }, 6000);
    return () => clearInterval(timer);
  }, [heroPool.length, heroPaused, prefs.reduceMotion]);

  const continueWatching = progress
    .filter((p) => p.watched !== true && p.durationMs > 0 && p.positionMs / p.durationMs < 0.95 && p.positionMs > 10000)
    .slice(0, 10);

  const recommendationFeedback = normalizeRecommendationFeedback(prefs);
  const hiddenRecommendationLinks = recommendationFeedback.hiddenRecommendationLinks;
  const likedRecommendationLinks = recommendationFeedback.likedRecommendationLinks;

  const recommendedForYou = useMemo(() => {
    const historyTokens = new Set<string>();
    const watchedLinks = new Set<string>();
    const hiddenLinks = new Set(hiddenRecommendationLinks);
    const likedLinks = new Set(likedRecommendationLinks);
    const likedTokens = new Set<string>();

    const addTokens = (value: string, target: Set<string>, minLength = 0) => {
      value.split(/[,/|]+/).forEach((tok) => {
        const clean = tok.trim().toLowerCase();
        if (clean.length > minLength) target.add(clean);
      });
    };

    progress.forEach((p) => {
      if (p.contentUrl) watchedLinks.add(p.contentUrl);
      if (p.mediaType) historyTokens.add(p.mediaType.toLowerCase());
    });
    watchlist.forEach((w) => {
      if (w.contentUrl) watchedLinks.add(w.contentUrl);
      if (w.mediaType) historyTokens.add(w.mediaType.toLowerCase());
      if (w.language) addTokens(w.language, historyTokens, 2);
    });

    const allItems = sections.flatMap((sec) => sec.items);
    const likedItems = allItems.filter((item) => likedLinks.has(item.link));
    for (const item of likedItems) {
      if (item.type) {
        const type = item.type.toLowerCase();
        historyTokens.add(type);
        likedTokens.add(type);
      }
      if (item.language) {
        addTokens(item.language, historyTokens, 2);
        addTokens(item.language, likedTokens, 2);
      }
    }

    if (!historyTokens.size) return [];

    const candidates = new Map<string, { item: CatalogueItem; score: number }>();
    for (const sec of sections) {
      for (const item of sec.items) {
        if (watchedLinks.has(item.link) || hiddenLinks.has(item.link)) continue;
        const score = scoreRecommendation(item, historyTokens, likedTokens);
        if (score > 0 && !candidates.has(item.link)) {
          candidates.set(item.link, { item, score });
        }
      }
    }
    return Array.from(candidates.values())
      .sort((a, b) => b.score - a.score)
      .slice(0, 15)
      .map((x) => x.item);
  }, [sections, progress, watchlist, hiddenRecommendationLinks, likedRecommendationLinks]);

  const promo = appConfig?.promoBanner;

  if (isLoading) {
    return (
      <div className="space-y-8">
        <div className="h-[340px] w-full animate-pulse rounded-3xl bg-[#11131A] md:h-[440px]" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 md:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <ErrorBanner
        title="Catalogue unreachable"
        message={error instanceof Error ? error.message : "Could not load home catalogue."}
        onRetry={() => refetch()}
      />
    );
  }

  const activeHero: CatalogueItem | undefined = heroPool[heroIndex % Math.max(1, heroPool.length)];

  return (
    <div className="space-y-8">
      {data?.stale && (
        <div className="flex items-center justify-between rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 px-4 py-2 text-xs text-[#FCD34D]">
          <span>Showing cached catalogue while offline or upstream is busy.</span>
          <button type="button" onClick={() => refetch()} className="font-bold underline">
            Retry
          </button>
        </div>
      )}

      {showWelcomeBar && !user && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/15 bg-gradient-to-r from-[#181B25] via-[#11131A] to-[#181B25] p-4">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Sparkles className="h-4 w-4 text-[#E50936]" />
              <span>Welcome to NovaFilm</span>
            </div>
            <p className="text-xs text-[#A1A1AA]">
              Browse the full catalogue as a guest, or sign in to sync your watchlist, reviews, notifications, and VIP membership.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                localStorage.setItem("cinedheu:v2:welcomeDismissed", "1");
                setShowWelcomeBar(false);
              }}
            >
              <Compass className="h-3.5 w-3.5" /> Continue as Guest
            </Button>
            <Button size="sm" variant="secondary" onClick={() => openAuthModal({ mode: "signin" })}>
              Sign in
            </Button>
            <Button size="sm" onClick={() => openAuthModal({ mode: "register" })}>
              Create account
            </Button>
          </div>
        </div>
      )}

      {/* Netflix-Style Hero Billboard Slider */}
      {activeHero && (
        <section
          aria-label="Featured titles"
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onTouchStart={(e) => {
            touchStartX.current = e.touches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            if (touchStartX.current === null || heroPool.length <= 1) return;
            const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
            touchStartX.current = null;
            if (Math.abs(dx) >= 40) {
              setHeroIndex((i) => (dx < 0 ? (i + 1) % heroPool.length : (i - 1 + heroPool.length) % heroPool.length));
            }
          }}
          className="group/hero relative overflow-hidden rounded-2xl border border-white/15 bg-[#0C0D14] shadow-[0_24px_60px_rgba(0,0,0,0.8)] md:rounded-3xl"
        >
          <div className="relative min-h-[380px] sm:min-h-[420px] md:min-h-[480px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={activeHero.link}
              src={activeHero.backdrop || activeHero.image}
              alt={cleanDisplayTitle(activeHero.title)}
              className="absolute inset-0 h-full w-full object-cover object-top opacity-65 transition-all duration-700 md:group-hover/hero:scale-[1.02]"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#08090D] via-[#08090D]/80 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#08090D] via-[#08090D]/40 to-black/30" />

            {/* Desktop hover edge chevrons */}
            {heroPool.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous slide"
                  onClick={() => setHeroIndex((i) => (i - 1 + heroPool.length) % heroPool.length)}
                  className="focus-ring absolute left-3 top-1/2 z-20 hidden h-11 w-10 -translate-y-1/2 items-center justify-center rounded-xl border border-white/15 bg-black/55 text-white opacity-0 backdrop-blur-md transition-all hover:border-[#E50936] hover:bg-[#E50936] md:flex md:group-hover/hero:opacity-100"
                >
                  <ChevronLeft className="h-5 w-5" />
                </button>
                <button
                  type="button"
                  aria-label="Next slide"
                  onClick={() => setHeroIndex((i) => (i + 1) % heroPool.length)}
                  className="focus-ring absolute right-3 top-1/2 z-20 hidden h-11 w-10 -translate-y-1/2 items-center justify-center rounded-xl border border-white/15 bg-black/55 text-white opacity-0 backdrop-blur-md transition-all hover:border-[#E50936] hover:bg-[#E50936] md:flex md:group-hover/hero:opacity-100"
                >
                  <ChevronRight className="h-5 w-5" />
                </button>
              </>
            )}

            <div className="relative z-10 flex min-h-[380px] flex-col justify-end p-5 sm:min-h-[420px] sm:p-7 md:min-h-[480px] md:px-14 md:pb-8 md:pt-12">
              <div className="max-w-2xl">
                <div className="mb-2.5 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-md bg-[#E50936] px-2 py-0.5 text-[10px] font-black uppercase tracking-widest text-white shadow">
                    N · {isSeriesType(activeHero.type) ? "Series" : "Featured"}
                  </span>
                  {activeHero.accessLevel === "vip_only" && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#FBBF24] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wide text-black">
                      <Crown className="h-3 w-3" /> VIP
                    </span>
                  )}
                  {activeHero.quality && (
                    <span className="rounded-md border border-white/15 bg-black/50 px-2 py-0.5 text-[11px] font-bold text-white backdrop-blur-sm">
                      {shortQuality(activeHero.quality)}
                    </span>
                  )}
                  {activeHero.type && (
                    <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-[#D4D4D8]">
                      {mediaTypeLabel(activeHero.type)}
                    </span>
                  )}
                  {activeHero.rating && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-0.5 text-[11px] font-bold text-[#FBBF24]">
                      <Star className="h-3 w-3 fill-current" /> {activeHero.rating}
                    </span>
                  )}
                </div>

                <h1 className="font-display text-2xl font-black leading-tight tracking-tight text-white sm:text-3xl md:text-5xl">
                  {cleanDisplayTitle(activeHero.title)}
                </h1>
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#D4D4D8] md:text-sm">
                  {activeHero.synopsis || activeHero.uploadTime || "Stream in HD on NovaFilm."}
                </p>

                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <Link
                    href={
                      isSeriesType(activeHero.type)
                        ? `/details?url=${encodeURIComponent(activeHero.link)}`
                        : `/watch?url=${encodeURIComponent(activeHero.link)}&title=${encodeURIComponent(activeHero.title)}`
                    }
                  >
                    <button
                      type="button"
                      className="focus-ring inline-flex h-10 items-center gap-2 rounded-xl bg-white px-5 text-sm font-extrabold text-black shadow-xl transition-transform hover:scale-[1.02] hover:bg-white/90 sm:h-11"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      {isSeriesType(activeHero.type) ? "View Episodes" : "Play Now"}
                    </button>
                  </Link>
                  <Link href={`/details?url=${encodeURIComponent(activeHero.link)}`}>
                    <button
                      type="button"
                      className="focus-ring inline-flex h-10 items-center gap-2 rounded-xl border border-white/20 bg-white/15 px-4 text-sm font-bold text-white backdrop-blur-md transition-colors hover:bg-white/25 sm:h-11"
                    >
                      <Info className="h-4 w-4" /> More Info
                    </button>
                  </Link>
                </div>
              </div>

              {/* Dedicated non-overlapping Netflix-style bottom slider controls */}
              {heroPool.length > 1 && (
                <div className="mt-5 flex items-center justify-between gap-3 border-t border-white/10 pt-3">
                  <div className="flex flex-1 items-center gap-1.5" role="tablist" aria-label="Featured slides">
                    {heroPool.map((item, idx) => {
                      const activeSlide = idx === heroIndex % heroPool.length;
                      return (
                        <button
                          key={item.link}
                          type="button"
                          role="tab"
                          aria-selected={activeSlide}
                          aria-label={`Slide ${idx + 1}`}
                          onClick={() => setHeroIndex(idx)}
                          className={`h-1 rounded-full transition-all duration-300 ${
                            activeSlide ? "w-9 bg-[#E50936]" : "w-4 bg-white/30 hover:bg-white/60"
                          }`}
                        />
                      );
                    })}
                    <span className="ml-2 text-[11px] font-semibold tabular-nums text-[#A1A1AA]">
                      {(heroIndex % heroPool.length) + 1} / {heroPool.length}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Previous slide"
                      onClick={() => setHeroIndex((i) => (i - 1 + heroPool.length) % heroPool.length)}
                      className="focus-ring flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white backdrop-blur-sm transition-colors hover:border-[#E50936] hover:bg-[#E50936]"
                    >
                      <ChevronLeft className="h-4 w-4" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next slide"
                      onClick={() => setHeroIndex((i) => (i + 1) % heroPool.length)}
                      className="focus-ring flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/65 text-white backdrop-blur-sm transition-colors hover:border-[#E50936] hover:bg-[#E50936]"
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {/* OTT Platforms Slider */}
      {data?.ottPlatforms && data.ottPlatforms.length > 0 && (
        <HorizontalSliderRail
          title="OTT Platforms"
          count={data.ottPlatforms.length}
          seeAllHref="/browse"
          seeAllLabel="Browse all"
        >
          {data.ottPlatforms.map((ott) => (
            <Link
              key={ott.slug}
              href={`/browse?ott=${encodeURIComponent(ott.slug)}&title=${encodeURIComponent(ott.name)}`}
              className="group relative flex w-40 flex-none snap-start items-center gap-3 rounded-xl border border-white/10 bg-gradient-to-br from-[#141724] to-[#0E1018] p-3 transition-all duration-200 hover:-translate-y-0.5 hover:border-[#E50936]/55 hover:shadow-[0_10px_24px_rgba(229,9,54,0.18)]"
            >
              <OttLogoThumb name={ott.name} logoUrl={ott.logoUrl} />
              <div className="min-w-0">
                <div className="truncate text-xs font-bold text-white group-hover:text-white">{ott.name}</div>
                <div className="text-[10px] text-[#71717A]">
                  {ott.accessLevel === "vip_only" ? (
                    <span className="font-bold text-[#FBBF24]">VIP Exclusive</span>
                  ) : (
                    "Browse titles"
                  )}
                </div>
              </div>
            </Link>
          ))}
        </HorizontalSliderRail>
      )}

      {/* Continue Watching Slider */}
      {continueWatching.length > 0 && (
        <HorizontalSliderRail
          title="Continue Watching"
          count={continueWatching.length}
          seeAllHref="/history"
          seeAllLabel="View history"
        >
          {continueWatching.map((p) => {
            const pct = Math.min(100, Math.round((p.positionMs / Math.max(1, p.durationMs)) * 100));
            return (
              <div
                key={p.progressKey}
                className="group relative w-52 flex-none snap-start overflow-hidden rounded-xl border border-white/10 bg-[#12141E] transition-all duration-300 hover:-translate-y-1 hover:border-white/30 hover:shadow-[0_14px_30px_rgba(0,0,0,0.85)] sm:w-60"
              >
                <Link
                  href={`/watch?url=${encodeURIComponent(p.contentUrl)}${p.episodeId ? `&ep=${encodeURIComponent(p.episodeId)}` : ""}&title=${encodeURIComponent(p.title)}`}
                  className="block"
                >
                  <div className="relative aspect-video w-full bg-[#181B25]">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={p.backdropUrl || p.posterUrl}
                      alt={p.title}
                      className="h-full w-full object-cover opacity-85 transition-transform duration-500 group-hover:scale-105 group-hover:opacity-100"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/30">
                      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-black shadow-xl transition-transform group-hover:scale-110">
                        <Play className="h-3.5 w-3.5 fill-current" />
                      </span>
                    </div>
                    <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/25">
                      <div className="h-full bg-[#E50936]" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                  <div className="p-2.5">
                    <div className="truncate text-[11px] font-bold text-white sm:text-xs">{p.title}</div>
                    <div className="truncate text-[10px] text-[#71717A] sm:text-[11px]">
                      {p.subtitle || `${pct}% watched`}
                    </div>
                  </div>
                </Link>
                <button
                  type="button"
                  aria-label={`Remove ${p.title}`}
                  onClick={() => removeProgress(p.progressKey)}
                  className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/75 text-white opacity-85 hover:bg-black"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            );
          })}
        </HorizontalSliderRail>
      )}

      {/* Admin Custom Spotlight / Promo Banner */}
      {promo?.enabled && promo.title && (
        <section className="relative overflow-hidden rounded-2xl border border-[#FBBF24]/30 bg-gradient-to-r from-[#1A121D] via-[#121420] to-[#191528] p-5 shadow-xl sm:p-6">
          {promo.imageUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={promo.imageUrl}
              alt={promo.title}
              className="pointer-events-none absolute inset-0 h-full w-full object-cover opacity-20"
            />
          )}
          <div className="relative z-10 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="space-y-1">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FBBF24]/20 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-[#FBBF24]">
                <Sparkles className="h-3 w-3" /> {promo.eyebrow || "Spotlight"}
              </span>
              <h2 className="font-display text-lg font-extrabold text-white sm:text-xl">{promo.title}</h2>
              {promo.subtitle && <p className="max-w-2xl text-xs text-[#D4D4D8]">{promo.subtitle}</p>}
            </div>
            <Link href={promo.ctaHref || "/vip"} className="flex-none">
              <Button size="sm" variant="gold">
                {promo.ctaLabel || "Explore Now"}
              </Button>
            </Link>
          </div>
        </section>
      )}

      {/* Personalized Recommendations */}
      {(recommendedForYou.length > 0 || hiddenRecommendationLinks.length > 0) && (
        <div className="space-y-2">
          {recommendedForYou.length > 0 ? (
            <PosterRow
              title="Recommended For You"
              subtitle="Picked from your watch history, bookmarks & feedback"
              items={recommendedForYou}
              seeAllHref="/browse"
              renderActions={(item) => {
                const liked = likedRecommendationLinks.includes(item.link);
                return (
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      onClick={() => updatePrefs(applyRecommendationFeedback(recommendationFeedback, item.link, "more_like_this"))}
                      aria-label={`More like ${item.title}`}
                      aria-pressed={liked}
                      className={`flex items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-[9px] font-bold transition ${
                        liked
                          ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-300"
                          : "border-white/10 bg-white/5 text-[#A1A1AA] hover:text-white"
                      }`}
                    >
                      <ThumbsUp className="h-3 w-3" /> More
                    </button>
                    <button
                      type="button"
                      onClick={() => updatePrefs(applyRecommendationFeedback(recommendationFeedback, item.link, "not_interested"))}
                      aria-label={`Not interested in ${item.title}`}
                      className="flex items-center justify-center gap-1 rounded-lg border border-white/10 bg-white/5 px-1.5 py-1.5 text-[9px] font-bold text-[#A1A1AA] transition hover:border-red-500/40 hover:text-red-300"
                    >
                      <ThumbsDown className="h-3 w-3" /> Skip
                    </button>
                  </div>
                );
              }}
            />
          ) : (
            <section className="space-y-2.5">
              <h2 className="font-display text-lg font-extrabold tracking-tight text-white md:text-xl">Recommended For You</h2>
              <p className="rounded-xl border border-dashed border-white/10 p-4 text-xs text-[#A1A1AA]">
                No current recommendations. Restore hidden titles or mark some titles as More Like This.
              </p>
            </section>
          )}
          {hiddenRecommendationLinks.length > 0 && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => updatePrefs(restoreHiddenRecommendations(recommendationFeedback))}
                className="text-[11px] font-semibold text-[#A1A1AA] hover:text-[#E50936] hover:underline"
              >
                Restore hidden ({hiddenRecommendationLinks.length})
              </button>
            </div>
          )}
        </div>
      )}

      {/* Catalogue Sections */}
      {sections.map((sec) => (
        <PosterRow
          key={sec.id}
          title={sec.title}
          items={sec.items}
          isVipSection={sec.accessLevel === "vip_only"}
          seeAllHref={
            sec.viewMore
              ? `/browse?url=${encodeURIComponent(sec.viewMore)}&title=${encodeURIComponent(sec.title)}`
              : `/browse?section=${encodeURIComponent(sec.id)}&title=${encodeURIComponent(sec.title)}`
          }
        />
      ))}
    </div>
  );
}
