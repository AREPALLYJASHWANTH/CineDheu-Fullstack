"use client";

import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, Crown, RefreshCw } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { fetchHomeWithFallback } from "@/lib/client/catalogue-fetch";
import { buildAdminDiscoveryRows } from "@/lib/admin/discovery-helpers";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";
import { toast } from "sonner";

interface SectionRow {
  id: string;
  title: string;
  count: number;
  visible: boolean;
  vipOnly: boolean;
}

export default function AdminSectionsPage() {
  const { authFetch } = useAuth();
  const [sections, setSections] = useState<SectionRow[]>([]);
  const [vipCats, setVipCats] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/sections", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load sections.");
      let secs: SectionRow[] = json.sections || [];
      const vipList: string[] = json.vipCategories || [];
      if (!secs.length) {
        const home = await fetchHomeWithFallback(null, { raw: true, fetcher: authFetch }).catch(() => null);
        const rules = json.rules || {};
        const merged = buildAdminDiscoveryRows({
          kind: "section",
          items: home?.sections || [],
          hidden: rules.hiddenSections || [],
          order: rules.sectionOrder || [],
          vipCategories: vipList
        });
        secs = merged.map((r) => ({
          id: r.id || r.name,
          title: r.name,
          count: r.count || 0,
          visible: r.visible,
          vipOnly: r.vipOnly
        }));
      }
      setSections(secs);
      setVipCats(vipList);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Load failed.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const move = (idx: number, dir: -1 | 1) => {
    const nextIdx = idx + dir;
    if (nextIdx < 0 || nextIdx >= sections.length) return;
    const copy = [...sections];
    [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
    setSections(copy);
  };

  const save = async () => {
    setSaving(true);
    try {
      const otherVipCats = vipCats.filter(
        (c) => !sections.some((s) => s.title.toLowerCase() === c.toLowerCase() || s.id.toLowerCase() === c.toLowerCase())
      );
      const nextVipCats = [
        ...otherVipCats,
        ...sections.filter((s) => s.vipOnly).map((s) => s.title)
      ];
      const res = await authFetch("/api/admin/sections", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hiddenSections: sections.filter((s) => !s.visible).map((s) => s.id),
          sectionOrder: sections.map((s) => s.id),
          vipCategories: nextVipCats
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Save failed.");
      toast.success("Home sections saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Sections error" message={error} onRetry={load} />;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Sections &amp; Rails</h1>
          <p className="text-xs text-[#A1A1AA]">Reorder home sections, toggle visibility, or gate a category as VIP Only.</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
          <Button size="sm" disabled={saving} onClick={save}><Check className="h-3.5 w-3.5" /> Save Layout</Button>
        </div>
      </div>

      <Card className="divide-y divide-white/10">
        {sections.map((s, idx) => (
          <div key={s.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <strong className={s.visible ? "text-white" : "line-through text-[#A1A1AA]"}>{s.title}</strong>
                {!s.visible && <Badge tone="red">Hidden</Badge>}
              </div>
              <div className="break-all text-[11px] text-[#71717A]">{s.count} titles · {s.id}</div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setSections((prev) => prev.map((x) => (x.id === s.id ? { ...x, vipOnly: !x.vipOnly } : x)))
                }
                className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
                  s.vipOnly ? "border-[#FBBF24]/50 bg-[#FBBF24]/20 text-[#FBBF24]" : "border-white/10 text-[#71717A]"
                }`}
              >
                <Crown className="h-3 w-3" /> {s.vipOnly ? "VIP Category" : "Free"}
              </button>
              <label className="flex items-center gap-1.5 text-[#A1A1AA]">
                <input
                  type="checkbox"
                  checked={s.visible}
                  onChange={(e) =>
                    setSections((prev) => prev.map((x) => (x.id === s.id ? { ...x, visible: e.target.checked } : x)))
                  }
                />
                Visible
              </label>
              <Button size="sm" variant="ghost" disabled={idx === 0} onClick={() => move(idx, -1)}>
                <ArrowUp className="h-3.5 w-3.5" />
              </Button>
              <Button size="sm" variant="ghost" disabled={idx === sections.length - 1} onClick={() => move(idx, 1)}>
                <ArrowDown className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>
        ))}
      </Card>
    </div>
  );
}
