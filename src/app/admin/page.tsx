"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, AlertTriangle, Crown, Film, Megaphone, MessageSquare, RefreshCw, Settings, Sparkles, Users } from "lucide-react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useAuth } from "@/lib/client/auth-context";
import { fetchHomeWithFallback } from "@/lib/client/catalogue-fetch";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";
import { toast } from "sonner";

export default function AdminDashboardPage() {
  const { authFetch, refreshSessionAndVip } = useAuth();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [togglingMaint, setTogglingMaint] = useState(false);

  const loadDashboard = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/dashboard", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Could not load dashboard.");
      if ((json.catalogue?.totalTitles || 0) === 0) {
        const home = await fetchHomeWithFallback(null, { raw: true, fetcher: authFetch }).catch(() => null);
        if (home) {
          const allItems = home.sections.flatMap((s) => s.items);
          json.catalogue = {
            totalTitles: new Set(allItems.map((i) => i.link)).size,
            totalSections: home.sections.length,
            ottPlatforms: home.ottPlatforms.length,
            genres: home.genres.length,
            languages: home.languages.length,
            topTitles: allItems.slice(0, 6),
            topGenres: home.genres.slice(0, 8),
            topOtt: home.ottPlatforms.slice(0, 8)
          };
          json.apiHealth = { ok: true, latencyMs: json.apiHealth?.latencyMs || 0 };
        }
      }
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin metrics.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggleMaintenance = async () => {
    if (!data?.maintenance) return;
    const next = !data.maintenance.active;
    setTogglingMaint(true);
    try {
      const res = await authFetch("/api/admin/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maintenanceMode: next })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to toggle maintenance mode.");
      toast.success(next ? "Maintenance Mode enabled" : "Maintenance Mode disabled");
      await refreshSessionAndVip();
      await loadDashboard();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Toggle failed.");
    } finally {
      setTogglingMaint(false);
    }
  };

  if (loading) return <div className="h-80 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Dashboard error" message={error} onRetry={loadDashboard} />;
  if (!data) return null;

  const chartData = [
    { name: "Users", count: data.users?.total || 0 },
    { name: "VIP Active", count: data.vip?.active || 0 },
    { name: "VIP Expired", count: data.vip?.expired || 0 },
    { name: "Reviews", count: data.reviews?.total || 0 },
    { name: "Broadcasts", count: data.broadcasts?.total || 0 },
    { name: "AI KB", count: data.ai?.knowledgeEntries || 0 }
  ];

  const revenueText =
    Object.entries(data.vip?.revenueByCurrency || {})
      .map(([c, amt]) => `${c} ${amt}`)
      .join(" · ") || "INR 0";

  return (
    <div className="min-w-0 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Dashboard</h1>
          <p className="text-xs text-[#A1A1AA]">
            Catalogue health, VIP analytics, maintenance status, and recent admin actions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" onClick={loadDashboard}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Link href="/admin/broadcasts">
            <Button size="sm">
              <Megaphone className="h-3.5 w-3.5" /> New Broadcast
            </Button>
          </Link>
        </div>
      </div>

      {!data.firebaseAdminConfigured && (
        <div className="flex items-start gap-2.5 rounded-2xl border border-[#F59E0B]/35 bg-[#F59E0B]/10 p-4 text-xs text-[#FCD34D]">
          <AlertTriangle className="mt-0.5 h-4 w-4 flex-none" />
          <div>
            <strong>Server Firebase Admin SDK credentials are not configured:</strong> Live Firestore metrics, user mutations, and VIP administration are currently <strong>BLOCKED</strong> until <code>FIREBASE_SERVICE_ACCOUNT_JSON</code>, <code>FIREBASE_ADMIN_*</code>, or <code>GOOGLE_APPLICATION_CREDENTIALS</code> is set.
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid min-w-0 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="min-w-0 space-y-1">
          <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
            <span>Catalogue Titles</span>
            <Film className="h-4 w-4 text-[#E50936]" />
          </div>
          <div className="font-display text-2xl font-extrabold text-white">{data.catalogue?.totalTitles || 0}</div>
          <div className="text-[11px] text-[#71717A]">
            {data.catalogue?.totalSections || 0} sections · API {data.apiHealth?.ok ? `${data.apiHealth.latencyMs}ms` : "Degraded"}
          </div>
        </Card>

        <Card className="min-w-0 space-y-1">
          <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
            <span>Registered Users</span>
            <Users className="h-4 w-4 text-[#10B981]" />
          </div>
          <div className="font-display text-2xl font-extrabold text-white">{data.users?.total || 0}</div>
          <div className="text-[11px] text-[#71717A]">
            {data.users?.active || 0} active · {data.users?.admins || 0} admin
          </div>
        </Card>

        <Card className="vip-gold-card min-w-0 space-y-1">
          <div className="flex items-center justify-between text-xs text-[#FBBF24]">
            <span>VIP Members &amp; Revenue</span>
            <Crown className="h-4 w-4" />
          </div>
          <div className="font-display text-2xl font-extrabold text-white">{data.vip?.active || 0} active</div>
          <div className="text-[11px] text-[#D4D4D8]">
            Verified revenue: <strong className="text-[#FBBF24]">{revenueText}</strong>
          </div>
        </Card>

        <Card className="min-w-0 space-y-1">
          <div className="flex items-center justify-between text-xs text-[#A1A1AA]">
            <span>Moderation &amp; AI</span>
            <MessageSquare className="h-4 w-4 text-[#F59E0B]" />
          </div>
          <div className="font-display text-2xl font-extrabold text-white">{data.reviews?.pending || 0} pending</div>
          <div className="text-[11px] text-[#71717A]">
            {data.ai?.knowledgeEntries || 0} AI entries · {data.ai?.totalChats || 0} AI chats
          </div>
        </Card>
      </div>

      {/* Maintenance Card + Analytics Chart */}
      <div className="grid min-w-0 gap-6 lg:grid-cols-2">
        <Card className={`min-w-0 space-y-4 ${data.maintenance?.active ? "border-[#EF4444]/40 bg-[#EF4444]/5" : "border-[#F59E0B]/25"}`}>
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
              <Settings className="h-4 w-4 text-[#F59E0B]" /> Maintenance Mode
            </h2>
            <Badge tone={data.maintenance?.active ? "red" : "green"}>
              {data.maintenance?.active ? "ACTIVE (User Panel Locked)" : "Live / Off"}
            </Badge>
          </div>
          <p className="text-xs text-[#A1A1AA]">
            {data.maintenance?.active
              ? data.maintenance.message
              : "Lock the User Panel and public catalogue APIs with HTTP 503 MAINTENANCE_MODE while keeping Admin access open."}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant={data.maintenance?.active ? "danger" : "primary"}
              disabled={togglingMaint}
              onClick={toggleMaintenance}
            >
              {data.maintenance?.active ? "Disable Maintenance" : "Enable Maintenance"}
            </Button>
            <Link href="/admin/settings">
              <Button size="sm" variant="secondary">
                Configure Details
              </Button>
            </Link>
          </div>
        </Card>

        <Card className="min-w-0 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
              <Activity className="h-4 w-4 text-[#E50936]" /> Platform Overview
            </h2>
            <span className="text-[11px] text-[#71717A]">Live counts</span>
          </div>
          <div className="h-44 w-full min-w-0 overflow-hidden">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData}>
                <XAxis dataKey="name" stroke="#71717A" fontSize={11} />
                <YAxis stroke="#71717A" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#11131A",
                    borderColor: "rgba(255,255,255,0.15)",
                    borderRadius: "12px",
                    fontSize: "12px"
                  }}
                />
                <Bar dataKey="count" fill="#E50936" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Top Titles & Recent Audit */}
      <div className="grid min-w-0 gap-6 lg:grid-cols-2">
        <Card className="min-w-0 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-white">Top Catalogue Titles</h2>
            <Link href="/admin/catalogue" className="text-xs text-[#E50936] hover:underline">Manage →</Link>
          </div>
          <div className="space-y-2">
            {(data.catalogue?.topTitles || []).map((t: any) => (
              <div key={t.link} className="flex items-center gap-3 rounded-xl bg-[#181B25] p-2.5 text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={t.image} alt="" className="h-10 w-7 rounded object-cover" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-semibold text-white">{t.title}</div>
                  <div className="text-[11px] text-[#71717A]">{t.type} · {t.quality || "—"}</div>
                </div>
                {t.accessLevel === "vip_only" && <Badge tone="gold">VIP</Badge>}
              </div>
            ))}
          </div>
        </Card>

        <Card className="min-w-0 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-bold text-white">Recent Audit Events</h2>
            <Link href="/admin/audit" className="text-xs text-[#E50936] hover:underline">Full log →</Link>
          </div>
          {!data.recentAudit?.length ? (
            <p className="text-xs text-[#71717A]">No audit events recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {data.recentAudit.slice(0, 8).map((a: any) => (
                <div key={a.id} className="flex min-w-0 items-center justify-between gap-2 rounded-xl bg-[#181B25] p-2.5 text-xs">
                  <div className="min-w-0 flex-1">
                    <strong className="block truncate text-white">{a.action}</strong>
                    <div className="truncate text-[11px] text-[#71717A]">
                      {a.actorEmail || a.actorUid} · {a.entity}
                    </div>
                  </div>
                  <span className="flex-none text-[10px] text-[#71717A]">
                    {a.createdAt ? new Date(a.createdAt).toLocaleDateString() : "—"}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
