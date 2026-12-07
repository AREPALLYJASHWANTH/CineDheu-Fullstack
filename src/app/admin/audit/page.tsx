"use client";

import React, { useEffect, useState } from "react";
import { Download, FileClock, RefreshCw, Search } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";

type AuditLogEntry = {
  id: string;
  actorUid: string;
  actorEmail: string;
  targetUid: string;
  action: string;
  entity: string;
  before: unknown;
  after: unknown;
  createdAt: string | null;
};

export default function AdminAuditPage() {
  const { authFetch } = useAuth();
  const [scope, setScope] = useState<"admin" | "vip">("admin");
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [search, setSearch] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState<"csv" | "json" | null>(null);

  const load = async (targetScope = scope) => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch(`/api/admin/audit?scope=${encodeURIComponent(targetScope)}`, {
        cache: "no-store"
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load audit logs.");
      setLogs(json.logs || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load audit logs.");
    } finally {
      setLoading(false);
    }
  };

  const exportLogs = async (format: "csv" | "json") => {
    setExporting(format);
    setError("");
    try {
      const res = await authFetch(
        `/api/admin/audit/export?scope=${encodeURIComponent(scope)}&format=${format}`,
        { cache: "no-store" }
      );
      if (!res.ok) {
        const json = await res.json().catch(() => null);
        throw new Error(json?.error?.message || "Audit export failed.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `novafilm-${scope === "vip" ? "vipAudit" : "adminAudit"}-${new Date().toISOString().slice(0, 10)}.${format}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Audit export failed.");
    } finally {
      setExporting(null);
    }
  };

  useEffect(() => {
    load(scope);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope]);

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error && logs.length === 0) return <ErrorBanner title="Audit log error" message={error} onRetry={() => load(scope)} />;

  const filtered = logs.filter((l) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return `${l.action} ${l.entity} ${l.actorEmail} ${l.actorUid} ${l.targetUid}`
      .toLowerCase()
      .includes(q);
  });

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Audit Logs</h1>
          <p className="text-xs text-[#A1A1AA]">
            Immutable server-written trail for privileged administrative and VIP membership/payment mutations.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setScope("admin")}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
              scope === "admin"
                ? "bg-[#E50936] text-white"
                : "border border-white/10 bg-[#11131A] text-[#A1A1AA]"
            }`}
          >
            Admin Audit
          </button>
          <button
            type="button"
            onClick={() => setScope("vip")}
            className={`rounded-xl px-3.5 py-2 text-xs font-semibold ${
              scope === "vip"
                ? "bg-[#FBBF24] text-black"
                : "border border-white/10 bg-[#11131A] text-[#A1A1AA]"
            }`}
          >
            VIP Audit
          </button>
          <Button size="sm" variant="secondary" onClick={() => load(scope)}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" variant="secondary" onClick={() => exportLogs("csv")} disabled={exporting !== null}>
            <Download className="h-3.5 w-3.5" /> {exporting === "csv" ? "Exporting…" : "CSV"}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => exportLogs("json")} disabled={exporting !== null}>
            <Download className="h-3.5 w-3.5" /> {exporting === "json" ? "Exporting…" : "JSON"}
          </Button>
        </div>
      </div>

      <Card className="space-y-4">
        {error && <ErrorBanner title="Audit log error" message={error} onRetry={() => setError("")} />}
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#71717A]" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by action, entity, actor email or UID..."
            className="w-full rounded-xl border border-white/15 bg-[#0A0A0D] py-2 pl-9 pr-3 text-sm text-white outline-none focus:border-[#E50936]"
          />
        </div>

        <div className="space-y-2.5">
          {filtered.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 p-8 text-center text-xs text-[#A1A1AA]">
              No audit entries found in the <code>{scope === "vip" ? "vipAudit" : "adminAudit"}</code> collection.
            </div>
          ) : (
            filtered.map((l) => {
              const isOpen = expandedId === l.id;
              return (
                <div key={l.id} className="rounded-xl border border-white/10 bg-[#0A0A0D] p-3.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <FileClock className="h-3.5 w-3.5 text-[#E50936]" />
                      <Badge tone={scope === "vip" ? "gold" : "primary"}>{l.action}</Badge>
                      <span className="break-all font-semibold text-white">{l.entity}</span>
                      {l.targetUid ? <span className="font-mono text-[#A1A1AA]">target: {l.targetUid}</span> : null}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-[#71717A]">
                        by {l.actorEmail || l.actorUid || "system"} •{" "}
                        {l.createdAt ? new Date(l.createdAt).toLocaleString() : ""}
                      </span>
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : l.id)}
                        className="text-[#60A5FA] hover:underline"
                      >
                        {isOpen ? "Hide diff" : "View diff"}
                      </button>
                    </div>
                  </div>
                  {isOpen && (
                    <div className="mt-3 grid min-w-0 gap-3 border-t border-white/10 pt-3 md:grid-cols-2">
                      <div className="min-w-0">
                        <p className="mb-1 font-semibold text-[#A1A1AA]">Before</p>
                        <pre className="max-h-48 overflow-auto rounded-lg bg-[#11131A] p-2.5 text-[11px] text-[#FCA5A5]">
                          {JSON.stringify(l.before ?? null, null, 2)}
                        </pre>
                      </div>
                      <div className="min-w-0">
                        <p className="mb-1 font-semibold text-[#A1A1AA]">After</p>
                        <pre className="max-h-48 overflow-auto rounded-lg bg-[#11131A] p-2.5 text-[11px] text-[#6EE7B7]">
                          {JSON.stringify(l.after ?? null, null, 2)}
                        </pre>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      </Card>
    </div>
  );
}
