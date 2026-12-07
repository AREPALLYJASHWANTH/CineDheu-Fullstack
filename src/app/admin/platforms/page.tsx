"use client";

import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, Crown, RefreshCw } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { fetchHomeWithFallback } from "@/lib/client/catalogue-fetch";
import { Button, Card, ErrorBanner } from "@/components/shared/ui";
import { toast } from "sonner";

interface DiscoveryItem {
  name: string;
  slug?: string;
  url?: string;
  visible: boolean;
  vipOnly: boolean;
}

export default function AdminPlatformsPage() {
  const { authFetch } = useAuth();
  const [ott, setOtt] = useState<DiscoveryItem[]>([]);
  const [genres, setGenres] = useState<DiscoveryItem[]>([]);
  const [languages, setLanguages] = useState<DiscoveryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/platforms", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load platforms.");
      let nextOtt: DiscoveryItem[] = json.ott || [];
      let nextGenres: DiscoveryItem[] = json.genres || [];
      let nextLangs: DiscoveryItem[] = json.languages || [];
      if (!nextOtt.length && !nextGenres.length) {
        const home = await fetchHomeWithFallback(null).catch(() => null);
        if (home) {
          const vipSet = new Set((json.vipCategories || []).map((c: string) => c.toLowerCase()));
          nextOtt = home.ottPlatforms.map((p) => ({
            name: p.name,
            slug: p.slug,
            visible: true,
            vipOnly: vipSet.has(p.slug.toLowerCase()) || vipSet.has(p.name.toLowerCase())
          }));
          nextGenres = home.genres.map((g) => ({
            name: g.name,
            visible: true,
            vipOnly: vipSet.has(g.name.toLowerCase())
          }));
          nextLangs = home.languages.map((l) => ({
            name: l.name,
            visible: true,
            vipOnly: vipSet.has(l.name.toLowerCase())
          }));
        }
      }
      setOtt(nextOtt);
      setGenres(nextGenres);
      setLanguages(nextLangs);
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

  const save = async () => {
    setSaving(true);
    try {
      const vipCategories = [
        ...ott.filter((x) => x.vipOnly).map((x) => x.slug || x.name),
        ...genres.filter((x) => x.vipOnly).map((x) => x.name),
        ...languages.filter((x) => x.vipOnly).map((x) => x.name)
      ];
      const res = await authFetch("/api/admin/platforms", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          hiddenOtt: ott.filter((x) => !x.visible).map((x) => x.slug || x.name),
          ottOrder: ott.map((x) => x.slug || x.name),
          hiddenGenres: genres.filter((x) => !x.visible).map((x) => x.name),
          genreOrder: genres.map((x) => x.name),
          hiddenLanguages: languages.filter((x) => !x.visible).map((x) => x.name),
          languageOrder: languages.map((x) => x.name),
          vipCategories
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Save failed.");
      toast.success("OTT, Genres & Languages saved");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Platforms error" message={error} onRetry={load} />;

  const renderColumn = (
    title: string,
    list: DiscoveryItem[],
    setter: React.Dispatch<React.SetStateAction<DiscoveryItem[]>>
  ) => (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-base font-bold text-white">{title}</h2>
        <span className="text-xs text-[#71717A]">{list.length}</span>
      </div>
      <div className="max-h-96 divide-y divide-white/10 overflow-y-auto pr-1">
        {list.map((item, idx) => (
          <div key={item.name + (item.slug || idx)} className="flex items-center justify-between gap-2 py-2 text-xs">
            <span className="truncate font-medium text-white">{item.name}</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setter((prev) => prev.map((x, i) => (i === idx ? { ...x, vipOnly: !x.vipOnly } : x)))
                }
                className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                  item.vipOnly ? "border-[#FBBF24]/50 bg-[#FBBF24]/20 text-[#FBBF24]" : "border-white/10 text-[#71717A]"
                }`}
              >
                <Crown className="inline h-2.5 w-2.5" />
              </button>
              <input
                type="checkbox"
                checked={item.visible}
                onChange={(e) =>
                  setter((prev) => prev.map((x, i) => (i === idx ? { ...x, visible: e.target.checked } : x)))
                }
                aria-label={`Show ${item.name}`}
              />
              <button
                type="button"
                disabled={idx === 0}
                onClick={() =>
                  setter((prev) => {
                    const copy = [...prev];
                    [copy[idx], copy[idx - 1]] = [copy[idx - 1], copy[idx]];
                    return copy;
                  })
                }
                className="p-1 text-[#A1A1AA] hover:text-white disabled:opacity-30"
              >
                <ArrowUp className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === list.length - 1}
                onClick={() =>
                  setter((prev) => {
                    const copy = [...prev];
                    [copy[idx], copy[idx + 1]] = [copy[idx + 1], copy[idx]];
                    return copy;
                  })
                }
                className="p-1 text-[#A1A1AA] hover:text-white disabled:opacity-30"
              >
                <ArrowDown className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">OTT · Genres · Languages</h1>
          <p className="text-xs text-[#A1A1AA]">Control visibility, order, and VIP category gates.</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="secondary" onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
          <Button size="sm" disabled={saving} onClick={save}><Check className="h-3.5 w-3.5" /> Save Changes</Button>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {renderColumn("OTT Platforms", ott, setOtt)}
        {renderColumn("Genres", genres, setGenres)}
        {renderColumn("Languages", languages, setLanguages)}
      </div>
    </div>
  );
}
