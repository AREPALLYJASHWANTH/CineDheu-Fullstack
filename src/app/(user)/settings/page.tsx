"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { Crown, Download, Palette, Trash2, Upload } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { useLibrary } from "@/lib/client/library-store";
import { Badge, Button, Card } from "@/components/shared/ui";
import { toast } from "sonner";

const VIP_THEMES = [
  { id: "obsidian", label: "Obsidian Dark (Default)", vipOnly: false },
  { id: "crimson-gold", label: "Crimson & Gold", vipOnly: true },
  { id: "royal-noir", label: "Royal Noir Gold", vipOnly: true },
  { id: "emerald-gold", label: "Emerald Velvet", vipOnly: true }
] as const;

export default function SettingsPage() {
  const { isVip } = useAuth();
  const {
    prefs,
    updatePrefs,
    watchlist,
    progress,
    searchHistory,
    clearWatchlist,
    clearProgress,
    clearSearchHistory,
    resetAllLocal,
    exportBackup,
    importBackup
  } = useLibrary();

  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  const handleInstallPwa = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      await deferredPrompt.userChoice?.catch(() => {});
      setDeferredPrompt(null);
    } else {
      toast.info("Use your browser menu → Install App / Add to Home Screen.");
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Preferences</span>
        <h1 className="font-display text-2xl font-extrabold text-white">Settings</h1>
        <p className="text-xs text-[#A1A1AA]">Playback, subtitles, VIP profile themes, local data backup, and PWA install.</p>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card className="space-y-4">
            <h2 className="font-display text-base font-bold text-white">Playback</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Preferred Audio</label>
                <select
                  value={prefs.audioLanguage}
                  onChange={(e) => updatePrefs({ audioLanguage: e.target.value })}
                  className="h-10 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-xs text-white"
                >
                  {["auto", "Hindi", "English", "Bengali", "Tamil", "Telugu", "Korean", "Japanese"].map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Preferred Quality</label>
                <select
                  value={prefs.quality}
                  onChange={(e) => updatePrefs({ quality: e.target.value })}
                  className="h-10 w-full rounded-xl border border-white/10 bg-[#181B25] px-3 text-xs text-white"
                >
                  {["auto", "4K", "1080p", "720p", "480p"].map((q) => (
                    <option key={q} value={q}>
                      {q}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <label className="flex items-center justify-between gap-4 border-t border-white/10 pt-3 text-xs">
              <div>
                <strong className="block text-white">Autoplay next episode</strong>
                <span className="text-[#71717A]">Automatically queue the next episode after countdown</span>
              </div>
              <input
                type="checkbox"
                checked={prefs.autoplayNext}
                onChange={(e) => updatePrefs({ autoplayNext: e.target.checked })}
                className="h-4 w-4 accent-[#E50936]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 border-t border-white/10 pt-3 text-xs">
              <div>
                <strong className="block text-white">Reduced motion</strong>
                <span className="text-[#71717A]">Minimize hero auto-rotation and animations</span>
              </div>
              <input
                type="checkbox"
                checked={prefs.reduceMotion}
                onChange={(e) => updatePrefs({ reduceMotion: e.target.checked })}
                className="h-4 w-4 accent-[#E50936]"
              />
            </label>

            <label className="flex items-center justify-between gap-4 border-t border-white/10 pt-3 text-xs">
              <div>
                <strong className="block text-white">Show 18+ section</strong>
                <span className="text-[#71717A]">Include adult-labeled sections on home</span>
              </div>
              <input
                type="checkbox"
                checked={prefs.showAdult}
                onChange={(e) => updatePrefs({ showAdult: e.target.checked })}
                className="h-4 w-4 accent-[#E50936]"
              />
            </label>
          </Card>

          <Card className="space-y-4">
            <h2 className="font-display text-base font-bold text-white">Subtitles</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Text Size ({Math.round(prefs.subtitleFontScale * 100)}%)</label>
                <input
                  type="range"
                  min={0.7}
                  max={1.8}
                  step={0.05}
                  value={prefs.subtitleFontScale}
                  onChange={(e) => updatePrefs({ subtitleFontScale: Number(e.target.value) })}
                  className="w-full accent-[#E50936]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[#A1A1AA]">Background Opacity ({Math.round(prefs.subtitleBgOpacity * 100)}%)</label>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={prefs.subtitleBgOpacity}
                  onChange={(e) => updatePrefs({ subtitleBgOpacity: Number(e.target.value) })}
                  className="w-full accent-[#E50936]"
                />
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-[#08090D] p-4 text-center">
              <span
                className="inline-block rounded-lg px-3 py-1 font-semibold"
                style={{
                  fontSize: `${1.05 * prefs.subtitleFontScale}rem`,
                  color: prefs.subtitleColor,
                  backgroundColor: `rgba(0,0,0,${prefs.subtitleBgOpacity})`
                }}
              >
                Subtitle preview text
              </span>
            </div>
          </Card>

          <Card className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                <Palette className="h-4 w-4 text-[#FBBF24]" /> Exclusive VIP Profile Themes
              </h2>
              {!isVip && <Badge tone="gold">VIP Required</Badge>}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {VIP_THEMES.map((t) => {
                const locked = t.vipOnly && !isVip;
                const active = prefs.profileTheme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      if (locked) {
                        toast.info("Upgrade to NovaFilm VIP to unlock exclusive themes.");
                        return;
                      }
                      updatePrefs({ profileTheme: t.id });
                      toast.success(`Theme applied: ${t.label}`);
                    }}
                    className={`flex items-center justify-between rounded-xl border p-3 text-left text-xs ${
                      active
                        ? "border-[#FBBF24] bg-[#FBBF24]/10 text-white"
                        : "border-white/10 bg-[#181B25] text-[#D4D4D8]"
                    } ${locked ? "opacity-65" : ""}`}
                  >
                    <span className="font-semibold">{t.label}</span>
                    {locked ? <Crown className="h-3.5 w-3.5 text-[#FBBF24]" /> : active ? <Badge tone="green">Active</Badge> : null}
                  </button>
                );
              })}
            </div>
            {!isVip && (
              <Link href="/vip" className="inline-block">
                <Button size="sm" variant="gold">
                  <Crown className="h-3.5 w-3.5" /> Unlock VIP Themes
                </Button>
              </Link>
            )}
          </Card>
        </div>

        <aside className="space-y-6">
          <Card className="space-y-4">
            <h2 className="font-display text-base font-bold text-white">Data &amp; Backups</h2>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-xl bg-[#181B25] p-2.5">
                <strong className="block text-base text-white">{watchlist.length}</strong>
                <span className="text-[10px] text-[#71717A]">Watchlist</span>
              </div>
              <div className="rounded-xl bg-[#181B25] p-2.5">
                <strong className="block text-base text-white">{progress.length}</strong>
                <span className="text-[10px] text-[#71717A]">Progress</span>
              </div>
              <div className="rounded-xl bg-[#181B25] p-2.5">
                <strong className="block text-base text-white">{searchHistory.length}</strong>
                <span className="text-[10px] text-[#71717A]">Searches</span>
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={exportBackup}>
                <Download className="h-3.5 w-3.5" /> Export JSON
              </Button>
              <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-white/10 bg-[#181B25] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#20232F]">
                <Upload className="h-3.5 w-3.5" /> Import JSON
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) importBackup(f);
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-2 border-t border-white/10 pt-3">
              <Button size="sm" variant="ghost" onClick={clearWatchlist}>Clear watchlist</Button>
              <Button size="sm" variant="ghost" onClick={clearProgress}>Clear history</Button>
              <Button size="sm" variant="ghost" onClick={clearSearchHistory}>Clear searches</Button>
              <Button size="sm" variant="danger" onClick={resetAllLocal}>
                <Trash2 className="h-3.5 w-3.5" /> Reset all
              </Button>
            </div>
          </Card>

          <Card className="space-y-3">
            <h2 className="font-display text-base font-bold text-white">PWA App</h2>
            <p className="text-xs text-[#A1A1AA]">
              Install NovaFilm to your home screen for quick launch and cached shell browsing. Video segments are never cached.
            </p>
            <Button size="sm" variant="secondary" onClick={handleInstallPwa} className="w-full">
              <Download className="h-3.5 w-3.5" /> Install NovaFilm App
            </Button>
          </Card>
        </aside>
      </div>
    </div>
  );
}
