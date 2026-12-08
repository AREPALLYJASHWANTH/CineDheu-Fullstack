"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Captions,
  Check,
  Download,
  Flag,
  Gauge,
  Maximize,
  Minimize,
  Pause,
  PictureInPicture2,
  Play,
  RotateCcw,
  RotateCw,
  Server,
  SkipForward,
  Volume2,
  VolumeX,
  X
} from "lucide-react";
import type { Episode, ExternalSubtitle, StreamItem, StreamsResponse } from "@/lib/schemas/catalogue";
import { useAuth } from "@/lib/client/auth-context";
import { useLibrary } from "@/lib/client/library-store";
import { createPlaybackSessionId, type PlaybackEventType } from "@/lib/playback-telemetry";
import { formatPlaybackTime, qualityRank, shortQuality } from "@/lib/utils";
import { Button } from "@/components/shared/ui";
import { toast } from "sonner";

export function detectStreamKind(stream: StreamItem): "hls" | "dash" | "mp4" | "mkv" | "unknown" {
  const t = stream.type.toLowerCase();
  const u = stream.link.toLowerCase();
  if (t.includes("hls") || u.includes(".m3u8")) return "hls";
  if (t.includes("dash") || u.includes(".mpd")) return "dash";
  if (t.includes("mp4") || t.includes("webm") || /\.(mp4|webm|m4v)(\?|$)/.test(u)) return "mp4";
  if (t.includes("mkv") || /\.mkv(\?|$)/.test(u)) return "mkv";
  return "unknown";
}

export function isBrowserPlayable(stream: StreamItem): boolean {
  return ["hls", "dash", "mp4"].includes(detectStreamKind(stream));
}

interface Cue {
  start: number;
  end: number;
  text: string;
}

function parseVttCues(vtt: string): Cue[] {
  const blocks = vtt.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").split(/\n{2,}/);
  const cues: Cue[] = [];
  const parseTime = (raw: string) => {
    const parts = raw.trim().split(/\s+/)[0].replace(",", ".").split(":").map(Number);
    if (parts.some((n) => !Number.isFinite(n))) return NaN;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return NaN;
  };
  for (const b of blocks) {
    const lines = b.split("\n");
    const idx = lines.findIndex((l) => l.includes("-->"));
    if (idx < 0) continue;
    const [sRaw, eRaw] = lines[idx].split("-->");
    const start = parseTime(sRaw);
    const end = parseTime(eRaw);
    const text = lines.slice(idx + 1).join("\n").trim();
    if (Number.isFinite(start) && Number.isFinite(end) && end > start && text) {
      cues.push({ start, end, text });
    }
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function VideoPlayer({
  contentUrl,
  episodeId,
  title,
  streamsData,
  nextEpisode,
  episodeTitle = ""
}: {
  contentUrl: string;
  episodeId: string;
  title: string;
  streamsData: StreamsResponse;
  nextEpisode?: Episode | null;
  episodeTitle?: string;
}) {
  const { appConfig, authFetch, user } = useAuth();
  const { prefs, findProgress, savePlaybackProgress, updatePrefs } = useLibrary();
  const downloadsEnabled = appConfig?.featureFlags?.downloadsEnabled !== false;
  const shellRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<any>(null);
  const dashRef = useRef<any>(null);
  const resumeHintRef = useRef<number | null>(null);
  const hideControlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const playbackSessionIdRef = useRef(createPlaybackSessionId());
  const telemetryStartedRef = useRef(false);
  const telemetryCompletedRef = useRef(false);

  const playableStreams = useMemo(
    () =>
      streamsData.streams
        .filter(isBrowserPlayable)
        .sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality)),
    [streamsData.streams]
  );

  const nonPlayableStreams = useMemo(
    () => streamsData.streams.filter((s) => !isBrowserPlayable(s)),
    [streamsData.streams]
  );

  const initialStream = useMemo(() => {
    if (!playableStreams.length) return null;
    let list = [...playableStreams];
    if (prefs.audioLanguage !== "auto") {
      const m = list.filter((s) => `${s.language} ${s.server}`.toLowerCase().includes(prefs.audioLanguage.toLowerCase()));
      if (m.length) list = m;
    }
    if (prefs.quality !== "auto") {
      const m = list.filter((s) => s.quality.toLowerCase().includes(prefs.quality.toLowerCase()));
      if (m.length) list = m;
    }
    return list[0];
  }, [playableStreams, prefs.audioLanguage, prefs.quality]);

  const [currentStream, setCurrentStream] = useState<StreamItem | null>(initialStream);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [speed, setSpeed] = useState(1);
  const [fullscreen, setFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [buffering, setBuffering] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [menuTab, setMenuTab] = useState<"none" | "servers" | "subtitles" | "speed" | "audio">("none");
  const [hlsAudioTracks, setHlsAudioTracks] = useState<Array<{ id: number; name: string }>>([]);
  const [activeHlsTrack, setActiveHlsTrack] = useState(0);

  const [cues, setCues] = useState<Cue[]>([]);
  const [activeSub, setActiveSub] = useState<ExternalSubtitle | null>(null);
  const [subOffsetSec, setSubOffsetSec] = useState(0);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("Video won't load / dead server");
  const [reportBusy, setReportBusy] = useState(false);

  const mergedSubtitles = useMemo(() => {
    const all = [...streamsData.subtitles, ...(currentStream?.subtitles || [])];
    const seen = new Set<string>();
    return all.filter((s) => {
      if (!s.url || seen.has(s.url)) return false;
      seen.add(s.url);
      return true;
    });
  }, [streamsData.subtitles, currentStream]);

  const bumpControlsVisibility = useCallback(() => {
    setControlsVisible(true);
    if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
    if (fullscreen && playing && menuTab === "none") {
      hideControlsTimerRef.current = setTimeout(() => {
        setControlsVisible(false);
      }, 3500);
    }
  }, [fullscreen, playing, menuTab]);

  useEffect(() => {
    if (!fullscreen || !playing || menuTab !== "none") {
      setControlsVisible(true);
      if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
      return;
    }
    bumpControlsVisibility();
    return () => {
      if (hideControlsTimerRef.current) clearTimeout(hideControlsTimerRef.current);
    };
  }, [fullscreen, playing, menuTab, bumpControlsVisibility]);

  // Keep fullscreen state synchronized with browser back button / gesture exits
  useEffect(() => {
    const onFsChange = () => {
      const active = Boolean(
        document.fullscreenElement || (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement
      );
      setFullscreen(active);
      if (!active) {
        setControlsVisible(true);
        try {
          (screen.orientation as unknown as { unlock?: () => void })?.unlock?.();
        } catch {
          // ignore unsupported orientation unlock
        }
      }
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    return () => {
      document.removeEventListener("fullscreenchange", onFsChange);
      document.removeEventListener("webkitfullscreenchange", onFsChange);
    };
  }, []);

  useEffect(() => {
    playbackSessionIdRef.current = createPlaybackSessionId();
    telemetryStartedRef.current = false;
    telemetryCompletedRef.current = false;
  }, [contentUrl, episodeId]);

  const reportPlaybackEvent = useCallback(
    (event: PlaybackEventType) => {
      if (!user || !contentUrl || !title.trim()) return;
      void authFetch("/api/user/playback-events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          event,
          contentUrl,
          title: title.slice(0, 240),
          episodeId: episodeId || "0",
          episodeTitle: (episodeTitle || (episodeId && episodeId !== "0" ? `Episode ${episodeId}` : title)).slice(0, 240),
          sessionId: playbackSessionIdRef.current
        })
      }).catch(() => {
        // Analytics must never interrupt playback.
      });
    },
    [authFetch, contentUrl, episodeId, episodeTitle, title, user?.uid]
  );

  const persistProgress = useCallback(
    (force = false, markWatched = false) => {
      const video = videoRef.current;
      if (!video || !Number.isFinite(video.duration) || video.duration < 5) return;
      if (!force && video.currentTime < 5) return;
      savePlaybackProgress({
        mediaId: contentUrl,
        episodeId,
        title,
        subtitle: episodeId && episodeId !== "0" ? `Episode ${episodeId}` : "",
        contentUrl,
        seriesUrl: episodeId && episodeId !== "0" ? contentUrl : "",
        posterUrl: streamsData.posterImage || streamsData.metadata?.poster || "",
        backdropUrl: streamsData.thumbnailImage || streamsData.metadata?.backdrop || "",
        mediaType: streamsData.metadata?.type || "",
        positionMs: Math.round(video.currentTime * 1000),
        durationMs: Math.round(video.duration * 1000),
        ...(markWatched ? { watched: true } : {})
      });
    },
    [contentUrl, episodeId, title, streamsData, savePlaybackProgress]
  );

  // Load selected stream via HLS.js / DASH.js / MP4
  useEffect(() => {
    const video = videoRef.current;
    if (!video || !currentStream) return;

    let cancelled = false;
    setErrorMsg("");
    setBuffering(true);
    setHlsAudioTracks([]);

    if (hlsRef.current) {
      try { hlsRef.current.destroy(); } catch {}
      hlsRef.current = null;
    }
    if (dashRef.current) {
      try { dashRef.current.reset(); } catch {}
      dashRef.current = null;
    }

    const saved = findProgress(contentUrl, episodeId);
    const resumeAt =
      resumeHintRef.current !== null
        ? resumeHintRef.current
        : saved && saved.positionMs > 10000
          ? saved.positionMs / 1000
          : 0;
    resumeHintRef.current = null;

    const kind = detectStreamKind(currentStream);

    const mountStream = async () => {
      try {
        if (kind === "hls") {
          const HlsMod = (await import("hls.js")).default;
          if (cancelled) return;
          if (HlsMod.isSupported()) {
            const hls = new HlsMod({ enableWorker: true, backBufferLength: 90 });
            hlsRef.current = hls;
            hls.loadSource(currentStream.link);
            hls.attachMedia(video);
            hls.on(HlsMod.Events.MANIFEST_PARSED, () => {
              if (hls.audioTracks?.length) {
                setHlsAudioTracks(
                  hls.audioTracks.map((t: any, idx: number) => ({
                    id: idx,
                    name: t.name || t.lang || `Track ${idx + 1}`
                  }))
                );
              }
              video.playbackRate = speed;
              setBuffering(false);
              video.play().catch(() => {});
            });
            const onHlsMeta = () => {
              if (resumeAt > 0 && Number.isFinite(video.duration) && resumeAt < video.duration - 15) {
                video.currentTime = resumeAt;
              }
              video.removeEventListener("loadedmetadata", onHlsMeta);
            };
            video.addEventListener("loadedmetadata", onHlsMeta);
            hls.on(HlsMod.Events.ERROR, (_evt: unknown, data: any) => {
              if (!data?.fatal) return;
              if (data.type === HlsMod.ErrorTypes.NETWORK_ERROR) {
                hls.startLoad();
              } else if (data.type === HlsMod.ErrorTypes.MEDIA_ERROR) {
                hls.recoverMediaError();
              } else {
                setBuffering(false);
                setErrorMsg("HLS stream failed to load. Try switching servers.");
              }
            });
          } else if (video.canPlayType("application/vnd.apple.mpegurl")) {
            video.src = currentStream.link;
            const onNativeMeta = () => {
              if (resumeAt > 0 && Number.isFinite(video.duration) && resumeAt < video.duration - 15) {
                video.currentTime = resumeAt;
              }
              video.playbackRate = speed;
              setBuffering(false);
              video.removeEventListener("loadedmetadata", onNativeMeta);
            };
            video.addEventListener("loadedmetadata", onNativeMeta);
            video.play().catch(() => {});
          } else {
            throw new Error("HLS playback is not supported in this browser.");
          }
        } else if (kind === "dash") {
          const dashjs = await import("dashjs");
          if (cancelled) return;
          const player = dashjs.MediaPlayer().create();
          dashRef.current = player;
          player.initialize(video, currentStream.link, true);
          const onDashMeta = () => {
            if (resumeAt > 0 && Number.isFinite(video.duration) && resumeAt < video.duration - 15) {
              video.currentTime = resumeAt;
            }
            video.playbackRate = speed;
            setBuffering(false);
            video.removeEventListener("loadedmetadata", onDashMeta);
          };
          video.addEventListener("loadedmetadata", onDashMeta);
        } else if (kind === "mp4") {
          video.src = currentStream.link;
          video.load();
          const onMeta = () => {
            if (resumeAt > 0 && resumeAt < (video.duration || Infinity) - 15) {
              video.currentTime = resumeAt;
            }
            video.playbackRate = speed;
            setBuffering(false);
            video.removeEventListener("loadedmetadata", onMeta);
          };
          video.addEventListener("loadedmetadata", onMeta);
          video.play().catch(() => {});
        } else {
          setBuffering(false);
          setErrorMsg("This server provides an MKV or non-browser format. Switch servers or download.");
        }
      } catch (err) {
        setBuffering(false);
        setErrorMsg(err instanceof Error ? err.message : "Stream playback error.");
      }
    };

    mountStream();

    return () => {
      cancelled = true;
      persistProgress(true);
      if (hlsRef.current) {
        try { hlsRef.current.destroy(); } catch {}
        hlsRef.current = null;
      }
      if (dashRef.current) {
        try { dashRef.current.reset(); } catch {}
        dashRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentStream]);

  // Periodic progress save
  useEffect(() => {
    const timer = setInterval(() => {
      if (playing) persistProgress(false);
    }, 5000);
    return () => clearInterval(timer);
  }, [playing, persistProgress]);

  // Next episode countdown
  useEffect(() => {
    if (nextCountdown === null || !nextEpisode) return;
    if (nextCountdown <= 0) {
      window.location.href = `/watch?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(nextEpisode.id)}&title=${encodeURIComponent(title)}`;
      return;
    }
    const t = setTimeout(() => setNextCountdown((c) => (c !== null ? c - 1 : null)), 1000);
    return () => clearTimeout(t);
  }, [nextCountdown, nextEpisode, contentUrl, title]);

  const switchServer = (nextStream: StreamItem) => {
    const curPos = videoRef.current?.currentTime || 0;
    if (curPos > 1) {
      resumeHintRef.current = curPos;
    }
    setCurrentStream(nextStream);
    setMenuTab("none");
    toast.success(`Switched to ${nextStream.server}`);
  };

  const loadSubtitleTrack = async (sub: ExternalSubtitle | null) => {
    setMenuTab("none");
    if (!sub) {
      setActiveSub(null);
      setCues([]);
      updatePrefs({ subtitleLanguage: "off" });
      return;
    }
    try {
      const res = await fetch(`/api/catalogue/subtitles?url=${encodeURIComponent(sub.url)}`);
      if (!res.ok) throw new Error("Subtitle track unavailable on server.");
      const text = await res.text();
      const parsed = parseVttCues(text);
      if (!parsed.length) throw new Error("No subtitle cues found.");
      setCues(parsed);
      setActiveSub(sub);
      updatePrefs({ subtitleLanguage: sub.label || sub.language });
      toast.success(`Subtitles: ${sub.label}`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Subtitle load failed.");
    }
  };

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) v.play().catch(() => {});
    else v.pause();
  }, []);

  const seekBy = useCallback((delta: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta));
  }, []);

  const toggleFullscreen = useCallback(async () => {
    const shell = shellRef.current;
    const video = videoRef.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!shell) return;

    const activeFs =
      document.fullscreenElement || (document as unknown as { webkitFullscreenElement?: Element }).webkitFullscreenElement;

    if (activeFs) {
      await document.exitFullscreen().catch(() => {});
      setFullscreen(false);
      return;
    }

    if (shell.requestFullscreen) {
      try {
        await shell.requestFullscreen();
        setFullscreen(true);
        // Attempt landscape lock on supported mobile browsers; ignore when disallowed.
        await (screen.orientation as unknown as { lock?: (o: string) => Promise<void> })
          ?.lock?.("landscape")
          .catch(() => {});
        return;
      } catch {
        // fallback below
      }
    }

    if (video?.webkitEnterFullscreen) {
      try {
        video.webkitEnterFullscreen();
        return;
      } catch {
        // ignore
      }
    }

    setFullscreen((f) => !f);
  }, []);

  const togglePip = async () => {
    const v = videoRef.current;
    if (!v) return;
    try {
      if (document.pictureInPictureElement) await document.exitPictureInPicture();
      else if (document.pictureInPictureEnabled && v.requestPictureInPicture) await v.requestPictureInPicture();
      else toast.warning("Picture-in-picture is unavailable in this browser.");
    } catch {
      toast.warning("Picture-in-picture could not start.");
    }
  };

  // Keyboard shortcuts
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (document.activeElement?.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return;
      if (e.key === " " || e.key.toLowerCase() === "k") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowLeft" || e.key.toLowerCase() === "j") {
        e.preventDefault();
        seekBy(-10);
      } else if (e.key === "ArrowRight" || e.key.toLowerCase() === "l") {
        e.preventDefault();
        seekBy(10);
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        toggleFullscreen();
      } else if (e.key.toLowerCase() === "m") {
        e.preventDefault();
        if (videoRef.current) {
          videoRef.current.muted = !videoRef.current.muted;
          setMuted(videoRef.current.muted);
        }
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [togglePlay, seekBy, toggleFullscreen]);

  const activeCueText = useMemo(() => {
    if (!cues.length) return "";
    const adjusted = Math.max(0, currentTime - subOffsetSec);
    const active = cues.filter((c) => c.start <= adjusted && c.end >= adjusted);
    return active.map((c) => c.text).join("\n");
  }, [cues, currentTime, subOffsetSec]);

  const submitStreamReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentStream) return;
    setReportBusy(true);
    try {
      const res = await authFetch("/api/user/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind: "report",
          contentUrl,
          title,
          episodeId,
          server: currentStream.server,
          streamUrl: currentStream.link,
          reason: reportReason
        })
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error?.message || "Failed to send report.");
      toast.success("Broken link reported. Thank you — our team will check it soon.");
      setReportOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit report.");
    } finally {
      setReportBusy(false);
    }
  };

  if (!currentStream) {
    return (
      <div className="rounded-2xl border border-white/15 bg-[#11131A] p-8 text-center">
        <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-[#F59E0B]" />
        <h2 className="font-display text-lg font-bold text-white">No browser-playable stream</h2>
        <p className="mt-1 text-xs text-[#A1A1AA]">
          {downloadsEnabled
            ? "This title only lists MKV or unsupported formats. Use the download links below to save a file."
            : "This title only lists MKV or unsupported formats and downloads are disabled by the administrator."}
        </p>
      </div>
    );
  }

  return (
    <div
      ref={shellRef}
      onMouseMove={bumpControlsVisibility}
      className={
        fullscreen
          ? "fixed inset-0 z-50 flex h-[100dvh] w-screen flex-col justify-center overflow-hidden bg-black"
          : "relative overflow-hidden rounded-2xl border border-white/15 bg-black shadow-2xl"
      }
    >
      <div
        className={
          fullscreen
            ? "relative flex min-h-0 w-full flex-1 items-center justify-center bg-black"
            : "relative aspect-video w-full bg-black"
        }
      >
        <video
          ref={videoRef}
          playsInline
          preload="metadata"
          poster={streamsData.thumbnailImage || streamsData.posterImage || undefined}
          onPlay={() => {
            setPlaying(true);
            if (!telemetryStartedRef.current) {
              telemetryStartedRef.current = true;
              telemetryCompletedRef.current = false;
              reportPlaybackEvent("start");
            }
          }}
          onPause={() => {
            setPlaying(false);
            persistProgress(true);
          }}
          onTimeUpdate={() => {
            const v = videoRef.current;
            if (v) {
              setCurrentTime(v.currentTime || 0);
              setDuration(Number.isFinite(v.duration) ? v.duration : 0);
            }
          }}
          onWaiting={() => setBuffering(true)}
          onCanPlay={() => setBuffering(false)}
          onPlaying={() => setBuffering(false)}
          onEnded={() => {
            setPlaying(false);
            persistProgress(true, true);
            if (!telemetryCompletedRef.current) {
              telemetryCompletedRef.current = true;
              reportPlaybackEvent("complete");
            }
            if (nextEpisode && prefs.autoplayNext) setNextCountdown(5);
          }}
          onError={() => {
            setBuffering(false);
            setErrorMsg("Playback error on this server. Try switching servers or downloading.");
            reportPlaybackEvent("error");
          }}
          onClick={() => {
            if (fullscreen) {
              if (!controlsVisible) {
                bumpControlsVisibility();
                return;
              }
              bumpControlsVisibility();
            }
            togglePlay();
          }}
          className="h-full w-full cursor-pointer object-contain"
        />

        {/* Top bar */}
        <div
          className={`pointer-events-none absolute left-0 right-0 top-0 z-20 flex items-center gap-3 bg-gradient-to-b from-black/85 via-black/45 to-transparent p-3 sm:p-4 transition-opacity duration-200 ${
            fullscreen && !controlsVisible ? "opacity-0" : "opacity-100"
          }`}
        >
          {fullscreen ? (
            <button
              type="button"
              onClick={toggleFullscreen}
              className="pointer-events-auto flex h-9 w-9 flex-none items-center justify-center rounded-full bg-black/60 text-white hover:bg-[#E50936]"
              aria-label="Exit fullscreen"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          ) : (
            <Link
              href={`/details?url=${encodeURIComponent(contentUrl)}`}
              className="pointer-events-auto flex h-9 w-9 flex-none items-center justify-center rounded-full bg-black/60 text-white hover:bg-[#E50936]"
              aria-label="Back to details"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
          )}
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm font-bold text-white">{title}</div>
            <div className="truncate text-[11px] text-white/70">
              {currentStream.server} · {shortQuality(currentStream.quality) || currentStream.type.toUpperCase()}
            </div>
          </div>
        </div>

        {/* Buffering spinner */}
        {buffering && !errorMsg && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <div className="h-10 w-10 animate-spin rounded-full border-4 border-white/20 border-t-[#E50936]" />
          </div>
        )}

        {/* Subtitle Overlay */}
        {activeCueText && (
          <div
            className={`pointer-events-none absolute left-4 right-4 z-10 text-center transition-all ${
              fullscreen ? (controlsVisible ? "bottom-28" : "bottom-8") : "bottom-4"
            }`}
          >
            <span
              className="inline-block whitespace-pre-line rounded-lg px-3 py-1 font-semibold"
              style={{
                fontSize: `${1.05 * prefs.subtitleFontScale}rem`,
                color: prefs.subtitleColor,
                backgroundColor: `rgba(0,0,0,${prefs.subtitleBgOpacity})`,
                textShadow:
                  prefs.subtitleEdge === "none"
                    ? "none"
                    : prefs.subtitleEdge === "outline"
                      ? "-1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000"
                      : "0 2px 4px #000"
              }}
            >
              {activeCueText}
            </span>
          </div>
        )}

        {/* Error Overlay */}
        {errorMsg && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-black/90 p-6 text-center">
            <AlertTriangle className="mb-2 h-10 w-10 text-[#F59E0B]" />
            <h3 className="text-base font-bold text-white">Playback Error</h3>
            <p className="mt-1 max-w-md text-xs text-[#A1A1AA]">{errorMsg}</p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              <Button size="sm" onClick={() => setMenuTab("servers")}>
                <Server className="h-3.5 w-3.5" /> Switch Server
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setReportOpen(true)}>
                <Flag className="h-3.5 w-3.5" /> Report Issue
              </Button>
              {currentStream.downloadUrl && downloadsEnabled && (
                <a href={currentStream.downloadUrl} target="_blank" rel="noopener noreferrer">
                  <Button size="sm" variant="secondary">
                    <Download className="h-3.5 w-3.5" /> Download
                  </Button>
                </a>
              )}
            </div>
          </div>
        )}

        {/* Next Episode Overlay */}
        {nextCountdown !== null && nextEpisode && (
          <div
            className={`absolute right-4 z-20 w-72 rounded-2xl border border-white/20 bg-[#0A0C14]/85 p-4 shadow-2xl backdrop-blur-2xl ${
              fullscreen ? "bottom-28" : "bottom-4"
            }`}
          >
            <div className="flex items-center justify-between text-[11px] font-bold uppercase text-[#FBBF24]">
              <span>Up Next</span>
              <span className="rounded-full bg-[#FBBF24]/20 px-2 py-0.5 text-[10px]">in {nextCountdown}s</span>
            </div>
            <div className="mt-1 truncate text-sm font-bold text-white">{nextEpisode.title}</div>
            <div className="mt-3 flex gap-2">
              <Link href={`/watch?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(nextEpisode.id)}${nextEpisode.season ? `&season=${encodeURIComponent(nextEpisode.season)}` : ""}&title=${encodeURIComponent(title)}`}>
                <Button size="sm">
                  <SkipForward className="h-3.5 w-3.5" /> Play Now
                </Button>
              </Link>
              <Button size="sm" variant="ghost" onClick={() => setNextCountdown(null)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Controls: overlaid at bottom in fullscreen, docked cleanly below video in normal view */}
      <div
        className={
          fullscreen
            ? `absolute inset-x-0 bottom-0 z-20 space-y-2 bg-gradient-to-t from-black/95 via-black/80 to-transparent px-4 pb-5 pt-10 transition-opacity duration-200 ${
                controlsVisible ? "opacity-100" : "pointer-events-none opacity-0"
              }`
            : "space-y-2 bg-[#11131A] px-3 py-2.5"
        }
      >
        <input
          type="range"
          min={0}
          max={duration || 100}
          step={0.5}
          value={currentTime}
          aria-label="Seek"
          onChange={(e) => {
            const val = Number(e.target.value);
            if (videoRef.current) videoRef.current.currentTime = val;
            setCurrentTime(val);
            bumpControlsVisibility();
          }}
          className="h-1.5 w-full cursor-pointer accent-[#E50936]"
        />
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-white sm:gap-2">
          <button type="button" onClick={togglePlay} aria-label="Play or pause" className="rounded-lg p-1.5 hover:bg-white/10">
            {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 fill-current" />}
          </button>
          <button type="button" onClick={() => seekBy(-10)} aria-label="Seek back 10 seconds" className="rounded-lg p-1.5 hover:bg-white/10">
            <RotateCcw className="h-4 w-4" />
          </button>
          <button type="button" onClick={() => seekBy(10)} aria-label="Seek forward 10 seconds" className="rounded-lg p-1.5 hover:bg-white/10">
            <RotateCw className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              if (videoRef.current) {
                videoRef.current.muted = !videoRef.current.muted;
                setMuted(videoRef.current.muted);
              }
            }}
            aria-label="Mute"
            className="rounded-lg p-1.5 hover:bg-white/10"
          >
            {muted || volume === 0 ? <VolumeX className="h-4 w-4" /> : <Volume2 className="h-4 w-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={muted ? 0 : volume}
            aria-label="Volume"
            onChange={(e) => {
              const v = Number(e.target.value);
              setVolume(v);
              setMuted(v === 0);
              if (videoRef.current) {
                videoRef.current.volume = v;
                videoRef.current.muted = v === 0;
              }
            }}
            className="hidden w-20 accent-[#E50936] sm:block"
          />
          <span className="font-mono text-[11px] text-[#A1A1AA]">
            {formatPlaybackTime(currentTime)} / {formatPlaybackTime(duration)}
          </span>

          <div className="ml-auto flex items-center gap-1">
            <button
              type="button"
              onClick={() => setMenuTab((t) => (t === "servers" ? "none" : "servers"))}
              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold transition-colors ${
                menuTab === "servers" ? "bg-[#E50936] text-white" : "bg-white/10 text-white hover:bg-white/20"
              }`}
            >
              <Server className="h-3.5 w-3.5" /> Server
            </button>
            <button
              type="button"
              onClick={() => setMenuTab((t) => (t === "subtitles" ? "none" : "subtitles"))}
              className={`rounded-lg p-1.5 hover:bg-white/10 ${activeSub ? "text-[#E50936]" : ""}`}
              aria-label="Subtitles"
            >
              <Captions className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setMenuTab((t) => (t === "speed" ? "none" : "speed"))}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] hover:bg-white/10"
              aria-label="Speed"
            >
              <Gauge className="h-3.5 w-3.5" /> {speed}×
            </button>
            <button
              type="button"
              onClick={() => setMenuTab((t) => (t === "audio" ? "none" : "audio"))}
              className="rounded-lg px-2 py-1 text-[11px] hover:bg-white/10"
            >
              Audio
            </button>
            <button
              type="button"
              onClick={() => setReportOpen(true)}
              aria-label="Report broken stream"
              title="Report broken stream"
              className="rounded-lg p-1.5 text-[#A1A1AA] hover:bg-white/10 hover:text-white"
            >
              <Flag className="h-3.5 w-3.5" />
            </button>
            <button type="button" onClick={togglePip} aria-label="Picture in picture" className="rounded-lg p-1.5 hover:bg-white/10">
              <PictureInPicture2 className="h-4 w-4" />
            </button>
            <button type="button" onClick={toggleFullscreen} aria-label="Fullscreen" className="rounded-lg p-1.5 hover:bg-white/10">
              {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>

      {/* Unclipped Bottom-Sheet / Centered Modal for Servers, Subtitles, Speed & Audio */}
      {menuTab !== "none" && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setMenuTab("none")}
          className={
            fullscreen
              ? "absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
              : "fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center"
          }
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="flex max-h-[75vh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#11131A] shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 text-sm font-bold text-white">
              <span className="capitalize">
                {menuTab === "servers" ? `Switch Server (${playableStreams.length} playable)` : menuTab}
              </span>
              <button
                type="button"
                onClick={() => setMenuTab("none")}
                aria-label="Close menu"
                className="rounded-lg p-1 text-[#A1A1AA] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="overflow-y-auto p-3">
              {menuTab === "servers" && (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    {playableStreams.map((s, i) => {
                      const active = currentStream?.link === s.link;
                      return (
                        <button
                          key={`play-${i}`}
                          type="button"
                          onClick={() => switchServer(s)}
                          className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-left text-xs transition-colors ${
                            active
                              ? "border-[#E50936] bg-[#E50936]/15 text-white"
                              : "border-white/10 bg-[#181B25] text-[#E4E4E7] hover:border-white/25"
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="truncate font-semibold">{s.server}</div>
                            <div className="text-[10px] text-[#A1A1AA]">
                              {[shortQuality(s.quality) || "HD", detectStreamKind(s).toUpperCase(), s.language]
                                .filter(Boolean)
                                .join(" · ")}
                            </div>
                          </div>
                          {active ? (
                            <span className="inline-flex flex-none items-center gap-1 rounded-md bg-[#E50936] px-2 py-0.5 text-[10px] font-bold text-white">
                              <Check className="h-3 w-3" /> Active
                            </span>
                          ) : (
                            <span className="flex-none rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-bold text-white">
                              Switch
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {nonPlayableStreams.length > 0 && downloadsEnabled && (
                    <div className="space-y-1.5 border-t border-white/10 pt-2.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-[#71717A]">
                        External / MKV Download Links
                      </div>
                      {nonPlayableStreams.map((s, i) => (
                        <a
                          key={`dl-${i}`}
                          href={s.link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D0F17] px-3 py-2 text-left text-xs text-[#A1A1AA] hover:border-white/25 hover:text-white"
                        >
                          <span className="truncate">{s.server}</span>
                          <span className="inline-flex flex-none items-center gap-1 rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-bold text-[#FBBF24]">
                            <Download className="h-3 w-3" /> {shortQuality(s.quality) || "MKV"}
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {menuTab === "subtitles" && (
                <div className="space-y-2.5">
                  {activeSub && (
                    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D0F17] p-2.5 text-xs">
                      <div>
                        <div className="font-semibold text-white">Subtitle Sync</div>
                        <div className="text-[10px] text-[#71717A]">
                          {subOffsetSec === 0 ? "0.0s (default)" : `${subOffsetSec > 0 ? "+" : ""}${subOffsetSec.toFixed(1)}s`}
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setSubOffsetSec((s) => Math.max(-10, Math.round((s - 0.5) * 10) / 10))}
                          className="rounded-lg border border-white/15 bg-[#181B25] px-2 py-1 text-[11px] font-bold text-white hover:border-white/30"
                        >
                          -0.5s
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubOffsetSec(0)}
                          className="rounded-lg border border-white/15 bg-[#181B25] px-2 py-1 text-[11px] text-[#A1A1AA] hover:text-white"
                        >
                          Reset
                        </button>
                        <button
                          type="button"
                          onClick={() => setSubOffsetSec((s) => Math.min(10, Math.round((s + 0.5) * 10) / 10))}
                          className="rounded-lg border border-white/15 bg-[#181B25] px-2 py-1 text-[11px] font-bold text-white hover:border-white/30"
                        >
                          +0.5s
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={() => loadSubtitleTrack(null)}
                    className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs ${
                      !activeSub ? "border-[#E50936] bg-[#E50936]/15 text-white" : "border-white/10 bg-[#181B25] text-[#D4D4D8] hover:border-white/25"
                    }`}
                  >
                    <span>Off</span>
                    {!activeSub && <Check className="h-3.5 w-3.5 text-[#E50936]" />}
                  </button>
                  {mergedSubtitles.length === 0 ? (
                    <p className="py-2 text-center text-xs text-[#71717A]">No subtitles available for this stream.</p>
                  ) : (
                    mergedSubtitles.map((s, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => loadSubtitleTrack(s)}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs ${
                          activeSub?.url === s.url
                            ? "border-[#E50936] bg-[#E50936]/15 text-white"
                            : "border-white/10 bg-[#181B25] text-[#D4D4D8] hover:border-white/25"
                        }`}
                      >
                        <span>
                          {s.label} ({s.format.toUpperCase()})
                        </span>
                        {activeSub?.url === s.url && <Check className="h-3.5 w-3.5 text-[#E50936]" />}
                      </button>
                    ))
                  )}
                  </div>
                </div>
              )}

              {menuTab === "speed" && (
                <div className="grid grid-cols-3 gap-2">
                  {[0.5, 0.75, 1, 1.25, 1.5, 2].map((sp) => (
                    <button
                      key={sp}
                      type="button"
                      onClick={() => {
                        if (videoRef.current) videoRef.current.playbackRate = sp;
                        setSpeed(sp);
                        setMenuTab("none");
                      }}
                      className={`rounded-xl border px-3 py-2.5 text-center text-xs font-bold ${
                        speed === sp
                          ? "border-[#E50936] bg-[#E50936]/15 text-white"
                          : "border-white/10 bg-[#181B25] text-[#D4D4D8] hover:border-white/25"
                      }`}
                    >
                      {sp}×
                    </button>
                  ))}
                </div>
              )}

              {menuTab === "audio" && (
                <div className="space-y-1.5">
                  {hlsAudioTracks.length > 0 ? (
                    hlsAudioTracks.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          if (hlsRef.current) hlsRef.current.audioTrack = t.id;
                          setActiveHlsTrack(t.id);
                          setMenuTab("none");
                        }}
                        className={`flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left text-xs ${
                          activeHlsTrack === t.id
                            ? "border-[#E50936] bg-[#E50936]/15 text-white"
                            : "border-white/10 bg-[#181B25] text-[#D4D4D8] hover:border-white/25"
                        }`}
                      >
                        <span>{t.name}</span>
                        {activeHlsTrack === t.id && <Check className="h-3.5 w-3.5 text-[#E50936]" />}
                      </button>
                    ))
                  ) : currentStream.externalAudio?.length ? (
                    currentStream.externalAudio.map((aud, i) => (
                      <div
                        key={i}
                        className="flex w-full items-center justify-between rounded-xl border border-white/10 bg-[#181B25] px-3 py-2.5 text-left text-xs text-[#D4D4D8]"
                      >
                        <span>{aud.label || aud.language || `Audio ${i + 1}`}</span>
                        <span className="text-[10px] text-[#71717A]">{aud.language || "EXT"}</span>
                      </div>
                    ))
                  ) : (
                    <p className="rounded-xl border border-white/10 bg-[#181B25] p-3 text-xs text-[#A1A1AA]">
                      For MP4 streams, switch servers under the <strong>Server</strong> tab to pick another audio language.
                    </p>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {reportOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setReportOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={submitStreamReport}
            className="w-full max-w-md space-y-4 rounded-2xl border border-white/15 bg-[#11131A] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-white">Report Playback Issue</h3>
              <button
                type="button"
                onClick={() => setReportOpen(false)}
                className="rounded-lg p-1 text-[#A1A1AA] hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-[#A1A1AA]">
              Reporting server: <strong className="text-white">{currentStream?.server}</strong>
            </p>
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-[#181B25] px-3 py-2 text-xs text-white focus:border-[#E50936] focus:outline-none"
            >
              <option value="Video won't load / dead server">Video won&apos;t load / dead server</option>
              <option value="Wrong audio / language track">Wrong audio / language track</option>
              <option value="Subtitles missing or out of sync">Subtitles missing or out of sync</option>
              <option value="Heavy buffering / broken quality">Heavy buffering / broken quality</option>
              <option value="Wrong movie / episode mismatch">Wrong movie / episode mismatch</option>
            </select>
            <div className="flex justify-end gap-2">
              <Button type="button" size="sm" variant="ghost" onClick={() => setReportOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" size="sm" disabled={reportBusy}>
                {reportBusy ? "Submitting…" : "Send Report"}
              </Button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
