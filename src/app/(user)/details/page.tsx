"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Bookmark, Check, Crown, Download, Film, MessageSquare, Play, Share2, Star, Tv } from "lucide-react";
import type { DetailsResponse, Episode, EpisodesResponse, StreamsResponse } from "@/lib/schemas/catalogue";
import { useAuth } from "@/lib/client/auth-context";
import {
  fetchDetailsWithFallback,
  fetchEpisodesWithFallback,
  fetchStreamsWithFallback
} from "@/lib/client/catalogue-fetch";
import { useLibrary } from "@/lib/client/library-store";
import { isEpisodeWatched, summarizeEpisodeProgress } from "@/lib/episode-progress";
import { getYoutubeId, isSeriesType, mediaTypeLabel, stableMediaId } from "@/lib/utils";
import { PosterRow } from "@/components/shared/poster-row";
import { VipUpgradeWall } from "@/components/shared/vip-upgrade-wall";
import { FollowSeriesButton } from "@/components/user/follow-series-button";
import { Badge, Button, ErrorBanner, Modal, VipBadge } from "@/components/shared/ui";
import { toast } from "sonner";

interface ReviewItem {
  id: string;
  authorName: string;
  authorIsVip?: boolean;
  rating: number;
  comment: string;
  status: string;
  createdAt: string | null;
}

function DetailsInner() {
  const params = useSearchParams();
  const contentUrl = params.get("url") || "";
  const { user, appConfig, authFetch, openAuthModal } = useAuth();
  const downloadsEnabled = appConfig?.featureFlags?.downloadsEnabled !== false;
  const reviewsEnabled = appConfig?.featureFlags?.reviewsEnabled !== false;
  const requireVerification = Boolean(appConfig?.featureFlags?.requireEmailVerification);
  const { isInWatchlist, toggleWatchlist, findLatestProgress, findProgress, progress, setEpisodeWatched } = useLibrary();

  const [details, setDetails] = useState<(DetailsResponse & { tmdb?: any; tmdbStatus?: string; memberReviewSummary?: any; vipGateReason?: string }) | null>(null);
  const [episodes, setEpisodes] = useState<EpisodesResponse | null>(null);
  const [activeSeasonIdx, setActiveSeasonIdx] = useState(0);
  const [reviews, setReviews] = useState<ReviewItem[]>([]);
  const [myReview, setMyReview] = useState<ReviewItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [synopsisExpanded, setSynopsisExpanded] = useState(false);

  const [trailerOpen, setTrailerOpen] = useState(false);
  const [lightboxImg, setLightboxImg] = useState<string | null>(null);
  const [downloadModal, setDownloadModal] = useState<{ open: boolean; loading: boolean; data: StreamsResponse | null; error: string }>({
    open: false,
    loading: false,
    data: null,
    error: ""
  });

  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [reviewRating, setReviewRating] = useState(8);
  const [reviewComment, setReviewComment] = useState("");
  const [reviewSubmitting, setReviewSubmitting] = useState(false);

  const loadAll = async () => {
    if (!contentUrl) {
      setError("No content URL provided.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      const [detJson, epJson, revRes] = await Promise.all([
        fetchDetailsWithFallback(authFetch, contentUrl),
        fetchEpisodesWithFallback(authFetch, contentUrl).catch(() => null),
        authFetch(`/api/user/reviews?mediaId=${encodeURIComponent(stableMediaId(contentUrl))}`).catch(() => null)
      ]);
      setDetails(detJson);

      if (epJson) {
        setEpisodes(epJson);
      }
      if (revRes && revRes.ok) {
        const revJson = await revRes.json();
        setReviews(revJson.reviews || []);
        setMyReview(revJson.myReview || null);
        if (revJson.myReview) {
          setReviewRating(revJson.myReview.rating || 8);
          setReviewComment(revJson.myReview.comment || "");
        } else {
          setReviewRating(8);
          setReviewComment("");
        }
      } else {
        setReviews([]);
        setMyReview(null);
        setReviewRating(8);
        setReviewComment("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load title.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentUrl, user?.uid]);

  const openDownloads = async (epId = "0", seasonNum?: string) => {
    setDownloadModal({ open: true, loading: true, data: null, error: "" });
    try {
      const json = await fetchStreamsWithFallback(authFetch, contentUrl, epId, seasonNum);
      setDownloadModal({ open: true, loading: false, data: json, error: "" });
    } catch (err) {
      setDownloadModal({
        open: true,
        loading: false,
        data: null,
        error: err instanceof Error ? err.message : "Could not load downloads."
      });
    }
  };

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!details) return;
    setReviewSubmitting(true);
    try {
      const res = await authFetch("/api/user/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mediaId: stableMediaId(contentUrl),
          contentUrl,
          title: details.title,
          rating: reviewRating,
          comment: reviewComment
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to submit review.");
      toast.success("Review submitted for admin moderation!");
      setReviewModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Review failed.");
    } finally {
      setReviewSubmitting(false);
    }
  };

  if (loading) {
    return <div className="h-96 animate-pulse rounded-3xl bg-[#11131A]" />;
  }

  if (error || !details) {
    return <ErrorBanner title="Title unavailable" message={error || "Not found."} onRetry={loadAll} />;
  }

  const isSer = isSeriesType(details.type) || (episodes?.seasons?.length || 0) > 0;
  const seasons = episodes?.seasons?.length
    ? episodes.seasons
    : episodes?.episodes?.length
      ? [{ name: "Episodes", seasonNum: "", episodeCount: episodes.episodes.length, episodes: episodes.episodes }]
      : [];
  const activeSeason = seasons[activeSeasonIdx] || seasons[0];
  const seriesEpisodes = seasons.flatMap((season) => season.episodes || []);
  const seriesProgressInfo = summarizeEpisodeProgress(
    seriesEpisodes.map((ep) => ep.id),
    progress,
    contentUrl
  );
  const latestProg = findLatestProgress(contentUrl);
  const firstEp = activeSeason?.episodes?.[0];
  const firstSeason = firstEp?.season || activeSeason?.seasonNum || "";
  const playHref = isSer
    ? latestProg
      ? `/watch?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(latestProg.episodeId)}&title=${encodeURIComponent(details.title)}`
      : firstEp
        ? `/watch?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(firstEp.id)}${firstSeason ? `&season=${encodeURIComponent(firstSeason)}` : ""}&title=${encodeURIComponent(details.title)}`
        : ""
    : `/watch?url=${encodeURIComponent(contentUrl)}&title=${encodeURIComponent(details.title)}`;

  const inWatchlist = isInWatchlist(contentUrl);

  const markEpisodeWatched = (ep: Episode, watched: boolean) => {
    const saved = findProgress(contentUrl, ep.id);
    setEpisodeWatched(
      {
        mediaId: stableMediaId(contentUrl),
        episodeId: ep.id,
        title: details.title,
        subtitle: ep.title || `Episode ${ep.epNum || ep.id}`,
        contentUrl,
        seriesUrl: contentUrl,
        posterUrl: details.poster || saved?.posterUrl || "",
        backdropUrl: details.backdrop || saved?.backdropUrl || "",
        mediaType: details.type || saved?.mediaType || "series",
        positionMs: saved?.positionMs || 0,
        durationMs: saved?.durationMs || 0
      },
      watched
    );
  };

  const trailerId = getYoutubeId(details.trailerYoutubeId || details.tmdb?.trailerYoutubeId, details.trailerUrl);
  const tmdbRating = details.tmdb?.tmdbRating || details.tmdbRating;

  return (
    <div className="space-y-6">
      {/* Hero */}
      <section className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#11131A] sm:rounded-3xl">
        {(details.backdrop || details.poster) && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={details.backdrop || details.poster}
            alt={details.title}
            className="absolute inset-0 h-full w-full object-cover opacity-35"
          />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#08090D] via-[#08090D]/80 to-[#08090D]/40" />

        <div className="relative z-10 grid grid-cols-[92px_1fr] gap-x-3.5 gap-y-3.5 p-4 sm:grid-cols-[124px_1fr] sm:gap-x-5 sm:p-6 md:grid-cols-[164px_1fr] md:gap-x-7 md:gap-y-4 md:p-7">
          <button
            type="button"
            onClick={() => details.poster && setLightboxImg(details.poster)}
            className="w-full self-start overflow-hidden rounded-xl border border-white/15 shadow-2xl md:row-span-2 md:rounded-2xl"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={details.poster || details.backdrop}
              alt={details.title}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.opacity = "0.25";
              }}
              className="aspect-[2/3] w-full object-cover"
            />
          </button>

          <div className="min-w-0 space-y-2 self-center md:self-start">
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge tone="primary">
                {isSer ? <Tv className="h-3 w-3" /> : <Film className="h-3 w-3" />}
                {mediaTypeLabel(details.type)}
              </Badge>
              {details.accessLevel === "vip_only" && <VipBadge compact />}
              {details.quality && <Badge>{details.quality}</Badge>}
              {details.releaseYear && <Badge>{details.releaseYear}</Badge>}
              {details.certification && <Badge tone="orange">{details.certification}</Badge>}
              {details.rating && (
                <Badge tone="gold">
                  <Star className="h-3 w-3 fill-current" /> Source {details.rating}
                </Badge>
              )}
              {tmdbRating && <Badge tone="green">TMDb {tmdbRating}/10</Badge>}
            </div>

            <div>
              <h1 className="font-display text-lg font-extrabold leading-snug text-white sm:text-2xl md:text-3xl">
                {details.title}
              </h1>
              {details.subtitle && (
                <p className="mt-0.5 line-clamp-2 text-xs text-[#A1A1AA] sm:text-sm">{details.subtitle}</p>
              )}
            </div>
          </div>

          <div className="col-span-2 min-w-0 space-y-3 md:col-span-1 md:col-start-2">
            <div className="flex flex-wrap gap-2">
              {playHref && (
                details.vipLocked ? (
                  user ? (
                    <Link href={`/vip?returnTo=${encodeURIComponent(`/details?url=${encodeURIComponent(contentUrl)}`)}`}>
                      <Button size="sm" variant="gold" className="sm:h-10 sm:px-4 sm:text-sm">
                        <Crown className="h-3.5 w-3.5" /> Unlock with VIP
                      </Button>
                    </Link>
                  ) : (
                    <Button
                      size="sm"
                      variant="gold"
                      className="sm:h-10 sm:px-4 sm:text-sm"
                      onClick={() => openAuthModal({ mode: "signin", reason: `Sign in to unlock "${details.title}" with VIP.` })}
                    >
                      <Crown className="h-3.5 w-3.5" /> Unlock with VIP
                    </Button>
                  )
                ) : (
                  <Link href={playHref}>
                    <Button size="sm" variant="primary" className="sm:h-10 sm:px-4 sm:text-sm">
                      <Play className="h-3.5 w-3.5 fill-current" />
                      {latestProg ? "Resume" : "Play Now"}
                    </Button>
                  </Link>
                )
              )}
              <Button
                size="sm"
                variant="secondary"
                className="sm:h-10 sm:px-4 sm:text-sm"
                onClick={() =>
                  toggleWatchlist({
                    link: contentUrl,
                    title: details.title,
                    image: details.poster,
                    backdrop: details.backdrop,
                    type: details.type,
                    quality: details.quality,
                    rating: details.rating
                  })
                }
              >
                {inWatchlist ? <Check className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                {inWatchlist ? "In Watchlist" : "Watchlist"}
              </Button>
              {isSer && (
                <FollowSeriesButton
                  contentUrl={contentUrl}
                  title={details.title}
                  posterUrl={details.poster}
                  backdropUrl={details.backdrop}
                />
              )}
              {trailerId && (
                <Button size="sm" variant="ghost" className="sm:h-10 sm:px-3" onClick={() => setTrailerOpen(true)}>
                  Trailer
                </Button>
              )}
              {downloadsEnabled && (
                <Button size="sm" variant="ghost" className="sm:h-10 sm:px-3" onClick={() => openDownloads("0")}>
                  <Download className="h-3.5 w-3.5" /> Download
                </Button>
              )}
              <Button
                size="sm"
                variant="ghost"
                className="sm:h-10 sm:px-3"
                onClick={async () => {
                  try {
                    await navigator.clipboard?.writeText(window.location.href);
                    toast.success("Link copied");
                  } catch {
                    toast.error("Clipboard copy unavailable.");
                  }
                }}
              >
                <Share2 className="h-3.5 w-3.5" /> Share
              </Button>
            </div>

            {details.synopsis && (
              <div>
                <p className={`text-xs leading-relaxed text-[#D4D4D8] sm:text-sm ${synopsisExpanded ? "" : "line-clamp-2 sm:line-clamp-3"}`}>
                  {details.synopsis}
                </p>
                <button
                  type="button"
                  onClick={() => setSynopsisExpanded((s) => !s)}
                  className="mt-1 text-[11px] font-semibold text-[#E50936] hover:underline sm:text-xs"
                >
                  {synopsisExpanded ? "Show less" : "Read more"}
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5">
              {details.genres.map((g) => (
                <span key={g} className="rounded-lg border border-white/10 bg-[#181B25] px-2 py-0.5 text-[10px] text-[#A1A1AA] sm:px-2.5 sm:py-1 sm:text-[11px]">
                  {g}
                </span>
              ))}
              {details.languages.map((l) => (
                <span key={l} className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-white sm:px-2.5 sm:py-1 sm:text-[11px]">
                  {l}
                </span>
              ))}
            </div>
          </div>
        </div>
      </section>

      {details.vipLocked && (
        <VipUpgradeWall title={details.title} reason={details.vipGateReason} returnUrl={`/details?url=${encodeURIComponent(contentUrl)}`} />
      )}

      {/* Seasons & Episodes */}
      {isSer && seasons.length > 0 && (
        <section className="space-y-4 rounded-2xl border border-white/10 bg-[#11131A] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-white">Episodes</h2>
            {seasons.length > 1 && (
              <div className="flex flex-wrap gap-1.5">
                {seasons.map((s, idx) => (
                  <button
                    key={s.name + idx}
                    type="button"
                    onClick={() => setActiveSeasonIdx(idx)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                      idx === activeSeasonIdx ? "bg-[#E50936] text-white" : "bg-[#181B25] text-[#A1A1AA] hover:text-white"
                    }`}
                  >
                    {s.name} ({s.episodes.length})
                  </button>
                ))}
              </div>
            )}
          </div>
          {seriesProgressInfo.total > 0 && (
            <div className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3">
              <div className="mb-2 flex items-center justify-between gap-3 text-xs">
                <span className="font-semibold text-white">
                  {seriesProgressInfo.watched} / {seriesProgressInfo.total} episodes watched
                </span>
                <span className="text-[#A1A1AA]">{seriesProgressInfo.percent}%</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-[#E50936] transition-all"
                  style={{ width: `${seriesProgressInfo.percent}%` }}
                />
              </div>
            </div>
          )}
          <div className="space-y-2">
            {activeSeason?.episodes.map((ep) => (
              <div
                key={ep.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#181B25] p-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => markEpisodeWatched(ep, !isEpisodeWatched(findProgress(contentUrl, ep.id)))}
                    aria-label={isEpisodeWatched(findProgress(contentUrl, ep.id)) ? `Mark ${ep.title} unwatched` : `Mark ${ep.title} watched`}
                    aria-pressed={isEpisodeWatched(findProgress(contentUrl, ep.id))}
                    title={isEpisodeWatched(findProgress(contentUrl, ep.id)) ? "Mark unwatched" : "Mark watched"}
                    className={`flex h-8 w-8 flex-none items-center justify-center rounded-lg border text-xs font-bold transition ${
                      isEpisodeWatched(findProgress(contentUrl, ep.id))
                        ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                        : "border-white/10 bg-white/10 text-[#A1A1AA] hover:border-white/30 hover:text-white"
                    }`}
                  >
                    {isEpisodeWatched(findProgress(contentUrl, ep.id)) ? (
                      <Check className="h-4 w-4" />
                    ) : (
                      ep.epNum || "•"
                    )}
                  </button>
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-white">{ep.title}</div>
                    <div className="text-[11px] text-[#71717A]">
                      {ep.season ? `Season ${ep.season}` : "Episode"}
                      {ep.accessLevel === "vip_only" && " · VIP Only"}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link href={`/watch?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(ep.id)}${ep.season ? `&season=${encodeURIComponent(ep.season)}` : ""}&title=${encodeURIComponent(details.title)}`}>
                    <Button size="sm" variant={details.vipLocked || ep.accessLevel === "vip_only" ? "gold" : "primary"}>
                      <Play className="h-3.5 w-3.5 fill-current" /> Play
                    </Button>
                  </Link>
                  {downloadsEnabled && (
                    <Button size="sm" variant="secondary" onClick={() => openDownloads(ep.id, ep.season)}>
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Cast & Screenshots */}
      {details.cast.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-white/10 bg-[#11131A] p-3.5 sm:p-4">
          <h2 className="font-display text-sm font-bold text-white sm:text-base">Cast</h2>
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5 sm:gap-2">
            {details.cast.map((c) => (
              <div key={c.name} className="w-[68px] flex-none rounded-xl border border-white/10 bg-[#181B25]/85 p-1.5 text-center sm:w-[78px]">
                {c.image ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={c.image} alt={c.name} className="mx-auto h-9 w-9 rounded-full object-cover ring-1 ring-white/15 sm:h-10 sm:w-10" />
                ) : (
                  <div className="mx-auto flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-[11px] font-bold sm:h-10 sm:w-10">
                    {c.name.slice(0, 2)}
                  </div>
                )}
                <div className="mt-1 truncate text-[10px] font-semibold leading-tight text-white">{c.name}</div>
                {c.role && <div className="truncate text-[9px] leading-tight text-[#71717A]">{c.role}</div>}
              </div>
            ))}
          </div>
        </section>
      )}

      {details.screenshots.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-white/10 bg-[#11131A] p-5">
          <h2 className="font-display text-lg font-bold text-white">Stills &amp; Screenshots</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {details.screenshots.map((src, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setLightboxImg(src)}
                className="overflow-hidden rounded-xl border border-white/10 bg-[#181B25]"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt={`Still ${i + 1}`} className="aspect-video w-full object-cover hover:scale-105 transition-transform" />
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Community Verdict + NovaFilm Member Reviews */}
      <section className="grid gap-6 md:grid-cols-3">
        <div className="space-y-4 rounded-2xl border border-white/10 bg-[#11131A] p-5 md:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="flex items-center gap-2 font-display text-lg font-bold text-white">
                <MessageSquare className="h-4 w-4 text-[#E50936]" /> NovaFilm Member Reviews
              </h2>
              <p className="text-xs text-[#71717A]">
                Separate from TMDb ratings. Moderated before public display.
              </p>
            </div>
            {reviewsEnabled ? (
              <Button
                size="sm"
                onClick={() => {
                  if (!user) {
                    openAuthModal({
                      mode: "signin",
                      reason: `Sign in to review "${details.title}".`,
                      onSuccess: () => setReviewModalOpen(true)
                    });
                  } else if (requireVerification && !user.emailVerified) {
                    toast.warning("Please verify your email in Account settings before writing a review.");
                  } else {
                    setReviewModalOpen(true);
                  }
                }}
              >
                {myReview ? "Edit your review" : "Write a review"}
              </Button>
            ) : (
              <span className="rounded-lg border border-white/10 bg-[#181B25] px-2.5 py-1 text-[11px] text-[#71717A]">
                Reviews disabled
              </span>
            )}
          </div>

          {myReview && myReview.status !== "approved" && (
            <div className="rounded-xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3 text-xs">
              <div className="flex items-center justify-between">
                <strong className="text-white">Your review ({myReview.rating}/10)</strong>
                <Badge tone="orange">{myReview.status} moderation</Badge>
              </div>
              <p className="mt-1 text-[#D4D4D8]">{myReview.comment}</p>
            </div>
          )}

          {reviews.length === 0 ? (
            <p className="text-xs text-[#71717A]">No approved NovaFilm member reviews yet.</p>
          ) : (
            <div className="space-y-3">
              {reviews.map((r) => (
                <div key={r.id} className="rounded-xl border border-white/10 bg-[#181B25] p-3.5">
                  <div className="flex items-center gap-2">
                    <strong className="text-xs text-white">{r.authorName}</strong>
                    {r.authorIsVip && <VipBadge compact />}
                    <span className="ml-auto inline-flex items-center gap-1 text-xs font-bold text-[#FBBF24]">
                      <Star className="h-3 w-3 fill-current" /> {r.rating}/10
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[#D4D4D8]">{r.comment}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <aside className="space-y-4 rounded-2xl border border-white/10 bg-[#11131A] p-5">
          <h3 className="font-display text-base font-bold text-white">Ratings &amp; Verdict</h3>
          <div className="space-y-2 text-xs">
            <div className="flex justify-between rounded-xl bg-[#181B25] p-3">
              <span className="text-[#A1A1AA]">NovaFilm Members</span>
              <strong className="text-white">
                {details.memberReviewSummary?.approvedCount
                  ? `${details.memberReviewSummary.averageRating}/10 (${details.memberReviewSummary.approvedCount})`
                  : reviews.length
                    ? `${(reviews.reduce((a, b) => a + b.rating, 0) / reviews.length).toFixed(1)}/10 (${reviews.length})`
                    : "No reviews"}
              </strong>
            </div>
            <div className="flex justify-between rounded-xl bg-[#181B25] p-3">
              <span className="text-[#A1A1AA]">TMDb Rating</span>
              <strong className="text-[#10B981]">
                {tmdbRating ? `${tmdbRating}/10` : details.tmdbStatus === "UNCONFIGURED" ? "Not configured" : "Not listed"}
              </strong>
            </div>
            {details.communityVerdict && (
              <div className="flex justify-between rounded-xl bg-[#181B25] p-3">
                <span className="text-[#A1A1AA]">Source Verdict</span>
                <strong className="text-[#FBBF24]">
                  {details.communityVerdict.scoreLabel || details.communityVerdict.label}
                </strong>
              </div>
            )}
          </div>
        </aside>
      </section>

      {details.related.length > 0 && <PosterRow title="More Like This" items={details.related} />}

      {/* Modals */}
      <Modal open={trailerOpen} onClose={() => setTrailerOpen(false)} title={`${details.title} — Trailer`} maxWidth="max-w-3xl">
        {trailerId && (
          <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
            <iframe
              src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(trailerId)}?autoplay=1`}
              title="Trailer"
              allow="autoplay; encrypted-media; fullscreen"
              className="h-full w-full border-0"
            />
          </div>
        )}
      </Modal>

      <Modal open={Boolean(lightboxImg)} onClose={() => setLightboxImg(null)} title="Preview" maxWidth="max-w-4xl">
        {lightboxImg && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={lightboxImg} alt="Gallery" className="max-h-[75vh] w-full rounded-xl object-contain" />
        )}
      </Modal>

      <Modal
        open={downloadModal.open}
        onClose={() => setDownloadModal((d) => ({ ...d, open: false }))}
        title="Downloads"
        subtitle="Authorized download links for this title"
      >
        {downloadModal.loading ? (
          <p className="text-xs text-[#A1A1AA]">Checking entitlements &amp; loading links…</p>
        ) : downloadModal.error ? (
          <ErrorBanner title="Download locked" message={downloadModal.error} />
        ) : (() => {
          const items = !downloadsEnabled
            ? []
            : downloadModal.data?.downloads?.length
              ? downloadModal.data.downloads
              : (downloadModal.data?.streams || [])
                  .filter((s) => s.downloadUrl || s.link)
                  .map((s) => ({
                    server: s.server,
                    quality: s.quality,
                    language: s.language,
                    fileSize: s.fileSize,
                    link: s.downloadUrl || s.link
                  }));
          if (!downloadsEnabled) {
            return <p className="text-xs text-[#A1A1AA]">Downloads are disabled by the administrator.</p>;
          }
          if (!items.length) {
            return <p className="text-xs text-[#A1A1AA]">No download links are available for this episode yet.</p>;
          }
          return (
            <div className="space-y-2">
              {items.map((d, i) => (
                <div key={i} className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#181B25] p-3">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold text-white">{d.server}</div>
                    <div className="text-[11px] text-[#A1A1AA]">
                      {[d.quality, d.language, d.fileSize].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <a href={d.link} target="_blank" rel="noopener noreferrer">
                    <Button size="sm" variant="secondary">
                      <Download className="h-3.5 w-3.5" /> Download
                    </Button>
                  </a>
                </div>
              ))}
            </div>
          );
        })()}
      </Modal>

      <Modal open={reviewModalOpen} onClose={() => setReviewModalOpen(false)} title={myReview ? "Edit your review" : "Write a review"}>
        <form onSubmit={handleReviewSubmit} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Rating ({reviewRating}/10)</label>
            <input
              type="range"
              min={1}
              max={10}
              value={reviewRating}
              onChange={(e) => setReviewRating(Number(e.target.value))}
              className="w-full accent-[#E50936]"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Comment</label>
            <textarea
              required
              minLength={3}
              maxLength={1200}
              rows={4}
              value={reviewComment}
              onChange={(e) => setReviewComment(e.target.value)}
              placeholder="Share your thoughts (spoiler-free)…"
              className="w-full rounded-xl border border-white/10 bg-[#181B25] p-3 text-sm text-white focus:border-[#E50936] focus:outline-none"
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setReviewModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={reviewSubmitting}>
              {reviewSubmitting ? "Submitting…" : "Submit for moderation"}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}

export default function DetailsPage() {
  return (
    <Suspense fallback={<div className="p-8 text-center text-xs text-[#A1A1AA]">Loading title details…</div>}>
      <DetailsInner />
    </Suspense>
  );
}
