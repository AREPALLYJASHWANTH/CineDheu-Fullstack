"use client";

import React, { useEffect, useState } from "react";
import { Activity, RefreshCw, Search } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";
import type { PlaybackAnalyticsReport, TitlePlaybackAnalytics } from "@/services/analytics/playback-analytics";

function percent(value: number): string {
  return `${value.toFixed(1)}%`;
}

function dateTime(value: string | null): string {
  return value ? new Date(value).toLocaleString() : "—";
}

export default function AdminAnalyticsPage() {
  const { authFetch } = useAuth();
  const [report, setReport] = useState<PlaybackAnalyticsReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");

  const load = async (query = search) => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch(`/api/admin/analytics?q=${encodeURIComponent(query)}`, { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Could not load playback analytics.");
      setReport(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load playback analytics.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Per-Title Analytics</h1>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#A1A1AA]">
            Accurate playback telemetry for signed-in users. Starts, matched completions, completion rate, playback errors,
            unique viewers, episode breakdown, and recent activity. Watch-time and exact drop-off points are not inferred.
          </p>
        </div>
        <Button type="button" size="sm" variant="secondary" onClick={() => load(search)} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} /> Refresh
        </Button>
      </div>

      {error && <ErrorBanner title="Analytics error" message={error} onRetry={() => load(search)} />}

      <div className="grid min-w-0 gap-4 sm:grid-cols-3">
        <Card className="min-w-0 space-y-1">
          <p className="text-xs text-[#A1A1AA]">Titles with activity</p>
          <p className="font-display text-2xl font-extrabold text-white">{report?.titles.length || 0}</p>
        </Card>
        <Card className="min-w-0 space-y-1">
          <p className="text-xs text-[#A1A1AA]">Recorded events scanned</p>
          <p className="font-display text-2xl font-extrabold text-white">{report?.totalEvents || 0}</p>
          <p className="text-[11px] text-[#71717A]">Most recent 5,000 events</p>
        </Card>
        <Card className="min-w-0 space-y-1">
          <p className="text-xs text-[#A1A1AA]">Generated</p>
          <p className="mt-1 text-xs text-white">{report ? dateTime(report.generatedAt) : "—"}</p>
        </Card>
      </div>

      <Card className="min-w-0 space-y-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            load(search);
          }}
          className="relative"
        >
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#71717A]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter titles or content URLs…"
            className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#E50936]"
          />
        </form>

        {!report || report.titles.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/10 p-8 text-center">
            <Activity className="mx-auto mb-2 h-7 w-7 text-[#71717A]" />
            <p className="text-sm font-semibold text-white">No matching playback events</p>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              Signed-in playback events appear after a title starts. No placeholder metrics are shown.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {report.titles.map((title) => <TitleAnalytics key={title.contentUrl} title={title} />)}
          </div>
        )}
      </Card>

      {report && (
        <Card className="grid min-w-0 gap-4 md:grid-cols-2">
          <div>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#A1A1AA]">What this measures</h2>
            <ul className="space-y-1 text-xs text-[#D4D4D8]">
              <li>• Unique started sessions per title + episode</li>
              <li>• Completions matched to started sessions</li>
              <li>• Playback error events; not error-free lifetime uptime</li>
              <li>• Unique viewers among started sessions</li>
              <li>• Per-episode breakdown for the scanned events</li>
            </ul>
          </div>
          <div>
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#A1A1AA]">Not checked</h2>
            <ul className="space-y-1 text-xs text-[#A1A1AA]">
              {report.checksNotRun.map((check) => <li key={check}>• {check}</li>)}
            </ul>
          </div>
        </Card>
      )}
    </div>
  );
}

function TitleAnalytics({ title }: { title: TitlePlaybackAnalytics }) {
  return (
    <details className="min-w-0 rounded-xl border border-white/10 bg-[#0A0A0D] p-3.5">
      <summary className="cursor-pointer list-none">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <p className="break-words text-sm font-bold text-white">{title.title}</p>
            <p className="mt-1 break-all text-[11px] text-[#71717A]">{title.contentUrl}</p>
            <p className="mt-1 text-[11px] text-[#A1A1AA]">Last activity: {dateTime(title.lastActivityAt)}</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Badge>{title.starts} starts</Badge>
            <Badge tone="green">{title.completions} completions</Badge>
            <Badge tone="gold">{percent(title.completionRate)}</Badge>
            <Badge tone="red">{title.errors} errors</Badge>
          </div>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {[
            { label: "Unique viewers", value: title.uniqueViewers },
            { label: "Completion rate", value: percent(title.completionRate) },
            { label: "Episodes", value: title.episodes.length },
            { label: "Playback errors", value: title.errors }
          ].map((stat) => (
            <div key={stat.label} className="rounded-lg bg-[#181B25] p-2.5">
              <p className="font-display text-lg font-extrabold text-white">{stat.value}</p>
              <p className="text-[10px] text-[#A1A1AA]">{stat.label}</p>
            </div>
          ))}
        </div>
      </summary>
      {title.episodes.length > 0 && (
        <div className="mt-3 min-w-0 overflow-x-auto border-t border-white/10 pt-3">
          <table className="w-full min-w-[620px] text-left text-[11px]">
            <thead className="text-[#71717A]">
              <tr>
                <th className="pb-2">Episode</th>
                <th className="pb-2">Starts</th>
                <th className="pb-2">Completions</th>
                <th className="pb-2">Rate</th>
                <th className="pb-2">Errors</th>
                <th className="pb-2">Last activity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10 text-[#D4D4D8]">
              {title.episodes.map((episode) => (
                <tr key={episode.episodeId}>
                  <td className="max-w-[220px] truncate py-2 pr-3">{episode.episodeTitle}</td>
                  <td>{episode.starts}</td>
                  <td>{episode.completions}</td>
                  <td>{percent(episode.completionRate)}</td>
                  <td>{episode.errors}</td>
                  <td>{dateTime(episode.lastActivityAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  );
}
