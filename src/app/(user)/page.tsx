"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, ChevronLeft, ChevronRight, Compass, Crown, Info, Play, Sparkles, Star, X } from "lucide-react";
import type { CatalogueItem, HomeResponse } from "@/lib/schemas/catalogue";
import { useAuth } from "@/lib/client/auth-context";
import { fetchHomeWithFallback } from "@/lib/client/catalogue-fetch";
import { useLibrary } from "@/lib/client/library-store";
import { cleanDisplayTitle, isAdultCatalogueItem, isSeriesType, mediaTypeLabel, shortQuality } from "@/lib/utils";
import { PosterRow } from "@/components/shared/poster-row";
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
  const { user, openAuthModal } = useAuth();
  const { progress, prefs, removeProgress } = useLibrary();
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [showWelcomeBar, setShowWelcomeBar] = useState(false);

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
    queryKey: ["catalogue-home"],
    queryFn: () => fetchHomeWithFallback(null)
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
    .filter((p) => p.durationMs > 0 && p.positionMs / p.durationMs < 0.95 && p.positionMs > 10000)
    .slice(0, 10);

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
              <span>Welcome to CineDheu</span>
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

      {/* Hero Carousel */}
      {activeHero && (
        <section
          aria-label="Featured titles"
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#11131A] shadow-2xl"
        >
          <div className="relative min-h-[340px] md:min-h-[430px]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={activeHero.backdrop || activeHero.image}
              alt={cleanDisplayTitle(activeHero.title)}
              className="absolute inset-0 h-full w-full object-cover opacity-55"
            />
            <div className="absolute inset-0 bg-gradient-to-r from-[#08090D] via-[#08090D]/80 to-transparent" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#08090D] via-transparent to-black/30" />

            <div className="relative z-10 flex min-h-[340px] max-w-2xl flex-col justify-end p-6 md:min-h-[430px] md:p-10">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E50936]/20 px-2.5 py-0.5 text-[11px] font-bold text-[#FF6B86]">
                  Featured
                </span>
                {activeHero.accessLevel === "vip_only" && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FBBF24] px-2.5 py-0.5 text-[11px] font-extrabold text-black">
                    <Crown className="h-3 w-3" /> VIP Only
                  </span>
                )}
                {activeHero.quality && (
                  <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-bold text-white">
                    {shortQuality(activeHero.quality)}
                  </span>
                )}
                {activeHero.type && (
                  <span className="rounded-md bg-white/10 px-2 py-0.5 text-[11px] font-semibold text-[#A1A1AA]">
                    {mediaTypeLabel(activeHero.type)}
                  </span>
                )}
                {activeHero.rating && (
                  <span className="inline-flex items-center gap-1 rounded-md bg-black/50 px-2 py-0.5 text-[11px] font-bold text-[#FBBF24]">
                    <Star className="h-3 w-3 fill-current" /> {activeHero.rating}
                  </span>
                )}
              </div>

              <h1 className="font-display text-2xl font-extrabold leading-tight text-white md:text-4xl">
                {cleanDisplayTitle(activeHero.title)}
              </h1>
              <p className="mt-2 line-clamp-2 text-xs text-[#A1A1AA] md:text-sm">
                {activeHero.synopsis || activeHero.uploadTime || "Stream on CineDheu."}
              </p>

              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Link
                  href={
                    isSeriesType(activeHero.type)
                      ? `/details?url=${encodeURIComponent(activeHero.link)}`
                      : `/watch?url=${encodeURIComponent(activeHero.link)}&title=${encodeURIComponent(activeHero.title)}`
                  }
                >
                  <Button size="lg">
                    <Play className="h-4 w-4 fill-current" />
                    {isSeriesType(activeHero.type) ? "View Episodes" : "Play Now"}
                  </Button>
                </Link>
                <Link href={`/details?url=${encodeURIComponent(activeHero.link)}`}>
                  <Button variant="secondary" size="lg">
                    <Info className="h-4 w-4" /> More Info
                  </Button>
                </Link>
              </div>
            </div>

            {heroPool.length > 1 && (
              <div className="absolute bottom-5 right-5 z-20 flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous slide"
                  onClick={() => setHeroIndex((i) => (i - 1 + heroPool.length) % heroPool.length)}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white hover:bg-black/85"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="flex items-center gap-1.5">
                  {heroPool.map((item, idx) => (
                    <button
                      key={item.link}
                      type="button"
                      aria-label={`Slide ${idx + 1}`}
                      onClick={() => setHeroIndex(idx)}
                      className={`h-2 rounded-full transition-all ${
                        idx === heroIndex ? "w-6 bg-[#E50936]" : "w-2 bg-white/40 hover:bg-white/70"
                      }`}
                    />
                  ))}
                </div>
                <button
                  type="button"
                  aria-label="Next slide"
                  onClick={() => setHeroIndex((i) => (i + 1) % heroPool.length)}
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/20 bg-black/60 text-white hover:bg-black/85"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Genres & Languages */}
      {(data?.genres?.length || data?.languages?.length) && (
        <section className="space-y-3">
          <h2 className="font-display text-base font-bold text-white">Explore Genres &amp; Languages</h2>
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            {data?.genres?.map((g) => (
              <Link
                key={g.url}
                href={`/browse?url=${encodeURIComponent(g.url)}&title=${encodeURIComponent(g.name)}`}
                className="inline-flex flex-none items-center gap-1.5 rounded-full border border-white/10 bg-[#11131A] px-3.5 py-1.5 text-xs font-semibold text-[#E4E4E7] hover:border-[#E50936]/50 hover:text-white"
              >
                {g.accessLevel === "vip_only" && <Crown className="h-3 w-3 text-[#FBBF24]" />}
                <span>{g.name}</span>
              </Link>
            ))}
          </div>
          {data?.languages && data.languages.length > 0 && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {data.languages.map((l) => (
                <Link
                  key={l.url}
                  href={`/browse?url=${encodeURIComponent(l.url)}&title=${encodeURIComponent(l.name)}`}
                  className="inline-flex flex-none items-center gap-1.5 rounded-full border border-white/10 bg-[#181B25] px-3 py-1 text-[11px] font-medium text-[#A1A1AA] hover:border-white/30 hover:text-white"
                >
                  {l.accessLevel === "vip_only" && <Crown className="h-3 w-3 text-[#FBBF24]" />}
                  <span>{l.name}</span>
                </Link>
              ))}
            </div>
          )}
        </section>
      )}

      {/* OTT Universe */}
      {data?.ottPlatforms && data.ottPlatforms.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-white">OTT Platforms</h2>
            <Link href="/browse" className="inline-flex items-center gap-1 text-xs font-semibold text-[#A1A1AA] hover:text-white">
              Browse all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            {data.ottPlatforms.map((ott) => (
              <Link
                key={ott.slug}
                href={`/browse?ott=${encodeURIComponent(ott.slug)}&title=${encodeURIComponent(ott.name)}`}
                className="relative flex w-36 flex-none items-center gap-2.5 rounded-2xl border border-white/10 bg-[#11131A] p-3 hover:border-white/25"
              >
                <OttLogoThumb name={ott.name} logoUrl={ott.logoUrl} />
                <div className="min-w-0">
                  <div className="truncate text-xs font-bold text-white">{ott.name}</div>
                  {ott.accessLevel === "vip_only" && (
                    <span className="text-[10px] font-bold text-[#FBBF24]">VIP</span>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Continue Watching */}
      {continueWatching.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-white">Continue Watching</h2>
            <Link href="/history" className="inline-flex items-center gap-1 text-xs font-semibold text-[#A1A1AA] hover:text-white">
              View history <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
            {continueWatching.map((p) => {
              const pct = Math.min(100, Math.round((p.positionMs / Math.max(1, p.durationMs)) * 100));
              return (
                <div
                  key={p.progressKey}
                  className="group relative w-64 flex-none overflow-hidden rounded-2xl border border-white/10 bg-[#11131A]"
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
                        className="h-full w-full object-cover opacity-80 transition-opacity group-hover:opacity-100"
                      />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/25">
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[#E50936] text-white shadow-lg">
                          <Play className="h-4 w-4 fill-current" />
                        </span>
                      </div>
                      <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20">
                        <div className="h-full bg-[#E50936]" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                    <div className="p-3">
                      <div className="truncate text-xs font-bold text-white">{p.title}</div>
                      <div className="truncate text-[11px] text-[#71717A]">
                        {p.subtitle || `${pct}% watched`}
                      </div>
                    </div>
                  </Link>
                  <button
                    type="button"
                    aria-label={`Remove ${p.title}`}
                    onClick={() => removeProgress(p.progressKey)}
                    className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white opacity-80 hover:bg-black"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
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
