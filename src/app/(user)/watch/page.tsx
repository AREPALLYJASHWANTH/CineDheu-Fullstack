"use client";

import React, { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Download, Play } from "lucide-react";
import type { EpisodesResponse, StreamsResponse } from "@/lib/schemas/catalogue";
import { useAuth } from "@/lib/client/auth-context";
import { VideoPlayer } from "@/components/user/video-player";
import { VipUpgradeWall } from "@/components/shared/vip-upgrade-wall";
import { Button, ErrorBanner } from "@/components/shared/ui";

function WatchInner() {
  const params = useSearchParams();
  const contentUrl = params.get("url") || "";
  const ep = params.get("ep") || "0";
  const titleParam = params.get("title") || "";
  const { user, authFetch } = useAuth();

  const [loading, setLoading] = useState(true);
  const [streams, setStreams] = useState<StreamsResponse | null>(null);
  const [episodes, setEpisodes] = useState<EpisodesResponse | null>(null);
  const [vipBlockedReason, setVipBlockedReason] = useState<string | null>(null);
  const [error, setError] = useState("");

  const loadStreams = async () => {
    if (!contentUrl) {
      setError("No content URL provided.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    setVipBlockedReason(null);
    try {
      const [stRes, epRes] = await Promise.all([
        authFetch(`/api/catalogue/streams?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(ep)}`),
        ep && ep !== "0"
          ? authFetch(`/api/catalogue/episodes?url=${encodeURIComponent(contentUrl)}`).catch(() => null)
          : Promise.resolve(null)
      ]);
      const stJson = await stRes.json();
      if (stRes.status === 401 || stRes.status === 403 || stJson?.vipLocked) {
        setVipBlockedReason(stJson?.error?.message || "VIP membership required to play this content.");
        setLoading(false);
        return;
      }
      if (!stRes.ok) {
        throw new Error(stJson?.error?.message || `Could not load streams (HTTP ${stRes.status}).`);
      }
      setStreams(stJson as StreamsResponse);
      if (epRes && epRes.ok) {
        setEpisodes(await epRes.json());
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load player.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadStreams();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contentUrl, ep, user?.uid]);

  if (loading) {
    return <div className="aspect-video w-full animate-pulse rounded-2xl bg-[#11131A]" />;
  }

  if (vipBlockedReason) {
    return (
      <VipUpgradeWall
        title={titleParam || "VIP Content"}
        reason={vipBlockedReason}
        returnUrl={`/watch?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(ep)}&title=${encodeURIComponent(titleParam)}`}
      />
    );
  }

  if (error || !streams) {
    return <ErrorBanner title="Could not open player" message={error || "Streams unavailable."} onRetry={loadStreams} />;
  }

  const flatEpisodes = episodes
    ? [...episodes.seasons.flatMap((s) => s.episodes), ...episodes.episodes].filter(
        (e, i, arr) => arr.findIndex((x) => x.id === e.id) === i
      )
    : [];
  const currentIdx = flatEpisodes.findIndex((e) => e.id === ep);
  const nextEp = currentIdx >= 0 ? flatEpisodes[currentIdx + 1] || null : null;
  const displayTitle = streams.metadata?.title || streams.title || titleParam || "Now Playing";

  return (
    <div className="space-y-6">
      <VideoPlayer
        contentUrl={contentUrl}
        episodeId={ep}
        title={displayTitle}
        streamsData={streams}
        nextEpisode={nextEp}
      />

      <div className="grid gap-6 md:grid-cols-3">
        <div className="space-y-4 md:col-span-2">
          <div className="rounded-2xl border border-white/10 bg-[#11131A] p-5">
            <h1 className="font-display text-xl font-extrabold text-white">{displayTitle}</h1>
            {streams.metadata?.synopsis && (
              <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">{streams.metadata.synopsis}</p>
            )}
          </div>

          {flatEpisodes.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#11131A] p-5">
              <h2 className="mb-3 font-display text-base font-bold text-white">Episodes ({flatEpisodes.length})</h2>
              <div className="max-h-72 space-y-2 overflow-y-auto">
                {flatEpisodes.map((e) => (
                  <Link
                    key={e.id}
                    href={`/watch?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(e.id)}&title=${encodeURIComponent(displayTitle)}`}
                    className={`flex items-center justify-between rounded-xl border p-2.5 text-xs ${
                      e.id === ep
                        ? "border-[#E50936] bg-[#E50936]/15 text-white"
                        : "border-white/10 bg-[#181B25] text-[#D4D4D8] hover:border-white/25"
                    }`}
                  >
                    <span className="truncate font-semibold">{e.title}</span>
                    <Play className="h-3.5 w-3.5 flex-none" />
                  </Link>
                ))}
              </div>
            </div>
          )}
        </div>

        <aside className="space-y-4">
          {streams.downloads.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#11131A] p-5">
              <h3 className="mb-3 font-display text-sm font-bold text-white">Downloads</h3>
              <div className="space-y-2">
                {streams.downloads.map((d, i) => (
                  <a
                    key={i}
                    href={d.link}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#181B25] p-2.5 text-xs hover:border-white/25"
                  >
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-white">{d.server}</div>
                      <div className="text-[10px] text-[#71717A]">{[d.quality, d.fileSize].filter(Boolean).join(" · ")}</div>
                    </div>
                    <Button size="sm" variant="secondary">
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                  </a>
                ))}
              </div>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

export default function WatchPage() {
  return (
    <Suspense fallback={<div className="aspect-video w-full animate-pulse rounded-2xl bg-[#11131A]" />}>
      <WatchInner />
    </Suspense>
  );
}
