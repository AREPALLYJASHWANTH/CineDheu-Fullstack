"use client";

import React, { useEffect, useMemo, useState } from "react";
import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState
} from "@tanstack/react-table";
import { ArrowUpDown, Crown, Download, Edit, EyeOff, Plus, RefreshCw, Sparkles, Star, Trash2, Upload } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { dedupeByLink, type CatalogueItem } from "@/lib/schemas/catalogue";
import { fetchHomeWithFallback } from "@/lib/client/catalogue-fetch";
import { Badge, Button, Card, ErrorBanner, Modal } from "@/components/shared/ui";
import { toast } from "sonner";

interface AdminCatalogueRow extends CatalogueItem {
  isCustom?: boolean;
  isVipOnly?: boolean;
  isFeatured?: boolean;
  isHidden?: boolean;
}

export default function AdminCataloguePage() {
  const { authFetch } = useAuth();
  const [rows, setRows] = useState<AdminCatalogueRow[]>([]);
  const [overrides, setOverrides] = useState<Record<string, any>>({});
  const [entitlements, setEntitlements] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selectedLinks, setSelectedLinks] = useState<Record<string, boolean>>({});

  const [editing, setEditing] = useState<AdminCatalogueRow | null>(null);
  const [creating, setCreating] = useState(false);

  const loadCatalogue = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/catalogue", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load catalogue.");
      const ov = json.overrides || {};
      const ent = json.entitlements || {};
      setOverrides(ov);
      setEntitlements(ent);

      let sourceItems = (json.items || []) as CatalogueItem[];
      if (!sourceItems.length) {
        const home = await fetchHomeWithFallback(null, { raw: true, fetcher: authFetch }).catch(() => null);
        if (home) sourceItems = dedupeByLink(home.sections.flatMap((s) => s.items));
      }

      const merged: AdminCatalogueRow[] = [
        ...(json.customItems || []).map((c: any) => {
          const o = ov[c.link] || {};
          const e = ent[c.link] || {};
          return {
            id: c.id,
            title: o.title || c.title,
            link: c.link,
            image: o.poster || c.poster || c.image || "",
            backdrop: o.backdrop || c.backdrop || "",
            type: o.type || c.type || "movie",
            quality: o.quality || c.quality || "",
            language: o.language || c.language || "",
            views: "",
            uploadTime: "",
            isPinned: Boolean(o.pinned ?? c.pinned),
            seasonTag: "",
            episodeTag: "",
            rating: o.rating || c.rating || "",
            source: "NovaFilm",
            synopsis: o.synopsis || c.synopsis || "",
            isCustom: true,
            isVipOnly: (o.accessLevel || e.accessLevel || c.accessLevel) === "vip_only",
            isFeatured: Boolean(o.featured ?? c.featured),
            isHidden: Boolean(o.hidden ?? c.hidden)
          };
        }),
        ...sourceItems.map((i: CatalogueItem) => {
          const o = ov[i.link] || {};
          const e = ent[i.link] || {};
          return {
            ...i,
            title: o.title || i.title,
            image: o.poster || i.image,
            quality: o.quality || i.quality,
            language: o.language || i.language,
            rating: o.rating || i.rating,
            isVipOnly: o.accessLevel === "vip_only" || e.accessLevel === "vip_only",
            isFeatured: Boolean(o.featured),
            isPinned: Boolean(o.pinned ?? i.isPinned),
            isHidden: Boolean(o.hidden)
          };
        })
      ];
      setRows(merged);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load catalogue.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalogue();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (q && !`${r.title} ${r.language} ${r.quality} ${r.type}`.toLowerCase().includes(q)) return false;
      if (filter === "vip_only") return r.isVipOnly;
      if (filter === "featured") return r.isFeatured;
      if (filter === "hidden") return r.isHidden;
      if (filter === "custom") return r.isCustom;
      return true;
    });
  }, [rows, search, filter]);

  const runBulk = async (action: "feature" | "hide" | "vip_only" | "free" | "clear") => {
    const links = Object.keys(selectedLinks).filter((k) => selectedLinks[k]);
    if (!links.length) {
      toast.warning("Select at least one title first.");
      return;
    }
    try {
      const res = await authFetch("/api/admin/catalogue", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ links, action })
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json?.error?.message || "Bulk update failed.");
        return;
      }
      toast.success(`Updated ${links.length} titles (${action})`);
      setSelectedLinks({});
      await loadCatalogue();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Bulk update failed.");
    }
  };

  const quickToggle = async (row: AdminCatalogueRow, field: "featured" | "hidden" | "vip") => {
    const payload =
      field === "vip"
        ? { contentUrl: row.link, accessLevel: row.isVipOnly ? "free" : "vip_only" }
        : field === "featured"
          ? { contentUrl: row.link, featured: !row.isFeatured }
          : { contentUrl: row.link, hidden: !row.isHidden };
    try {
      const res = await authFetch("/api/admin/catalogue", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const json = await res.json();
      if (!res.ok) {
        toast.error(json?.error?.message || "Update failed.");
        return;
      }
      toast.success("Catalogue updated");
      await loadCatalogue();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Update failed.");
    }
  };

  const deleteCustomTitle = async (row: AdminCatalogueRow) => {
    if (!window.confirm(`Delete custom title "${row.title}" permanently?`)) return;
    try {
      const res = await authFetch(`/api/admin/catalogue?url=${encodeURIComponent(row.link)}`, {
        method: "DELETE"
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(json?.error?.message || "Delete failed.");
        return;
      }
      toast.success("Custom title deleted");
      await loadCatalogue();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Delete failed.");
    }
  };

  const columns: ColumnDef<AdminCatalogueRow>[] = [
    {
      id: "select",
      header: () => (
        <input
          type="checkbox"
          aria-label="Select all visible"
          checked={filteredRows.length > 0 && filteredRows.every((r) => Boolean(selectedLinks[r.link]))}
          onChange={(e) => {
            const next: Record<string, boolean> = {};
            if (e.target.checked) filteredRows.forEach((r) => (next[r.link] = true));
            setSelectedLinks(next);
          }}
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          checked={Boolean(selectedLinks[row.original.link])}
          onChange={(e) =>
            setSelectedLinks((s) => ({ ...s, [row.original.link]: e.target.checked }))
          }
          aria-label={`Select ${row.original.title}`}
        />
      )
    },
    {
      accessorKey: "title",
      header: "Title",
      cell: ({ row }) => (
        <div className="flex items-center gap-2.5 min-w-[200px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={row.original.image} alt="" className="h-10 w-7 flex-none rounded object-cover bg-[#181B25]" />
          <div className="min-w-0">
            <div className="truncate font-semibold text-white">{row.original.title}</div>
            <div className="text-[10px] text-[#71717A]">{row.original.type} · {row.original.language || "—"}</div>
          </div>
        </div>
      )
    },
    {
      accessorKey: "quality",
      header: "Quality",
      cell: ({ row }) => <span className="text-xs text-[#A1A1AA]">{row.original.quality || "—"}</span>
    },
    {
      id: "access",
      header: "Access",
      cell: ({ row }) =>
        row.original.isVipOnly ? <Badge tone="gold">VIP Only</Badge> : <Badge tone="green">Free</Badge>
    },
    {
      id: "flags",
      header: "State",
      cell: ({ row }) => (
        <div className="flex flex-wrap gap-1">
          {row.original.isHidden && <Badge tone="red">Hidden</Badge>}
          {row.original.isFeatured && <Badge tone="primary">Featured</Badge>}
          {row.original.isCustom && <Badge tone="default">Custom</Badge>}
          {!row.original.isHidden && !row.original.isFeatured && !row.original.isCustom && (
            <Badge tone="default">Source</Badge>
          )}
        </div>
      )
    },
    {
      id: "actions",
      header: "Actions",
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => setEditing(row.original)} title="Edit title">
            <Edit className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant={row.original.isVipOnly ? "gold" : "ghost"}
            onClick={() => quickToggle(row.original, "vip")}
            title="Toggle VIP Only"
          >
            <Crown className="h-3.5 w-3.5" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => quickToggle(row.original, "featured")}
            title="Toggle Featured"
          >
            <Star className={`h-3.5 w-3.5 ${row.original.isFeatured ? "fill-[#FBBF24] text-[#FBBF24]" : ""}`} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => quickToggle(row.original, "hidden")}
            title="Toggle Hidden"
          >
            <EyeOff className={`h-3.5 w-3.5 ${row.original.isHidden ? "text-[#EF4444]" : ""}`} />
          </Button>
          {row.original.isCustom && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => deleteCustomTitle(row.original)}
              title="Delete Custom Title"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      )
    }
  ];

  const table = useReactTable({
    data: filteredRows,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 15 } }
  });

  if (loading) return <div className="h-80 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Catalogue error" message={error} onRetry={loadCatalogue} />;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Catalogue &amp; VIP Tagging</h1>
          <p className="text-xs text-[#A1A1AA]">
            Edit metadata, create curated titles, and mark titles Free or VIP Only.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={loadCatalogue}>
            <RefreshCw className="h-3.5 w-3.5" /> Refresh
          </Button>
          <Button size="sm" onClick={() => setCreating(true)}>
            <Plus className="h-3.5 w-3.5" /> New Title
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const exportable = rows.map((r) => ({
                title: r.title,
                link: r.link,
                poster: r.image,
                backdrop: r.backdrop || "",
                type: r.type,
                quality: r.quality || "",
                language: r.language || "",
                rating: r.rating || "",
                synopsis: r.synopsis || "",
                accessLevel: r.isVipOnly ? "vip_only" : "free",
                featured: Boolean(r.isFeatured),
                pinned: Boolean(r.isPinned)
              }));
              const blob = new Blob([JSON.stringify(exportable, null, 2)], { type: "application/json" });
              const u = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = u;
              a.download = `novafilm-catalogue-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(u);
              toast.success("Catalogue exported");
            }}
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#181B25] px-3 py-1.5 text-xs font-semibold text-white">
            <Upload className="h-3.5 w-3.5" /> Import JSON
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const arr = JSON.parse(await f.text());
                  const res = await authFetch("/api/admin/catalogue", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ importItems: Array.isArray(arr) ? arr : [arr] })
                  });
                  const json = await res.json();
                  if (!res.ok) throw new Error(json?.error?.message || "Import failed");
                  toast.success(`Imported ${json.imported} titles`);
                  await loadCatalogue();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Invalid import file.");
                }
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search titles, languages, quality…"
            className="h-9 flex-1 min-w-[200px] rounded-xl border border-white/10 bg-[#181B25] px-3 text-xs text-white"
          />
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="h-9 rounded-xl border border-white/10 bg-[#181B25] px-3 text-xs text-white"
          >
            <option value="all">All ({rows.length})</option>
            <option value="vip_only">VIP Only</option>
            <option value="featured">Featured</option>
            <option value="hidden">Hidden</option>
            <option value="custom">Curated Custom</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[#71717A]">Bulk actions:</span>
          <Button size="sm" variant="gold" onClick={() => runBulk("vip_only")}>Mark VIP Only</Button>
          <Button size="sm" variant="secondary" onClick={() => runBulk("free")}>Mark Free</Button>
          <Button size="sm" variant="secondary" onClick={() => runBulk("feature")}>Feature</Button>
          <Button size="sm" variant="secondary" onClick={() => runBulk("hide")}>Hide</Button>
          <Button size="sm" variant="ghost" onClick={() => runBulk("clear")}>Clear Overrides</Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              {table.getHeaderGroups().map((hg) => (
                <tr key={hg.id} className="border-b border-white/10 text-[10px] uppercase tracking-wider text-[#71717A]">
                  {hg.headers.map((h) => (
                    <th key={h.id} className="px-3 py-2.5">
                      <button
                        type="button"
                        onClick={h.column.getToggleSortingHandler()}
                        className="inline-flex items-center gap-1"
                      >
                        {flexRender(h.column.columnDef.header, h.getContext())}
                        {h.column.getCanSort() && <ArrowUpDown className="h-3 w-3" />}
                      </button>
                    </th>
                  ))}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-white/5">
              {table.getRowModel().rows.map((r) => (
                <tr key={r.id} className="hover:bg-white/5">
                  {r.getVisibleCells().map((c) => (
                    <td key={c.id} className="px-3 py-2.5">
                      {flexRender(c.column.columnDef.cell, c.getContext())}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between pt-2 text-xs text-[#A1A1AA]">
          <span>
            Page {table.getState().pagination.pageIndex + 1} of {table.getPageCount()} ({filteredRows.length} titles)
          </span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
              Prev
            </Button>
            <Button size="sm" variant="secondary" disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
              Next
            </Button>
          </div>
        </div>
      </Card>

      {/* Title Editor Modal */}
      {editing && (
        <TitleEditorModal
          row={editing}
          existingOverride={overrides[editing.link] || {}}
          existingEntitlement={entitlements[editing.link] || {}}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            loadCatalogue();
          }}
          authFetch={authFetch}
        />
      )}

      {/* New Custom Title Modal */}
      {creating && (
        <NewTitleModal
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            loadCatalogue();
          }}
          authFetch={authFetch}
        />
      )}
    </div>
  );
}

function TitleEditorModal({
  row,
  existingOverride,
  existingEntitlement,
  onClose,
  onSaved,
  authFetch
}: {
  row: AdminCatalogueRow;
  existingOverride: Record<string, any>;
  existingEntitlement: Record<string, any>;
  onClose: () => void;
  onSaved: () => void;
  authFetch: (u: string, i?: RequestInit) => Promise<Response>;
}) {
  const [title, setTitle] = useState(existingOverride.title || row.title);
  const [type, setType] = useState(existingOverride.type || row.type || "movie");
  const [quality, setQuality] = useState(existingOverride.quality || row.quality || "");
  const [language, setLanguage] = useState(existingOverride.language || row.language || "");
  const [rating, setRating] = useState(existingOverride.rating || row.rating || "");
  const [poster, setPoster] = useState(existingOverride.poster || row.image || "");
  const [backdrop, setBackdrop] = useState(existingOverride.backdrop || row.backdrop || "");
  const [synopsis, setSynopsis] = useState(existingOverride.synopsis || row.synopsis || "");
  const [accessLevel, setAccessLevel] = useState<"free" | "vip_only">(
    existingOverride.accessLevel || existingEntitlement.accessLevel || (row.isVipOnly ? "vip_only" : "free")
  );
  const [vipSeasons, setVipSeasons] = useState((existingEntitlement.vipSeasonNumbers || []).join(", "));
  const [featured, setFeatured] = useState(Boolean(existingOverride.featured ?? row.isFeatured));
  const [pinned, setPinned] = useState(Boolean(existingOverride.pinned ?? row.isPinned));
  const [hidden, setHidden] = useState(Boolean(existingOverride.hidden ?? row.isHidden));
  const [saving, setSaving] = useState(false);
  const [lookingUpTmdb, setLookingUpTmdb] = useState(false);

  const lookupTmdb = async () => {
    const q = title.trim();
    if (!q) return;
    setLookingUpTmdb(true);
    try {
      const normalizedType = type === "series" || type === "natok" || type === "anime" ? "series" : "movie";
      const res = await authFetch(`/api/tmdb?query=${encodeURIComponent(q)}&type=${normalizedType}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "TMDb lookup failed.");
      if (json.status === "NOT_FOUND" || json.status === "UNCONFIGURED") {
        toast.info(json.status === "UNCONFIGURED" ? "TMDb API key not configured on server." : "No TMDb match found.");
        return;
      }
      if (json.posterUrl && !poster) setPoster(json.posterUrl);
      if (json.backdropUrl) setBackdrop(json.backdropUrl);
      if (json.tmdbRating) setRating(String(json.tmdbRating));
      if (json.overview && !synopsis) setSynopsis(json.overview);
      toast.success("TMDb metadata filled");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "TMDb lookup failed.");
    } finally {
      setLookingUpTmdb(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await authFetch("/api/admin/catalogue", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentUrl: row.link,
          title,
          type,
          quality,
          language,
          rating,
          poster,
          backdrop,
          synopsis,
          accessLevel,
          vipSeasonNumbers: vipSeasons.split(",").map((s: string) => s.trim()).filter(Boolean),
          featured,
          pinned,
          hidden
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to save title.");
      toast.success("Title updated");
      onSaved();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open onClose={onClose} title="Title Editor" subtitle={row.link} maxWidth="max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-3 text-xs">
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Title</label>
            <input value={title} onChange={(e) => setTitle(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">VIP Entitlement</label>
            <select value={accessLevel} onChange={(e) => setAccessLevel(e.target.value as "free" | "vip_only")} className="h-9 w-full rounded-xl border border-[#FBBF24]/40 bg-[#181B25] px-3 font-bold text-[#FBBF24]">
              <option value="free">Free Access</option>
              <option value="vip_only">VIP Only</option>
            </select>
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Type</label>
            <select value={type} onChange={(e) => setType(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white">
              <option value="movie">Movie</option>
              <option value="series">Series</option>
              <option value="natok">Bengali Natok</option>
              <option value="anime">Anime</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Quality</label>
            <input value={quality} onChange={(e) => setQuality(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Rating</label>
            <input value={rating} onChange={(e) => setRating(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Language</label>
            <input value={language} onChange={(e) => setLanguage(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">VIP-Only Season Numbers (comma-separated)</label>
            <input value={vipSeasons} onChange={(e) => setVipSeasons(e.target.value)} placeholder="e.g. 2, 3" className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
          </div>
        </div>

        <div>
          <label className="mb-1 block font-semibold text-[#A1A1AA]">Poster URL</label>
          <input value={poster} onChange={(e) => setPoster(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
        </div>
        <div>
          <label className="mb-1 block font-semibold text-[#A1A1AA]">Backdrop URL</label>
          <input value={backdrop} onChange={(e) => setBackdrop(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
        </div>
        <div>
          <label className="mb-1 block font-semibold text-[#A1A1AA]">Synopsis</label>
          <textarea rows={3} value={synopsis} onChange={(e) => setSynopsis(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#181B25] p-3 text-white" />
        </div>

        <div className="flex flex-wrap gap-4 pt-1">
          <label className="flex items-center gap-2"><input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} /> Featured</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} /> Pinned</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} /> Hidden</label>
        </div>

        <div className="flex flex-wrap justify-between gap-2 pt-2">
          <Button type="button" size="sm" variant="secondary" disabled={lookingUpTmdb} onClick={lookupTmdb}>
            <Sparkles className="h-3.5 w-3.5" /> {lookingUpTmdb ? "Searching TMDb…" : "TMDb Lookup"}
          </Button>
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save Changes"}</Button>
          </div>
        </div>
      </form>
    </Modal>
  );
}

function NewTitleModal({
  onClose,
  onSaved,
  authFetch
}: {
  onClose: () => void;
  onSaved: () => void;
  authFetch: (u: string, i?: RequestInit) => Promise<Response>;
}) {
  const [title, setTitle] = useState("");
  const [link, setLink] = useState("");
  const [type, setType] = useState("movie");
  const [quality, setQuality] = useState("1080p");
  const [poster, setPoster] = useState("");
  const [accessLevel, setAccessLevel] = useState<"free" | "vip_only">("free");
  const [saving, setSaving] = useState(false);

  return (
    <Modal open onClose={onClose} title="Create Curated Title">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          try {
            const res = await authFetch("/api/admin/catalogue", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ title, link, type, quality, poster, accessLevel, published: true })
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json?.error?.message || "Failed to create title.");
            toast.success("Curated title created");
            onSaved();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Create failed.");
          } finally {
            setSaving(false);
          }
        }}
        className="space-y-3 text-xs"
      >
        <input required placeholder="Title" value={title} onChange={(e) => setTitle(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
        <input required type="url" placeholder="https://movielinkbd.tv/movie/..." value={link} onChange={(e) => setLink(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
        <div className="grid grid-cols-2 gap-3">
          <select value={type} onChange={(e) => setType(e.target.value)} className="h-9 rounded-xl border border-white/10 bg-[#181B25] px-3 text-white">
            <option value="movie">Movie</option>
            <option value="series">Series</option>
            <option value="natok">Bengali Natok</option>
            <option value="anime">Anime</option>
          </select>
          <select value={accessLevel} onChange={(e) => setAccessLevel(e.target.value as "free" | "vip_only")} className="h-9 rounded-xl border border-[#FBBF24]/30 bg-[#181B25] px-3 text-[#FBBF24]">
            <option value="free">Free</option>
            <option value="vip_only">VIP Only</option>
          </select>
        </div>
        <input placeholder="Poster URL (optional)" value={poster} onChange={(e) => setPoster(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
        <input placeholder="Quality" value={quality} onChange={(e) => setQuality(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Creating…" : "Create Title"}</Button>
        </div>
      </form>
    </Modal>
  );
}
