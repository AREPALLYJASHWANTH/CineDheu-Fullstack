"use client";

import React, { useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ExternalLink, RefreshCw, Shield, XCircle } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";
import type { ContentHealthReport, ContentHealthIssue, ContentHealthSeverity } from "@/services/catalogue/content-health";
import type { FollowedSeriesScanResult } from "@/services/notifications/followed-series";

type ContentHealthResponse = ContentHealthReport & {
  sourceAvailable: boolean;
  sourceError?: string;
  customSourceAvailable: boolean;
  customSourceError?: string;
};

type SeverityFilter = "all" | ContentHealthSeverity;

export default function AdminContentHealthPage() {
  const { authFetch } = useAuth();
  const [report, setReport] = useState<ContentHealthResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [severity, setSeverity] = useState<SeverityFilter>("all");
  const [search, setSearch] = useState("");
  const [scanningFollowedSeries, setScanningFollowedSeries] = useState(false);
  const [followedSeriesScan, setFollowedSeriesScan] = useState<FollowedSeriesScanResult | null>(null);

  const scan = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/content-health", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Content health scan failed.");
      setReport(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Content health scan failed.");
    } finally {
      setLoading(false);
    }
  };

  const runFollowedSeriesScan = async () => {
    setScanningFollowedSeries(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/followed-series/scan", { method: "POST" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Followed-series scan failed.");
      setFollowedSeriesScan(json.result || null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Followed-series scan failed.");
    } finally {
      setScanningFollowedSeries(false);
    }
  };

  const filtered = (report?.issues || []).filter((issue) => {
    if (severity !== "all" && issue.severity !== severity) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return `${issue.title} ${issue.link} ${issue.message} ${issue.code} ${issue.field || ""}`.toLowerCase().includes(q);
  });

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Content Health</h1>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-[#A1A1AA]">
            Scan titles, links, duplicates, posters, types, and languages across upstream and custom catalogue items.
            This is a metadata scan; live streams, subtitles, downloads, and VIP correctness are checked separately.
          </p>
        </div>
        <Button size="sm" onClick={scan} disabled={loading}>
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          {loading ? "Scanning…" : report ? "Scan Again" : "Run Content Health Scan"}
        </Button>
        <Button size="sm" variant="secondary" onClick={runFollowedSeriesScan} disabled={scanningFollowedSeries}>
          <RefreshCw className={`h-3.5 w-3.5 ${scanningFollowedSeries ? "animate-spin" : ""}`} />
          {scanningFollowedSeries ? "Checking Episodes…" : "Scan Followed Series"}
        </Button>
      </div>

      {error && <ErrorBanner title="Content health scan failed" message={error} onRetry={scan} />}

      {followedSeriesScan && (
        <Card className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            { label: "Follows checked", value: followedSeriesScan.checkedFollows },
            { label: "Series checked", value: followedSeriesScan.checkedSeries },
            { label: "New episodes", value: followedSeriesScan.newEpisodes },
            { label: "Notifications created", value: followedSeriesScan.notificationsCreated },
            { label: "Series failed", value: followedSeriesScan.failedSeries },
            { label: "Notification failures", value: followedSeriesScan.notificationFailures },
            { label: "Baselines created", value: followedSeriesScan.baselinesCreated }
          ].map((stat) => (
            <div key={stat.label} className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3">
              <p className="font-display text-xl font-extrabold text-white">{stat.value}</p>
              <p className="mt-0.5 text-[10px] text-[#A1A1AA]">{stat.label}</p>
            </div>
          ))}
        </Card>
      )}

      {!report && !loading && !error && (
        <Card className="border-dashed p-8 text-center">
          <Shield className="mx-auto mb-3 h-8 w-8 text-[#E50936]" />
          <h2 className="text-sm font-bold text-white">No scan run yet</h2>
          <p className="mt-1 text-xs text-[#A1A1AA]">Run a scan to find concrete catalogue problems. Nothing is changed automatically.</p>
        </Card>
      )}

      {report && (
        <>
          {(!report.sourceAvailable || report.sourceError || report.customSourceError) && (
            <div className="rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4 text-xs text-[#FCD34D]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
                <div className="space-y-1">
                  {!report.sourceAvailable && <p>Upstream catalogue was unavailable; results cover only other readable sources.</p>}
                  {report.sourceError && <p>Source detail: {report.sourceError}</p>}
                  {report.customSourceError && <p>Custom catalogue detail: {report.customSourceError}</p>}
                </div>
              </div>
            </div>
          )}

          <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card className="min-w-0 space-y-1">
              <p className="text-xs text-[#A1A1AA]">Health Score</p>
              <p className="font-display text-2xl font-extrabold text-white">{report.totalItems ? `${report.score}%` : "—"}</p>
              <p className="text-[11px] text-[#71717A]">{report.healthyItems} healthy · {report.totalItems} scanned</p>
            </Card>
            <Card className="min-w-0 space-y-1">
              <p className="text-xs text-[#A1A1AA]">Errors</p>
              <p className="font-display text-2xl font-extrabold text-red-300">{report.errorCount}</p>
              <p className="text-[11px] text-[#71717A]">Broken required fields and links</p>
            </Card>
            <Card className="min-w-0 space-y-1">
              <p className="text-xs text-[#A1A1AA]">Warnings</p>
              <p className="font-display text-2xl font-extrabold text-amber-300">{report.warningCount}</p>
              <p className="text-[11px] text-[#71717A]">Duplicates and incomplete metadata</p>
            </Card>
            <Card className="min-w-0 space-y-1">
              <p className="text-xs text-[#A1A1AA]">Issue Types</p>
              <p className="font-display text-2xl font-extrabold text-white">{Object.keys(report.issueCounts).length}</p>
              <p className="text-[11px] text-[#71717A]">Scanned {new Date(report.checkedAt).toLocaleString()}</p>
            </Card>
          </div>

          <Card className="min-w-0 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-white">Findings</h2>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex gap-1 rounded-xl border border-white/10 bg-[#0A0A0D] p-1">
                  {(["all", "error", "warning"] as SeverityFilter[]).map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setSeverity(value)}
                      className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize ${
                        severity === value ? "bg-[#E50936] text-white" : "text-[#A1A1AA] hover:text-white"
                      }`}
                    >
                      {value}
                    </button>
                  ))}
                </div>
                <Link href="/admin/streams">
                  <Button size="sm" variant="secondary">Check Streams</Button>
                </Link>
              </div>
            </div>

            <div className="relative">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter findings by title, link, issue, field…"
                className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] px-3 py-2 text-sm text-white outline-none focus:border-[#E50936]"
              />
            </div>

            {filtered.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 p-8 text-center">
                <CheckCircle2 className="mx-auto mb-2 h-7 w-7 text-emerald-400" />
                <p className="text-sm font-semibold text-white">
                  {report.issues.length === 0
                    ? report.totalItems === 0
                      ? "No catalogue items were available to scan"
                      : "No metadata issues found in scanned items"
                    : "No findings match these filters"}
                </p>
                {report.issues.length === 0 && report.totalItems > 0 && (
                  <p className="mt-1 text-xs text-[#A1A1AA]">This does not verify live playback or external subtitles.</p>
                )}
              </div>
            ) : (
              <div className="space-y-2">
                {filtered.map((issue: ContentHealthIssue, index) => (
                  <div key={`${issue.itemKey}-${issue.code}-${index}`} className="min-w-0 rounded-xl border border-white/10 bg-[#0A0A0D] p-3.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {issue.severity === "error" ? (
                            <XCircle className="h-4 w-4 flex-none text-red-400" />
                          ) : (
                            <AlertTriangle className="h-4 w-4 flex-none text-amber-300" />
                          )}
                          <Badge tone={issue.severity === "error" ? "red" : "orange"}>{issue.severity}</Badge>
                          <code className="break-all text-[11px] text-[#A1A1AA]">{issue.code}</code>
                          {issue.field && <span className="text-[11px] text-[#71717A]">field: {issue.field}</span>}
                        </div>
                        <p className="mt-2 break-words text-sm font-semibold text-white">{issue.title || "Untitled catalogue item"}</p>
                        <p className="mt-1 text-xs leading-relaxed text-[#A1A1AA]">{issue.message}</p>
                        {issue.link && <p className="mt-1 break-all text-[11px] text-[#71717A]">{issue.link}</p>}
                      </div>
                      {issue.link && /^https:\/\//i.test(issue.link) && (
                        <Link href={`/details?url=${encodeURIComponent(issue.link)}`} target="_blank">
                          <Button size="sm" variant="ghost"><ExternalLink className="h-3.5 w-3.5" /> View</Button>
                        </Link>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="grid min-w-0 gap-4 md:grid-cols-2">
            <div>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#A1A1AA]">Checks run</h2>
              <ul className="space-y-1 text-xs text-[#D4D4D8]">
                {report.checksRun.map((check) => <li key={check}>• {check}</li>)}
              </ul>
            </div>
            <div>
              <h2 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#A1A1AA]">Not checked</h2>
              <ul className="space-y-1 text-xs text-[#A1A1AA]">
                {report.checksNotRun.map((check) => <li key={check}>• {check}</li>)}
              </ul>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}
