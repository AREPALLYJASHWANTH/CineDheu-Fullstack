"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, BellOff, BellRing, Clock, RefreshCw, Settings, Tv } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, ErrorBanner } from "@/components/shared/ui";
import { toast } from "sonner";

type FollowedSeries = {
  id: string;
  contentUrl: string;
  title: string;
  posterUrl: string;
  backdropUrl: string;
  baselineReady: boolean;
  knownEpisodeCount: number;
  lastCheckedAt: string | null;
  lastScanAttemptAt: string | null;
  lastScanError: string;
  createdAt: string | null;
};

function formatDate(value: string | null): string {
  if (!value) return "Not checked yet";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Not checked yet";
}

function detailsHref(contentUrl: string): string {
  return `/details?url=${encodeURIComponent(contentUrl)}`;
}

export default function FollowingPage() {
  const { user, authFetch, openAuthModal } = useAuth();
  const [series, setSeries] = useState<FollowedSeries[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/user/followed-series", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Could not load followed series.");
      setSeries(Array.isArray(json.series) ? json.series : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load followed series.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, user]);

  useEffect(() => {
    if (user) load();
    else setLoading(false);
  }, [user, load]);

  const unfollow = async (item: FollowedSeries) => {
    setBusyId(item.id);
    try {
      const res = await authFetch("/api/user/followed-series", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentUrl: item.contentUrl })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message || "Could not unfollow series.");
      setSeries((current) => current.filter((entry) => entry.contentUrl !== item.contentUrl));
      setConfirmId(null);
      toast.success(`Stopped following ${item.title || "series"}.`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not unfollow series.");
    } finally {
      setBusyId(null);
    }
  };

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-white/15 bg-[#11131A] p-8 text-center">
        <BellRing className="mx-auto mb-3 h-10 w-10 text-[#E50936]" />
        <h1 className="font-display text-2xl font-extrabold text-white">Sign in to Follow Series</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
          Follow a series to get an inbox and push alert when a new episode appears.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => openAuthModal({ mode: "signin", reason: "Sign in to manage followed series." })}>
            Sign in
          </Button>
          <Link href="/browse">
            <Button variant="secondary">
              <Tv className="h-4 w-4" /> Browse Series
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  if (loading) {
    return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  }

  if (error) {
    return <ErrorBanner title="Following error" message={error} onRetry={load} />;
  }

  const pendingBaseline = series.filter((item) => !item.baselineReady).length;
  const scanIssues = series.filter((item) => item.lastScanError).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Alerts</span>
          <h1 className="font-display text-2xl font-extrabold text-white">Following</h1>
          <p className="text-xs text-[#A1A1AA]">
            {series.length} followed series · hourly new-episode checks
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-white/10 bg-[#11131A] p-4 text-xs text-[#A1A1AA]">
        <p className="max-w-3xl leading-relaxed">
          New episodes are detected by the scheduled followed-series scan. Alerts use your notification preferences, so
          in-app inbox and browser push can be controlled separately.
        </p>
        <Link href="/settings" className="inline-flex flex-none items-center gap-1.5 font-semibold text-white hover:text-[#FF2D55]">
          <Settings className="h-3.5 w-3.5" /> Notification preferences
        </Link>
      </div>

      {(pendingBaseline > 0 || scanIssues > 0) && (
        <div className="rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-4 text-xs text-[#FCD34D]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
            <div className="space-y-1">
              {pendingBaseline > 0 && (
                <p>
                  {pendingBaseline} series still need an episode baseline. The next successful scan establishes it without
                  replaying existing episodes.
                </p>
              )}
              {scanIssues > 0 && (
                <p>{scanIssues} series had a scan issue. Alerts resume automatically after a successful check.</p>
              )}
            </div>
          </div>
        </div>
      )}

      {series.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11131A] p-10 text-center">
          <BellRing className="mx-auto mb-3 h-9 w-9 text-[#71717A]" />
          <p className="text-sm font-bold text-white">No followed series yet</p>
          <p className="mt-1 text-xs text-[#71717A]">
            Open any series and choose <strong className="text-[#D4D4D8]">Follow Series</strong> to get new-episode alerts.
          </p>
          <Link href="/browse?type=series" className="mt-4 inline-block">
            <Button size="sm">Browse Series</Button>
          </Link>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {series.map((item) => {
            const confirming = confirmId === item.id;
            const busy = busyId === item.id;
            return (
              <div
                key={item.id}
                className="flex min-w-0 gap-3 rounded-2xl border border-white/10 bg-[#11131A] p-3"
              >
                <Link
                  href={detailsHref(item.contentUrl)}
                  className="relative h-24 w-20 flex-none overflow-hidden rounded-xl bg-[#181B25]"
                  aria-label={`View ${item.title || "series"}`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={item.posterUrl || item.backdropUrl}
                    alt=""
                    className="h-full w-full object-cover"
                    loading="lazy"
                  />
                </Link>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <Link
                      href={detailsHref(item.contentUrl)}
                      className="line-clamp-2 min-w-0 text-sm font-bold text-white hover:text-[#FF2D55]"
                    >
                      {item.title || "Untitled series"}
                    </Link>
                    <Badge tone={item.lastScanError ? "red" : item.baselineReady ? "green" : "orange"}>
                      {item.lastScanError ? "Scan issue" : item.baselineReady ? "Watching" : "Baseline pending"}
                    </Badge>
                  </div>

                  <p className="flex items-center gap-1 text-[11px] text-[#71717A]">
                    <Clock className="h-3 w-3" /> Last checked: {formatDate(item.lastCheckedAt)}
                  </p>
                  <p className="text-[11px] text-[#71717A]">
                    {item.knownEpisodeCount} known episode{item.knownEpisodeCount === 1 ? "" : "s"}
                  </p>

                  {item.lastScanError && (
                    <p className="break-words text-[11px] text-[#FCD34D]">Scan note: {item.lastScanError}</p>
                  )}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <Link href={detailsHref(item.contentUrl)}>
                      <Button size="sm" variant="secondary">
                        <Tv className="h-3.5 w-3.5" /> View series
                      </Button>
                    </Link>
                    {confirming ? (
                      <>
                        <Button size="sm" variant="danger" disabled={busy} onClick={() => unfollow(item)}>
                          <BellOff className="h-3.5 w-3.5" /> {busy ? "Stopping…" : "Confirm unfollow"}
                        </Button>
                        <Button size="sm" variant="ghost" disabled={busy} onClick={() => setConfirmId(null)}>
                          Cancel
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setConfirmId(item.id)}>
                        <BellOff className="h-3.5 w-3.5" /> Unfollow
                      </Button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
