"use client";

import React, { useEffect, useState } from "react";
import { Activity, Copy, ExternalLink, EyeOff, RefreshCw, Server } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import type { CatalogueItem, EpisodesResponse, StreamsResponse } from "@/lib/schemas/catalogue";
import { fetchEpisodesWithFallback, fetchHomeWithFallback, fetchStreamsWithFallback } from "@/lib/client/catalogue-fetch";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";
import { toast } from "sonner";

export default function AdminStreamsPage() {
  const { authFetch } = useAuth();
  const [catalogue, setCatalogue] = useState<CatalogueItem[]>([]);
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<CatalogueItem | null>(null);
  const [episodes, setEpisodes] = useState<EpisodesResponse | null>(null);
  const [streams, setStreams] = useState<StreamsResponse | null>(null);
  const [probeResults, setProbeResults] = useState<Record<string, any>>({});
  const [probing, setProbing] = useState<string | null>(null);
  const [probingAll, setProbingAll] = useState(false);
  const [disabledServers, setDisabledServers] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadTitles = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/catalogue", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load titles.");
      let list = [...((json.customItems || []) as CatalogueItem[]), ...((json.items || []) as CatalogueItem[])];
      if (!list.length) {
        const home = await fetchHomeWithFallback(null, { raw: true, fetcher: authFetch }).catch(() => null);
        if (home) list = home.sections.flatMap((s) => s.items);
      }
      setCatalogue(list);
      if (list[0] && !selected) await inspectTitle(list[0]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load.");
    } finally {
      setLoading(false);
    }
  };

  const inspectTitle = async (item: CatalogueItem, epId?: string) => {
    setSelected(item);
    setProbeResults({});
    setDisabledServers([]);
    try {
      const epJson = await fetchEpisodesWithFallback(authFetch, item.link).catch(() => null);
      setEpisodes(epJson);
      const targetEp =
        epId ||
        epJson?.seasons?.[0]?.episodes?.[0]?.id ||
        epJson?.episodes?.[0]?.id ||
        "0";
      const stJson = await fetchStreamsWithFallback(authFetch, item.link, targetEp).catch(() => null);
      setStreams(stJson);
    } catch {
      toast.error("Could not load streams for selected title.");
    }
  };

  const runProbe = async (streamUrl: string) => {
    setProbing(streamUrl);
    try {
      const res = await authFetch("/api/admin/streams/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ streamUrl })
      });
      const json = await res.json();
      setProbeResults((prev) => ({ ...prev, [streamUrl]: json }));
      if (json.ok) toast.success(`Probe OK (${json.status}) in ${json.latencyMs}ms`);
      else toast.error(`Probe failed (${json.status || "timeout"})`);
    } catch {
      toast.error("Probe request failed.");
    } finally {
      setProbing(null);
    }
  };

  const probeAllSources = async () => {
    const list = streams?.streams || [];
    if (!list.length) return;
    setProbingAll(true);
    try {
      await Promise.all(list.map((s) => runProbe(s.link)));
      toast.success(`Completed health probe across ${list.length} stream(s)`);
    } finally {
      setProbingAll(false);
    }
  };

  const toggleServerDisabled = async (serverName: string) => {
    if (!selected) return;
    const isDisabled = disabledServers.includes(serverName);
    const next = isDisabled
      ? disabledServers.filter((x) => x !== serverName)
      : [...disabledServers, serverName];
    try {
      const res = await authFetch("/api/admin/streams/probe", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contentUrl: selected.link, disabledServers: next })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Could not update server override.");
      setDisabledServers(next);
      toast.success(isDisabled ? `Server '${serverName}' re-enabled` : `Server '${serverName}' hidden for this title`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to update server visibility.");
    }
  };

  useEffect(() => {
    loadTitles();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Streams error" message={error} onRetry={loadTitles} />;

  const matching = catalogue
    .filter((i) => !search || i.title.toLowerCase().includes(search.toLowerCase()))
    .slice(0, 25);

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Episodes &amp; Stream Probes</h1>
          <p className="text-xs text-[#A1A1AA]">Inspect seasons, episodes, and execute live HTTP/HLS stream health probes.</p>
        </div>
        <Button size="sm" variant="secondary" onClick={loadTitles}>
          <RefreshCw className="h-3.5 w-3.5" /> Refresh
        </Button>
      </div>

      <Card className="space-y-3">
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search catalogue title to inspect…"
          className="h-9 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-xs text-white"
        />
        <div className="max-h-48 divide-y divide-white/10 overflow-y-auto">
          {matching.map((item) => (
            <button
              key={item.link}
              type="button"
              onClick={() => inspectTitle(item)}
              className={`flex w-full items-center justify-between px-2 py-2 text-left text-xs ${
                selected?.link === item.link ? "bg-[#E50936]/15 text-white" : "text-[#A1A1AA] hover:text-white"
              }`}
            >
              <span className="truncate font-semibold">{item.title}</span>
              <span className="ml-2 text-[10px]">{item.type} · {item.quality}</span>
            </button>
          ))}
        </div>
      </Card>

      {selected && (
        <div className="grid min-w-0 gap-6 lg:grid-cols-3">
          <Card className="min-w-0 space-y-3">
            <h2 className="font-display text-base font-bold text-white">Episodes ({episodes?.seasons?.length || 0} seasons)</h2>
            {!episodes?.seasons?.length && !episodes?.episodes?.length ? (
              <p className="text-xs text-[#71717A]">Single movie or no episode list.</p>
            ) : (
              <div className="max-h-80 space-y-2 overflow-y-auto">
                {(episodes.seasons?.length ? episodes.seasons.flatMap((s) => s.episodes) : episodes.episodes || []).map((ep) => (
                  <button
                    key={ep.id}
                    type="button"
                    onClick={() => inspectTitle(selected, ep.id)}
                    className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#181B25] p-2 text-left text-xs text-white hover:border-white/25"
                  >
                    <span className="truncate">{ep.title}</span>
                    <span className="text-[10px] text-[#71717A]">Ep {ep.epNum}</span>
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card className="min-w-0 space-y-3 lg:col-span-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                <Server className="h-4 w-4 text-[#E50936]" /> Stream Sources ({streams?.streams?.length || 0})
              </h2>
              {Boolean(streams?.streams?.length) && (
                <Button size="sm" variant="secondary" disabled={probingAll} onClick={probeAllSources}>
                  <Activity className="h-3.5 w-3.5" /> {probingAll ? "Probing All…" : "Probe All Sources"}
                </Button>
              )}
            </div>
            {!streams?.streams?.length ? (
              <p className="text-xs text-[#71717A]">No stream sources returned.</p>
            ) : (
              <div className="space-y-2">
                {streams.streams.map((s, idx) => {
                  const probe = probeResults[s.link];
                  return (
                    <div key={idx} className="rounded-xl border border-white/10 bg-[#181B25] p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <strong className="block truncate text-white">{s.server}</strong>
                          <div className="text-[11px] text-[#71717A]">
                            {[s.quality, s.language, s.type?.toUpperCase(), s.fileSize].filter(Boolean).join(" · ")}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Button size="sm" variant="secondary" disabled={probing === s.link || probingAll} onClick={() => runProbe(s.link)}>
                            <Activity className="h-3.5 w-3.5" /> {probing === s.link ? "Probing…" : "Probe"}
                          </Button>
                          <Button
                            size="sm"
                            variant={disabledServers.includes(s.server) ? "danger" : "ghost"}
                            onClick={() => toggleServerDisabled(s.server)}
                            title={disabledServers.includes(s.server) ? "Re-enable server" : "Hide dead server"}
                          >
                            <EyeOff className="h-3.5 w-3.5" /> {disabledServers.includes(s.server) ? "Hidden" : "Hide"}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              navigator.clipboard?.writeText(s.link);
                              toast.success("Stream URL copied");
                            }}
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                          <a href={s.link} target="_blank" rel="noopener noreferrer">
                            <Button size="sm" variant="ghost"><ExternalLink className="h-3.5 w-3.5" /></Button>
                          </a>
                        </div>
                      </div>
                      {probe && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-white/10 pt-2 text-[11px]">
                          <Badge tone={probe.ok ? "green" : "red"}>
                            HTTP {probe.status || "ERR"}
                          </Badge>
                          <span className="text-[#A1A1AA]">{probe.latencyMs} ms</span>
                          {probe.contentType && <span className="text-[#71717A]">{probe.contentType}</span>}
                          {probe.isHlsManifest && <Badge tone="primary">HLS #EXTM3U</Badge>}
                          {probe.error && <span className="text-[#FCA5A5]">{probe.error}</span>}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
