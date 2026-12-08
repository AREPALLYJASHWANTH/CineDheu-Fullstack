"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Flag,
  MessageSquare,
  RefreshCw,
  Sparkles,
  Tv,
  XCircle
} from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { RequestTitleModal } from "@/components/shared/request-title-modal";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";
import type { UserFeedbackStatus, UserStreamReportSummary, UserTitleRequestSummary } from "@/lib/user-feedback";

const STATUS_META: Record<
  UserFeedbackStatus,
  { label: string; tone: "orange" | "gold" | "green" | "red"; icon: typeof Clock }
> = {
  pending: { label: "Pending", tone: "orange", icon: Clock },
  in_progress: { label: "In Progress", tone: "gold", icon: RefreshCw },
  resolved: { label: "Resolved", tone: "green", icon: CheckCircle2 },
  rejected: { label: "Not Added", tone: "red", icon: XCircle }
};

function formatDate(value: string | null): string {
  if (!value) return "Unknown date";
  const date = new Date(value);
  return Number.isFinite(date.getTime()) ? date.toLocaleString() : "Unknown date";
}

function StatusBadge({ status }: { status: UserFeedbackStatus }) {
  const meta = STATUS_META[status];
  const Icon = meta.icon;
  return (
    <Badge tone={meta.tone}>
      <Icon className="h-3 w-3" /> {meta.label}
    </Badge>
  );
}

function StatusCount({ status, count }: { status: UserFeedbackStatus; count: number }) {
  const meta = STATUS_META[status];
  return (
    <div className="rounded-xl border border-white/10 bg-[#181B25] p-3">
      <p className="font-display text-xl font-extrabold text-white">{count}</p>
      <p className="mt-0.5 text-[10px] leading-tight text-[#A1A1AA]">{meta.label}</p>
    </div>
  );
}

export default function MyRequestsPage() {
  const { user, authFetch, openAuthModal } = useAuth();
  const [tab, setTab] = useState<"requests" | "reports">("requests");
  const [requests, setRequests] = useState<UserTitleRequestSummary[]>([]);
  const [reports, setReports] = useState<UserStreamReportSummary[]>([]);
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [requestOpen, setRequestOpen] = useState(false);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/user/feedback", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Could not load your requests.");
      setRequests(Array.isArray(json.requests) ? json.requests : []);
      setReports(Array.isArray(json.reports) ? json.reports : []);
      setAdminConfigured(json.firebaseAdminConfigured !== false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your requests.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, user]);

  useEffect(() => {
    if (user) load();
    else setLoading(false);
  }, [user, load]);

  const list = tab === "requests" ? requests : reports;
  const counts = useMemo(() => {
    const result: Record<UserFeedbackStatus, number> = {
      pending: 0,
      in_progress: 0,
      resolved: 0,
      rejected: 0
    };
    for (const item of list) result[item.status] += 1;
    return result;
  }, [list]);

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-white/15 bg-[#11131A] p-8 text-center">
        <MessageSquare className="mx-auto mb-3 h-10 w-10 text-[#E50936]" />
        <h1 className="font-display text-2xl font-extrabold text-white">Sign in to Track Requests</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
          Title requests and broken-stream reports need an account so updates can reach your inbox.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => openAuthModal({ mode: "signin", reason: "Sign in to track your requests and reports." })}>
            Sign in
          </Button>
          <Link href="/browse">
            <Button variant="secondary">
              <Tv className="h-4 w-4" /> Browse Catalog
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
    return <ErrorBanner title="Requests error" message={error} onRetry={load} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Support</span>
          <h1 className="font-display text-2xl font-extrabold text-white">My Requests</h1>
          <p className="text-xs text-[#A1A1AA]">
            {requests.length} title request{requests.length === 1 ? "" : "s"} · {reports.length} stream report
            {reports.length === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="secondary" onClick={load}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" disabled={!adminConfigured} onClick={() => setRequestOpen(true)}>
            <Sparkles className="h-3.5 w-3.5" /> Request a Title
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-white/10 bg-[#11131A] p-4 text-xs text-[#A1A1AA]">
        <p className="max-w-3xl leading-relaxed">
          Requests are reviewed by the catalogue team. Resolved or rejected submissions send an inbox notification with
          any admin note. Broken-stream reports are reviewed from the playback screen.
        </p>
        <Link href="/notifications" className="inline-flex flex-none items-center gap-1.5 font-semibold text-white hover:text-[#FF2D55]">
          <Clock className="h-3.5 w-3.5" /> Open inbox
        </Link>
      </div>

      {!adminConfigured && (
        <div className="rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-4 text-xs text-[#FCD34D]">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
            <p>
              Request tracking is unavailable because server Firestore is not configured. New submissions are disabled
              until the deployment has Firebase Admin credentials.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {(["pending", "in_progress", "resolved", "rejected"] as const).map((status) => (
          <StatusCount key={status} status={status} count={counts[status]} />
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setTab("requests")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            tab === "requests"
              ? "bg-[#E50936] text-white"
              : "border border-white/10 bg-[#11131A] text-[#A1A1AA] hover:text-white"
          }`}
        >
          <Sparkles className="h-3.5 w-3.5" /> Title Requests ({requests.length})
        </button>
        <button
          type="button"
          onClick={() => setTab("reports")}
          className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold ${
            tab === "reports"
              ? "bg-[#E50936] text-white"
              : "border border-white/10 bg-[#11131A] text-[#A1A1AA] hover:text-white"
          }`}
        >
          <Flag className="h-3.5 w-3.5" /> Stream Reports ({reports.length})
        </button>
      </div>

      {list.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11131A] p-10 text-center">
          <MessageSquare className="mx-auto mb-3 h-9 w-9 text-[#71717A]" />
          <p className="text-sm font-bold text-white">
            {tab === "requests" ? "No title requests yet" : "No stream reports yet"}
          </p>
          <p className="mt-1 text-xs text-[#71717A]">
            {tab === "requests"
              ? "Use Request a Title when a movie or series is missing from the catalogue."
              : "Use the report button in the player if a stream will not play."}
          </p>
          {tab === "requests" && (
            <Button size="sm" className="mt-4" disabled={!adminConfigured} onClick={() => setRequestOpen(true)}>
              <Sparkles className="h-3.5 w-3.5" /> Request a Title
            </Button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {tab === "requests"
            ? requests.map((item) => (
                <Card key={item.id} className="space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="break-words text-sm font-bold text-white">{item.title || "Untitled request"}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        <Badge>{item.mediaType || "movie"}</Badge>
                        {item.language && <Badge>{item.language}</Badge>}
                      </div>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>

                  {item.notes && <p className="break-words text-xs text-[#D4D4D8]">Notes: {item.notes}</p>}
                  {item.adminNote && (
                    <p className="break-words rounded-xl border border-[#10B981]/25 bg-[#10B981]/10 p-2.5 text-xs text-[#6EE7B7]">
                      Admin note: {item.adminNote}
                    </p>
                  )}
                  <p className="text-[11px] text-[#71717A]">Requested {formatDate(item.createdAt)}</p>
                </Card>
              ))
            : reports.map((item) => (
                <Card key={item.id} className="space-y-2.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="break-words text-sm font-bold text-white">{item.title || "Stream report"}</h2>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5">
                        {item.server && <Badge tone="primary">{item.server}</Badge>}
                        {item.episodeId && item.episodeId !== "0" && <Badge>Episode {item.episodeId}</Badge>}
                      </div>
                    </div>
                    <StatusBadge status={item.status} />
                  </div>

                  {item.reason && <p className="break-words text-xs text-[#FCA5A5]">Issue: {item.reason}</p>}
                  {item.adminNote && (
                    <p className="break-words rounded-xl border border-[#10B981]/25 bg-[#10B981]/10 p-2.5 text-xs text-[#6EE7B7]">
                      Admin note: {item.adminNote}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[11px] text-[#71717A]">Reported {formatDate(item.createdAt)}</p>
                    {item.contentUrl && (
                      <Link href={`/details?url=${encodeURIComponent(item.contentUrl)}`}>
                        <Button size="sm" variant="secondary">
                          <ExternalLink className="h-3.5 w-3.5" /> View title
                        </Button>
                      </Link>
                    )}
                  </div>
                </Card>
              ))}
        </div>
      )}

      <RequestTitleModal open={requestOpen} onClose={() => setRequestOpen(false)} onSubmitted={load} />
    </div>
  );
}
