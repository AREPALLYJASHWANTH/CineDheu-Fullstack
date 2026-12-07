"use client";

import React, { useEffect, useState } from "react";
import { Check, Clock, Flag, RefreshCw, Sparkles, Trash2, X } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";
import { toast } from "sonner";

type FeedbackEntry = {
  id: string;
  title?: string;
  mediaType?: string;
  language?: string;
  notes?: string;
  contentUrl?: string;
  episodeId?: string;
  server?: string;
  reason?: string;
  email?: string;
  uid?: string;
  status: "pending" | "in_progress" | "resolved" | "rejected";
  adminNote?: string;
  createdAt?: string | null;
};

export default function AdminRequestsPage() {
  const { authFetch } = useAuth();
  const [tab, setTab] = useState<"requests" | "reports">("requests");
  const [statusFilter, setStatusFilter] = useState("all");
  const [requests, setRequests] = useState<FeedbackEntry[]>([]);
  const [reports, setReports] = useState<FeedbackEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/feedback", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load feedback queue.");
      setRequests(json.requests || []);
      setReports(json.reports || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load queue.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const updateStatus = async (
    kind: "request" | "report",
    id: string,
    status: "pending" | "in_progress" | "resolved" | "rejected"
  ) => {
    let adminNote = "";
    if (status === "resolved" || status === "rejected") {
      const promptRes = window.prompt(
        `Optional message sent to requester inbox (${status}):`,
        status === "resolved" ? (kind === "request" ? "Added to NovaFilm!" : "Fixed on server.") : ""
      );
      if (promptRes === null) return;
      adminNote = promptRes.trim();
    }
    setBusyId(id);
    try {
      const res = await authFetch("/api/admin/feedback", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, id, status, adminNote })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Update failed.");
      toast.success(`Marked ${status}${status === "resolved" ? " & notified user" : ""}`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update.");
    } finally {
      setBusyId(null);
    }
  };

  const removeItem = async (kind: "request" | "report", id: string) => {
    if (!window.confirm("Delete this entry permanently?")) return;
    setBusyId(id);
    try {
      const res = await authFetch(`/api/admin/feedback?kind=${kind}&id=${encodeURIComponent(id)}`, {
        method: "DELETE"
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json?.error?.message || "Delete failed.");
      toast.success("Entry deleted");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setBusyId(null);
    }
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Requests & Reports error" message={error} onRetry={load} />;

  const kind = tab === "requests" ? "request" : "report";
  const rawList = tab === "requests" ? requests : reports;
  const filtered = statusFilter === "all" ? rawList : rawList.filter((i) => i.status === statusFilter);

  const pendingReqCount = requests.filter((r) => r.status === "pending").length;
  const pendingRepCount = reports.filter((r) => r.status === "pending").length;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Requests &amp; Broken Streams</h1>
          <p className="text-xs text-[#A1A1AA]">
            Review user title requests and playback link reports. Resolving automatically notifies signed-in submitters.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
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
            {pendingReqCount > 0 && (
              <span className="rounded-full bg-black/40 px-1.5 py-0.5 text-[10px]">{pendingReqCount}</span>
            )}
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
            <Flag className="h-3.5 w-3.5" /> Broken Streams ({reports.length})
            {pendingRepCount > 0 && (
              <span className="rounded-full bg-black/40 px-1.5 py-0.5 text-[10px]">{pendingRepCount}</span>
            )}
          </button>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-9 rounded-xl border border-white/10 bg-[#11131A] px-3 text-xs text-white"
        >
          <option value="all">All ({rawList.length})</option>
          <option value="pending">Pending</option>
          <option value="in_progress">In Progress</option>
          <option value="resolved">Resolved</option>
          <option value="rejected">Rejected</option>
        </select>
      </div>

      <Card className="divide-y divide-white/10">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#71717A]">
            No {tab === "requests" ? "title requests" : "stream reports"} in this filter.
          </div>
        ) : (
          filtered.map((item) => (
            <div key={item.id} className="flex min-w-0 flex-wrap items-start justify-between gap-4 py-4 text-xs">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="break-words text-sm text-white">{item.title || "(Untitled)"}</strong>
                  <Badge
                    tone={
                      item.status === "resolved"
                        ? "green"
                        : item.status === "rejected"
                          ? "red"
                          : item.status === "in_progress"
                            ? "gold"
                            : "orange"
                    }
                  >
                    {item.status}
                  </Badge>
                  {item.mediaType && <Badge>{item.mediaType}</Badge>}
                  {item.language && <Badge>{item.language}</Badge>}
                  {item.server && <Badge tone="primary">{item.server}</Badge>}
                </div>
                {item.reason && <p className="break-words text-[#FCA5A5]">Issue: {item.reason}</p>}
                {item.notes && <p className="break-words text-[#D4D4D8]">{item.notes}</p>}
                {item.adminNote && (
                  <p className="break-words text-[#6EE7B7]">Admin note: {item.adminNote}</p>
                )}
                <div className="break-all text-[11px] text-[#71717A]">
                  {item.email ? `by ${item.email}` : "Guest"}
                  {item.episodeId && item.episodeId !== "0" ? ` · Ep ${item.episodeId}` : ""}
                  {item.createdAt ? ` · ${new Date(item.createdAt).toLocaleString()}` : ""}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {item.status !== "resolved" && (
                  <Button
                    size="sm"
                    disabled={busyId === item.id}
                    onClick={() => updateStatus(kind, item.id, "resolved")}
                  >
                    <Check className="h-3.5 w-3.5" /> Resolve
                  </Button>
                )}
                {item.status === "pending" && (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={busyId === item.id}
                    onClick={() => updateStatus(kind, item.id, "in_progress")}
                  >
                    <Clock className="h-3.5 w-3.5" /> Working
                  </Button>
                )}
                {item.status !== "rejected" && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busyId === item.id}
                    onClick={() => updateStatus(kind, item.id, "rejected")}
                  >
                    <X className="h-3.5 w-3.5" /> Reject
                  </Button>
                )}
                <Button
                  size="sm"
                  variant="danger"
                  disabled={busyId === item.id}
                  onClick={() => removeItem(kind, item.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
