"use client";

import React from "react";
import Link from "next/link";
import { Clock, Play, Trash2 } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { useLibrary } from "@/lib/client/library-store";
import { Button } from "@/components/shared/ui";

export default function HistoryPage() {
  const { user, openAuthModal } = useAuth();
  const { progress, removeProgress, clearProgress } = useLibrary();

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-white/15 bg-[#11131A] p-8 text-center">
        <Clock className="mx-auto mb-3 h-10 w-10 text-[#E50936]" />
        <h1 className="font-display text-2xl font-extrabold text-white">Sign in for Continue Watching</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
          Sign in to access synced playback history across your web and Android devices.
        </p>
        <div className="mt-5">
          <Button onClick={() => openAuthModal({ mode: "signin", reason: "Sign in to access continue watching." })}>
            Sign in
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Activity</span>
          <h1 className="font-display text-2xl font-extrabold text-white">Continue Watching</h1>
          <p className="text-xs text-[#A1A1AA]">{progress.length} tracked titles</p>
        </div>
        {progress.length > 0 && (
          <Button size="sm" variant="danger" onClick={clearProgress}>
            <Trash2 className="h-3.5 w-3.5" /> Clear All
          </Button>
        )}
      </div>

      {progress.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11131A] p-10 text-center">
          <p className="text-sm font-bold text-white">Nothing in progress yet</p>
          <Link href="/browse" className="mt-4 inline-block">
            <Button size="sm">Find something to watch</Button>
          </Link>
        </div>
      ) : (
        <div className="space-y-3">
          {progress.map((p) => {
            const pct = Math.min(100, Math.round((p.positionMs / Math.max(1, p.durationMs)) * 100));
            return (
              <div
                key={p.progressKey}
                className="flex flex-wrap items-center gap-4 rounded-2xl border border-white/10 bg-[#11131A] p-3"
              >
                <div className="relative h-20 w-36 flex-none overflow-hidden rounded-xl bg-[#181B25]">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.backdropUrl || p.posterUrl} alt={p.title} className="h-full w-full object-cover" />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="truncate text-sm font-bold text-white">{p.title}</div>
                  <div className="text-xs text-[#A1A1AA]">
                    {p.subtitle ? `${p.subtitle} · ` : ""}
                    {pct}% watched
                  </div>
                  <div className="h-1.5 w-full max-w-md overflow-hidden rounded-full bg-white/10">
                    <div className="h-full bg-[#E50936]" style={{ width: `${pct}%` }} />
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Link
                    href={`/watch?url=${encodeURIComponent(p.contentUrl)}${p.episodeId ? `&ep=${encodeURIComponent(p.episodeId)}` : ""}&title=${encodeURIComponent(p.title)}`}
                  >
                    <Button size="sm">
                      <Play className="h-3.5 w-3.5 fill-current" /> Resume
                    </Button>
                  </Link>
                  <Button size="sm" variant="ghost" onClick={() => removeProgress(p.progressKey)} aria-label="Remove item">
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
