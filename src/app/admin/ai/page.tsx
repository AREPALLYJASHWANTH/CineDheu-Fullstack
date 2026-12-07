"use client";

import React, { useEffect, useState } from "react";
import { Download, Edit, Plus, RefreshCw, Sparkles, Trash2, Upload } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { AI_KNOWLEDGE_CATEGORIES } from "@/lib/constants";
import { Badge, Button, Card, ErrorBanner, Modal } from "@/components/shared/ui";
import { toast } from "sonner";

export default function AdminAiPage() {
  const { authFetch } = useAuth();
  const [entries, setEntries] = useState<any[]>([]);
  const [stats, setStats] = useState<any>({});
  const [catFilter, setCatFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<any | null>(null);
  const [creating, setCreating] = useState(false);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/ai", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load AI knowledge.");
      setEntries(json.entries || []);
      setStats(json.stats || {});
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

  const filtered = entries.filter((e) => {
    if (catFilter !== "all" && e.category !== catFilter) return false;
    if (search) {
      const text = `${e.category} ${e.question} ${e.answer} ${(e.keywordsEn || []).join(" ")} ${(e.keywordsBn || []).join(" ")}`.toLowerCase();
      if (!text.includes(search.toLowerCase())) return false;
    }
    return true;
  });

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="AI Knowledge error" message={error} onRetry={load} />;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">NovaFilm AI Knowledge Base</h1>
          <p className="text-xs text-[#A1A1AA]">
            Manage all 19 NovaFilm AI knowledge categories with English &amp; Bengali keywords.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" onClick={load}><RefreshCw className="h-3.5 w-3.5" /> Refresh</Button>
          <Button size="sm" onClick={() => setCreating(true)}><Plus className="h-3.5 w-3.5" /> New Entry</Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              const blob = new Blob([JSON.stringify(entries, null, 2)], { type: "application/json" });
              const u = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = u;
              a.download = `novafilm-ai-knowledge-${new Date().toISOString().slice(0, 10)}.json`;
              a.click();
              URL.revokeObjectURL(u);
              toast.success("AI knowledge exported");
            }}
          >
            <Download className="h-3.5 w-3.5" /> Export
          </Button>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#181B25] px-3 py-1.5 text-xs font-semibold text-white">
            <Upload className="h-3.5 w-3.5" /> Import
            <input
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const arr = JSON.parse(await f.text());
                  const res = await authFetch("/api/admin/ai", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ importEntries: Array.isArray(arr) ? arr : [arr] })
                  });
                  const json = await res.json();
                  if (!res.ok) throw new Error(json?.error?.message || "Import failed");
                  toast.success(`Imported ${json.imported} entries`);
                  await load();
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : "Invalid file.");
                }
                e.target.value = "";
              }}
            />
          </label>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <Card className="space-y-1">
          <div className="text-xs text-[#A1A1AA]">Total Knowledge Categories</div>
          <div className="font-display text-2xl font-extrabold text-white">{AI_KNOWLEDGE_CATEGORIES.length}</div>
        </Card>
        <Card className="space-y-1">
          <div className="text-xs text-[#A1A1AA]">Total AI Chats</div>
          <div className="font-display text-2xl font-extrabold text-white">{stats.totalChats || 0}</div>
        </Card>
        <Card className="space-y-1">
          <div className="text-xs text-[#A1A1AA]">EN / BN Breakdown</div>
          <div className="font-display text-lg font-extrabold text-white">{stats.enChats || 0} EN · {stats.bnChats || 0} BN</div>
        </Card>
      </div>

      <Card className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search questions, answers, EN/BN keywords…"
            className="h-9 flex-1 min-w-[200px] rounded-xl border border-white/10 bg-[#181B25] px-3 text-xs text-white"
          />
          <select
            value={catFilter}
            onChange={(e) => setCatFilter(e.target.value)}
            className="h-9 rounded-xl border border-white/10 bg-[#181B25] px-3 text-xs text-white"
          >
            <option value="all">All 19 Categories</option>
            {AI_KNOWLEDGE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.label}</option>
            ))}
          </select>
        </div>

        {filtered.length === 0 ? (
          <div className="py-10 text-center text-xs text-[#71717A]">
            <Sparkles className="mx-auto mb-2 h-8 w-8" />
            No AI knowledge entries found.
          </div>
        ) : (
          <div className="space-y-2">
            {filtered.map((entry) => (
              <div key={entry.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-[#181B25] p-3 text-xs">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <Badge tone="primary">{entry.category}</Badge>
                    <Badge tone={entry.active ? "green" : "default"}>{entry.active ? "Active" : "Inactive"}</Badge>
                  </div>
                  <strong className="block break-words text-white">{entry.question}</strong>
                  <p className="line-clamp-2 break-words text-[#A1A1AA]">{entry.answer}</p>
                </div>
                <div className="flex gap-1.5">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(entry)}><Edit className="h-3.5 w-3.5" /></Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      if (!window.confirm("Delete this AI knowledge entry?")) return;
                      try {
                        const res = await authFetch(`/api/admin/ai?id=${encodeURIComponent(entry.id)}`, { method: "DELETE" });
                        if (!res.ok) {
                          const json = await res.json().catch(() => ({}));
                          toast.error(json?.error?.message || "Delete failed.");
                          return;
                        }
                        toast.success("Deleted entry");
                        load();
                      } catch (err) {
                        toast.error(err instanceof Error ? err.message : "Delete failed.");
                      }
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {(creating || editing) && (
        <AiEntryModal
          entry={editing}
          onClose={() => {
            setCreating(false);
            setEditing(null);
          }}
          onSaved={() => {
            setCreating(false);
            setEditing(null);
            load();
          }}
          authFetch={authFetch}
        />
      )}
    </div>
  );
}

function AiEntryModal({
  entry,
  onClose,
  onSaved,
  authFetch
}: {
  entry: any | null;
  onClose: () => void;
  onSaved: () => void;
  authFetch: (u: string, i?: RequestInit) => Promise<Response>;
}) {
  const [category, setCategory] = useState(entry?.category || AI_KNOWLEDGE_CATEGORIES[0].id);
  const [question, setQuestion] = useState(entry?.question || "");
  const [answer, setAnswer] = useState(entry?.answer || "");
  const [keywordsEn, setKeywordsEn] = useState((entry?.keywordsEn || []).join(", "));
  const [keywordsBn, setKeywordsBn] = useState((entry?.keywordsBn || []).join(", "));
  const [active, setActive] = useState(entry?.active !== false);
  const [saving, setSaving] = useState(false);

  return (
    <Modal open onClose={onClose} title={entry ? "Edit AI Knowledge Entry" : "New AI Knowledge Entry"} maxWidth="max-w-xl">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setSaving(true);
          try {
            const payload = {
              ...(entry ? { id: entry.id } : {}),
              category,
              question,
              answer,
              keywordsEn: keywordsEn.split(",").map((s: string) => s.trim()).filter(Boolean),
              keywordsBn: keywordsBn.split(",").map((s: string) => s.trim()).filter(Boolean),
              active
            };
            const res = await authFetch("/api/admin/ai", {
              method: entry ? "PATCH" : "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(payload)
            });
            const json = await res.json();
            if (!res.ok) throw new Error(json?.error?.message || "Save failed");
            toast.success("AI knowledge saved");
            onSaved();
          } catch (err) {
            toast.error(err instanceof Error ? err.message : "Save failed.");
          } finally {
            setSaving(false);
          }
        }}
        className="space-y-3 text-xs"
      >
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Category (19 documented)</label>
            <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white">
              {AI_KNOWLEDGE_CATEGORIES.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Status</label>
            <select value={active ? "true" : "false"} onChange={(e) => setActive(e.target.value === "true")} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white">
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </select>
          </div>
        </div>
        <div>
          <label className="mb-1 block font-semibold text-[#A1A1AA]">Question / Trigger</label>
          <input required value={question} onChange={(e) => setQuestion(e.target.value)} className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
        </div>
        <div>
          <label className="mb-1 block font-semibold text-[#A1A1AA]">Answer</label>
          <textarea required rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} className="w-full rounded-xl border border-white/10 bg-[#181B25] p-3 text-white" />
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">English Keywords</label>
            <input value={keywordsEn} onChange={(e) => setKeywordsEn(e.target.value)} placeholder="vip, price, bKash" className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
          </div>
          <div>
            <label className="mb-1 block font-semibold text-[#A1A1AA]">Bangla Keywords</label>
            <input value={keywordsBn} onChange={(e) => setKeywordsBn(e.target.value)} placeholder="ভিআইপি, সাবস্ক্রিপশন" className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-white" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={saving}>{saving ? "Saving…" : "Save Entry"}</Button>
        </div>
      </form>
    </Modal>
  );
}
