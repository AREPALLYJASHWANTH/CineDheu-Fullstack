"use client";

import React, { useEffect, useState } from "react";
import { Check, EyeOff, RefreshCw, Star, Trash2, X } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner, VipBadge } from "@/components/shared/ui";
import { toast } from "sonner";

export default function AdminReviewsPage() {
  const { authFetch } = useAuth();
  const [reviews, setReviews] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/reviews", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load reviews.");
      setReviews(json.reviews || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const moderate = async (id: string, status: "approved" | "rejected" | "hidden") => {
    try {
      const res = await authFetch("/api/admin/reviews", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, status })
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json?.error?.message || "Moderation failed.");
        return;
      }
      toast.success(`Review ${status} & community verdict updated`);
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Moderation failed.");
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm("Delete this review permanently?")) return;
    try {
      const res = await authFetch(`/api/admin/reviews?id=${encodeURIComponent(id)}`, { method: "DELETE" });
      if (!res.ok) {
        const json = await res.json().catch(() => ({}));
        toast.error(json?.error?.message || "Delete failed.");
        return;
      }
      toast.success("Review deleted");
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Reviews error" message={error} onRetry={load} />;

  const filtered = statusFilter === "all" ? reviews : reviews.filter((r) => r.status === statusFilter);

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Review Moderation</h1>
          <p className="text-xs text-[#A1A1AA]">Approve, reject, hide, or remove reviews with automatic verdict aggregation.</p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 rounded-xl border border-white/10 bg-[#11131A] px-3 text-xs text-white"
          >
            <option value="all">All ({reviews.length})</option>
            <option value="pending">Pending</option>
            <option value="approved">Approved</option>
            <option value="rejected">Rejected</option>
            <option value="hidden">Hidden</option>
          </select>
          <Button size="sm" variant="secondary" onClick={load}><RefreshCw className="h-3.5 w-3.5" /></Button>
        </div>
      </div>

      <Card className="divide-y divide-white/10">
        {filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#71717A]">No reviews in this filter.</div>
        ) : (
          filtered.map((r) => (
            <div key={r.id} className="flex flex-wrap items-start justify-between gap-4 py-4 text-xs">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <strong className="text-white">{r.authorName}</strong>
                  {r.authorIsVip && <VipBadge compact />}
                  <Badge tone={r.status === "approved" ? "green" : r.status === "pending" ? "orange" : "red"}>
                    {r.status}
                  </Badge>
                  <span className="inline-flex items-center gap-1 font-bold text-[#FBBF24]">
                    <Star className="h-3 w-3 fill-current" /> {r.rating}/10
                  </span>
                </div>
                <div className="text-[11px] text-[#71717A]">{r.title}</div>
                <p className="break-words text-[#D4D4D8]">{r.comment}</p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {r.status !== "approved" && (
                  <Button size="sm" onClick={() => moderate(r.id, "approved")}><Check className="h-3.5 w-3.5" /> Approve</Button>
                )}
                {r.status !== "rejected" && (
                  <Button size="sm" variant="secondary" onClick={() => moderate(r.id, "rejected")}><X className="h-3.5 w-3.5" /> Reject</Button>
                )}
                {r.status !== "hidden" && (
                  <Button size="sm" variant="ghost" onClick={() => moderate(r.id, "hidden")}><EyeOff className="h-3.5 w-3.5" /> Hide</Button>
                )}
                <Button size="sm" variant="danger" onClick={() => remove(r.id)}><Trash2 className="h-3.5 w-3.5" /></Button>
              </div>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
