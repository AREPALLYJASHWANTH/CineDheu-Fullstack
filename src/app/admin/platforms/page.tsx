"use client";

import React, { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Check, Crown, Eye, EyeOff, RefreshCw } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { fetchHomeWithFallback } from "@/lib/client/catalogue-fetch";
import { buildAdminDiscoveryRows, type DiscoveryManageRow } from "@/lib/admin/discovery-helpers";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";
import { toast } from "sonner";

export default function AdminPlatformsPage() {
  const { authFetch } = useAuth();
  const [ott, setOtt] = useState<DiscoveryManageRow[]>([]);
  const [genres, setGenres] = useState<DiscoveryManageRow[]>([]);
  const [languages, setLanguages] = useState<DiscoveryManageRow[]>([]);
  const [allVipCats, setAllVipCats] = useState<string[]>([]);
  const [filterMode, setFilterMode] = useState<"all" | "hidden">("all");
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

      let nextOtt: DiscoveryManageRow[] = json.ott || [];
      let nextGenres: DiscoveryManageRow[] = json.genres || [];
      let nextLangs: DiscoveryManageRow[] = json.languages || [];
      setAllVipCats(Array.isArray(json.vipCategories) ? json.vipCategories : []);

      if (!nextOtt.length && !nextGenres.length && !nextLangs.length) {
        const home = await fetchHomeWithFallback(null, { raw: true, fetcher: authFetch }).catch(() => null);
        const rules = json.rules || {};
        const vipCategories: string[] = json.vipCategories || [];
        if (home) {
          nextOtt = buildAdminDiscoveryRows({
            kind: "ott",
            items: home.ottPlatforms || [],
            hidden: rules.hiddenOtt || [],
            order: rules.ottOrder || [],
            vipCategories
          });
          nextGenres = buildAdminDiscoveryRows({
            kind: "named",
            items: home.genres || [],
            hidden: rules.hiddenGenres || [],
            order: rules.genreOrder || [],
            vipCategories
          });
          nextLangs = buildAdminDiscoveryRows({
            kind: "named",
            items: home.languages || [],
            hidden: rules.hiddenLanguages || [],
            order: rules.languageOrder || [],
            vipCategories
          });
        } else {
          // Even if upstream is offline, still expose hidden/saved entries so admins can restore them.
          nextOtt = buildAdminDiscoveryRows({
            kind: "ott",
            items: [],
            hidden: rules.hiddenOtt || [],
            order: rules.ottOrder || [],
            vipCategories
          });
          nextGenres = buildAdminDiscoveryRows({
            kind: "named",
            items: [],
            hidden: rules.hiddenGenres || [],
            order: rules.genreOrder || [],
            vipCategories
          });
          nextLangs = buildAdminDiscoveryRows({
            kind: "named",
            items: [],
            hidden: rules.hiddenLanguages || [],
            order: rules.languageOrder || [],
            vipCategories
          });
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
      const managedLower = new Set([
        ...ott.flatMap((x) => [x.slug, x.name].filter(Boolean).map((v) => String(v).toLowerCase())),
        ...genres.map((x) => x.name.toLowerCase()),
        ...languages.map((x) => x.name.toLowerCase())
      ]);
      const preservedOtherVipCats = allVipCats.filter((c) => !managedLower.has(c.toLowerCase()));
      const vipCategories = [
        ...preservedOtherVipCats,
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
      await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const enableAll = () => {
    setOtt((prev) => prev.map((x) => ({ ...x, visible: true })));
    setGenres((prev) => prev.map((x) => ({ ...x, visible: true })));
    setLanguages((prev) => prev.map((x) => ({ ...x, visible: true })));
    toast.info("Marked all hidden platforms, genres & languages visible. Click Save Changes to apply.");
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Platforms error" message={error} onRetry={load} />;

  const totalHidden =
    ott.filter((x) => !x.visible).length +
    genres.filter((x) => !x.visible).length +
    languages.filter((x) => !x.visible).length;

  const renderColumn = (
    title: string,
    list: DiscoveryManageRow[],
    setter: React.Dispatch<React.SetStateAction<DiscoveryManageRow[]>>
  ) => {
    const hiddenCount = list.filter((x) => !x.visible).length;
    const displayed = list
      .map((item, idx) => ({ item, idx }))
      .filter(({ item }) => (filterMode === "hidden" ? !item.visible : true));

    return (
      <Card className="min-w-0 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-white">{title}</h2>
          <div className="flex items-center gap-1.5 text-[11px]">
            {hiddenCount > 0 && <Badge tone="orange">{hiddenCount} hidden</Badge>}
            <span className="text-[#71717A]">{list.length} total</span>
          </div>
        </div>
        <div className="max-h-96 divide-y divide-white/10 overflow-y-auto pr-1">
          {displayed.length === 0 ? (
            <p className="py-4 text-center text-xs text-[#71717A]">
              {filterMode === "hidden" ? "No hidden items in this category." : "No items found."}
            </p>
          ) : (
            displayed.map(({ item, idx }) => (
              <div
                key={(item.slug || item.name) + idx}
                className={`flex items-center justify-between gap-2 py-2.5 text-xs ${
                  !item.visible ? "opacity-85" : ""
                }`}
              >
                <div className="min-w-0 flex items-center gap-2">
                  <span className={`truncate font-medium ${item.visible ? "text-white" : "line-through text-[#A1A1AA]"}`}>
                    {item.name}
                  </span>
                  {!item.visible && <Badge tone="red">Disabled</Badge>}
                </div>
                <div className="flex flex-none items-center gap-1.5">
                  <button
                    type="button"
                    title={item.vipOnly ? "Remove VIP gate" : "Mark VIP Only"}
                    onClick={() =>
                      setter((prev) => prev.map((x, i) => (i === idx ? { ...x, vipOnly: !x.vipOnly } : x)))
                    }
                    className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                      item.vipOnly ? "border-[#FBBF24]/50 bg-[#FBBF24]/20 text-[#FBBF24]" : "border-white/10 text-[#71717A]"
                    }`}
                  >
                    <Crown className="inline h-2.5 w-2.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setter((prev) => prev.map((x, i) => (i === idx ? { ...x, visible: !x.visible } : x)))
                    }
                    aria-label={`${item.visible ? "Disable" : "Enable"} ${item.name}`}
                    className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10px] font-bold transition-colors ${
                      item.visible
                        ? "border-[#10B981]/35 bg-[#10B981]/15 text-[#6EE7B7] hover:bg-[#10B981]/25"
                        : "border-[#EF4444]/40 bg-[#EF4444]/15 text-[#FCA5A5] hover:bg-[#EF4444]/25"
                    }`}
                  >
                    {item.visible ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                    {item.visible ? "Active" : "Enable"}
                  </button>
                  <button
                    type="button"
                    disabled={idx === 0}
                    aria-label={`Move ${item.name} up`}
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
                    aria-label={`Move ${item.name} down`}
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
            ))
          )}
        </div>
      </Card>
    );
  };

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">OTT · Genres · Languages</h1>
          <p className="text-xs text-[#A1A1AA]">
            Toggle visibility (including disabled platforms like Netflix), reorder rails, and gate VIP categories.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="inline-flex rounded-xl border border-white/10 bg-[#11131A] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setFilterMode("all")}
              className={`rounded-lg px-2.5 py-1 font-semibold ${filterMode === "all" ? "bg-white/15 text-white" : "text-[#A1A1AA]"}`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setFilterMode("hidden")}
              className={`rounded-lg px-2.5 py-1 font-semibold ${filterMode === "hidden" ? "bg-[#E50936] text-white" : "text-[#A1A1AA]"}`}
            >
              Disabled ({totalHidden})
            </button>
          </div>
          {totalHidden > 0 && (
            <Button size="sm" variant="ghost" onClick={enableAll}>
              <Eye className="h-3.5 w-3.5" /> Enable All
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
          <Button size="sm" disabled={saving} onClick={save}><Check className="h-3.5 w-3.5" /> Save Changes</Button>
        </div>
      </div>

      <div className="grid min-w-0 gap-6 lg:grid-cols-3">
        {renderColumn("OTT Platforms", ott, setOtt)}
        {renderColumn("Genres", genres, setGenres)}
        {renderColumn("Languages", languages, setLanguages)}
      </div>
    </div>
  );
}
