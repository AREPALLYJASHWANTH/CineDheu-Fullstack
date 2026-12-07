"use client";

import React, { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Megaphone, RefreshCw, RotateCcw, ShieldCheck } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { Badge, Button, Card, ErrorBanner } from "@/components/shared/ui";
import { toast } from "sonner";

export default function AdminReleasesPage() {
  const router = useRouter();
  const { authFetch } = useAuth();
  const [releases, setReleases] = useState<any[]>([]);
  const [channels, setChannels] = useState<Record<string, any>>({});
  const [verifications, setVerifications] = useState<Record<string, any>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busyTag, setBusyTag] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const res = await authFetch("/api/admin/releases", { cache: "no-store" });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to load releases.");
      setReleases(json.releases || []);
      setChannels(json.publishedChannels || {});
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

  const runAction = async (tagName: string, action: "verify" | "publish_channel" | "rollback", channel: "stable" | "beta") => {
    setBusyTag(tagName);
    try {
      const res = await authFetch("/api/admin/releases", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, tagName, channel })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Action failed.");
      if (json.verification) {
        setVerifications((prev) => ({ ...prev, [tagName]: json.verification }));
      }
      toast.success(
        action === "verify"
          ? `Verification completed for ${tagName}`
          : `${action === "rollback" ? "Rolled back" : "Published"} ${tagName} on ${channel}`
      );
      if (action !== "verify") await load();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Release action failed.");
    } finally {
      setBusyTag(null);
    }
  };

  if (loading) return <div className="h-64 animate-pulse rounded-2xl bg-[#11131A]" />;
  if (error) return <ErrorBanner title="Releases error" message={error} onRetry={load} />;

  return (
    <div className="min-w-0 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-extrabold text-white">Releases / OTA</h1>
          <p className="text-xs text-[#A1A1AA]">
            GitHub releases sync, SHA-256 &amp; release.json verification, channel publish/rollback, and update broadcasts.
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={load}>
          <RefreshCw className="h-3.5 w-3.5" /> Sync GitHub
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {(["stable", "beta"] as const).map((ch) => (
          <Card key={ch} className="space-y-1">
            <div className="text-[11px] font-bold uppercase text-[#71717A]">{ch} Channel</div>
            <div className="font-display text-lg font-bold text-white">
              {channels[ch]?.tagName || "Not published yet"}
            </div>
            <div className="text-xs text-[#A1A1AA]">
              {channels[ch]?.sha256Expected ? `SHA-256: ${channels[ch].sha256Expected.slice(0, 16)}…` : "No active hash"}
            </div>
          </Card>
        ))}
      </div>

      <div className="space-y-3">
        {releases.map((r) => {
          const v = verifications[r.tagName];
          const ch: "stable" | "beta" = r.prerelease ? "beta" : "stable";
          return (
            <Card key={r.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <strong className="text-base text-white">{r.name || r.tagName}</strong>
                  <Badge tone={r.prerelease ? "orange" : "green"}>{r.prerelease ? "Beta" : "Stable"}</Badge>
                  <span className="text-xs text-[#71717A]">{r.tagName}</span>
                </div>
                <span className="text-xs text-[#71717A]">{new Date(r.publishedAt).toLocaleDateString()}</span>
              </div>

              {r.body && <p className="whitespace-pre-line text-xs text-[#A1A1AA] line-clamp-3">{r.body}</p>}

              {v && (
                <div className="rounded-xl border border-white/10 bg-[#181B25] p-3 text-xs space-y-1">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className={`h-4 w-4 ${v.apkHashVerified ? "text-[#10B981]" : "text-[#F59E0B]"}`} />
                    <strong className="text-white">
                      {v.apkHashVerified ? "APK SHA-256 Verified" : "Verification Notes"}
                    </strong>
                  </div>
                  {v.sha256Expected && <div className="break-all text-[11px] text-[#A1A1AA]">Expected SHA-256: <code>{v.sha256Expected}</code></div>}
                  {v.signingFingerprint && <div className="break-all text-[11px] text-[#A1A1AA]">Signing cert: <code>{v.signingFingerprint}</code></div>}
                  {v.notes?.map((n: string, i: number) => (
                    <div key={i} className="text-[11px] text-[#FCD34D]">• {n}</div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <Button size="sm" variant="secondary" disabled={busyTag === r.tagName} onClick={() => runAction(r.tagName, "verify", ch)}>
                  <ShieldCheck className="h-3.5 w-3.5" /> Verify SHA-256
                </Button>
                <Button size="sm" disabled={busyTag === r.tagName} onClick={() => runAction(r.tagName, "publish_channel", ch)}>
                  Publish to {ch}
                </Button>
                <Button size="sm" variant="ghost" disabled={busyTag === r.tagName} onClick={() => runAction(r.tagName, "rollback", ch)}>
                  <RotateCcw className="h-3.5 w-3.5" /> Rollback {ch}
                </Button>
                {r.apkUrl && (
                  <a href={r.apkUrl} target="_blank" rel="noopener noreferrer">
                    <Button size="sm" variant="ghost"><Download className="h-3.5 w-3.5" /> APK</Button>
                  </a>
                )}
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    router.push(
                      `/admin/broadcasts?title=${encodeURIComponent(`NovaFilm ${r.tagName} Update`)}&version=${encodeURIComponent(r.tagName)}&channel=${ch}&downloadUrl=${encodeURIComponent(r.apkUrl || r.htmlUrl)}`
                    )
                  }
                >
                  <Megaphone className="h-3.5 w-3.5" /> Broadcast Update
                </Button>
              </div>
            </Card>
          );
        })}
      </div>
    </div>
  );
}
