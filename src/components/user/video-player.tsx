"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Captions,
  Download,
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
  VolumeX
} from "lucide-react";
import type { Episode, ExternalSubtitle, StreamItem, StreamsResponse } from "@/lib/schemas/catalogue";
import { useLibrary } from "@/lib/client/library-store";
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
  nextEpisode
}: {
  contentUrl: string;
  episodeId: string;
  title: string;
  streamsData: StreamsResponse;
  nextEpisode?: Episode | null;
}) {
  const { prefs, findProgress, savePlaybackProgress, updatePrefs } = useLibrary();
  const shellRef = useRef<HTMLDivElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<any>(null);
  const dashRef = useRef<any>(null);

  const playableStreams = useMemo(
    () => streamsData.streams.filter(isBrowserPlayable),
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
    } else {
      list.sort((a, b) => qualityRank(b.quality) - qualityRank(a.quality));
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
  const [buffering, setBuffering] = useState(false);
  const [errorMsg, setErrorMsg] = useState("");
  const [menuTab, setMenuTab] = useState<"none" | "servers" | "subtitles" | "speed" | "audio">("none");
  const [hlsAudioTracks, setHlsAudioTracks] = useState<Array<{ id: number; name: string }>>([]);
  const [activeHlsTrack, setActiveHlsTrack] = useState(0);

  const [cues, setCues] = useState<Cue[]>([]);
  const [activeSub, setActiveSub] = useState<ExternalSubtitle | null>(null);
  const [nextCountdown, setNextCountdown] = useState<number | null>(null);

  const mergedSubtitles = useMemo(() => {
    const all = [...streamsData.subtitles, ...(currentStream?.subtitles || [])];
    const seen = new Set<string>();
    return all.filter((s) => {
      if (!s.url || seen.has(s.url)) return false;
      seen.add(s.url);
      return true;
    });
  }, [streamsData.subtitles, currentStream]);

  const persistProgress = useCallback(
    (force = false) => {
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
        durationMs: Math.round(video.duration * 1000)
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
    const resumeAt = saved && saved.positionMs > 10000 ? saved.positionMs / 1000 : 0;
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
                setHlsAudioTracks(hls.audioTracks.map((t: any, idx: number) => ({ id: idx, name: t.name || t.lang || `Track ${idx + 1}` })));
              }
              if (resumeAt > 0 && Number.isFinite(video.duration) && resumeAt < video.duration - 15) {
                video.currentTime = resumeAt;
              }
              setBuffering(false);
              video.play().catch(() => {});
            });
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
          } else {
            throw new Error("HLS playback is not supported in this browser.");
          }
        } else if (kind === "dash") {
          const dashjs = await import("dashjs");
          if (cancelled) return;
          const player = dashjs.MediaPlayer().create();
          dashRef.current = player;
          player.initialize(video, currentStream.link, true);
          setBuffering(false);
        } else if (kind === "mp4") {
          video.src = currentStream.link;
          video.load();
          if (resumeAt > 0) {
            const onMeta = () => {
              if (resumeAt < (video.duration || Infinity) - 15) {
                video.currentTime = resumeAt;
              }
              video.removeEventListener("loadedmetadata", onMeta);
            };
            video.addEventListener("loadedmetadata", onMeta);
          }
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
      if (!res.ok) throw new Error("Could not fetch subtitle track.");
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

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused || v.ended) v.play().catch(() => {});
    else v.pause();
  };

  const seekBy = (delta: number) => {
    const v = videoRef.current;
    if (!v || !Number.isFinite(v.duration)) return;
    v.currentTime = Math.max(0, Math.min(v.duration, v.currentTime + delta));
  };

  const toggleFullscreen = () => {
    const shell = shellRef.current;
    if (!shell) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
      setFullscreen(false);
    } else if (shell.requestFullscreen) {
      shell.requestFullscreen().then(() => setFullscreen(true)).catch(() => {});
    }
  };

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
  }, []);

  const activeCueText = useMemo(() => {
    if (!cues.length) return "";
    const active = cues.filter((c) => c.start <= currentTime && c.end >= currentTime);
    return active.map((c) => c.text).join("\n");
  }, [cues, currentTime]);

  if (!currentStream) {
    return (
      <div className="rounded-2xl border border-white/15 bg-[#11131A] p-8 text-center">
        <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-[#F59E0B]" />
        <h2 className="font-display text-lg font-bold text-white">No browser-playable stream</h2>
        <p className="mt-1 text-xs text-[#A1A1AA]">
          This title only lists MKV or unsupported formats. Use the download links below to save a file.
        </p>
      </div>
    );
  }

  return (
    <div ref={shellRef} className="relative overflow-hidden rounded-2xl border border-white/15 bg-black shadow-2xl">
      <div className="relative aspect-video w-full">
        <video
          ref={videoRef}
          playsInline
          preload="metadata"
          poster={streamsData.thumbnailImage || streamsData.posterImage || undefined}
          onPlay={() => setPlaying(true)}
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
            persistProgress(true);
            if (nextEpisode && prefs.autoplayNext) setNextCountdown(5);
          }}
          onError={() => {
            setBuffering(false);
            setErrorMsg("Playback error on this server. Try switching servers or downloading.");
          }}
          onClick={togglePlay}
          className="h-full w-full cursor-pointer object-contain"
        />

        {/* Top bar */}
        <div className="pointer-events-none absolute left-0 right-0 top-0 flex items-center gap-3 bg-gradient-to-b from-black/80 to-transparent p-4">
          <Link
            href={`/details?url=${encodeURIComponent(contentUrl)}`}
            className="pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full bg-black/50 text-white hover:bg-[#E50936]"
            aria-label="Back to details"
          >
            <ArrowLeft className="h-4 w-4" />
          </Link>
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
          <div className="pointer-events-none absolute bottom-20 left-4 right-4 text-center">
            <span
              className="inline-block whitespace-pre-line rounded-lg px-3 py-1 font-semibold"
              style={{
                fontSize: `${1.05 * prefs.subtitleFontScale}rem`,
                color: prefs.subtitleColor,
                backgroundColor: `rgba(0,0,0,${prefs.subtitleBgOpacity})`,
                textShadow: "0 2px 4px #000"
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
            <div className="mt-4 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setMenuTab("servers")}>
                <Server className="h-3.5 w-3.5" /> Switch Server
              </Button>
              {currentStream.downloadUrl && (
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
          <div className="absolute bottom-20 right-4 z-20 w-72 rounded-2xl border border-white/20 bg-[#11131A]/95 p-4 shadow-2xl">
            <div className="text-[11px] font-bold uppercase text-[#FBBF24]">Up next in {nextCountdown}s</div>
            <div className="mt-1 truncate text-sm font-bold text-white">{nextEpisode.title}</div>
            <div className="mt-3 flex gap-2">
              <Link href={`/watch?url=${encodeURIComponent(contentUrl)}&ep=${encodeURIComponent(nextEpisode.id)}&title=${encodeURIComponent(title)}`}>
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

        {/* Floating Settings Menu */}
        {menuTab !== "none" && (
          <div className="absolute bottom-16 right-3 z-20 w-72 max-h-72 overflow-y-auto rounded-2xl border border-white/15 bg-[#11131A]/95 p-3 shadow-2xl backdrop-blur-xl">
            <div className="mb-2 flex items-center justify-between border-b border-white/10 pb-2 text-xs font-bold text-white">
              <span className="capitalize">{menuTab}</span>
              <button type="button" onClick={() => setMenuTab("none")} className="text-[#A1A1AA] hover:text-white">
                Close
              </button>
            </div>

            {menuTab === "servers" && (
              <div className="space-y-1">
                {streamsData.streams.map((s, i) => {
                  const playable = isBrowserPlayable(s);
                  return (
                    <button
                      key={i}
                      type="button"
                      disabled={!playable}
                      onClick={() => {
                        setCurrentStream(s);
                        setMenuTab("none");
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs ${
                        currentStream?.link === s.link
                          ? "bg-[#E50936]/20 text-white"
                          : playable
                            ? "text-[#D4D4D8] hover:bg-white/10"
                            : "opacity-45 text-[#71717A]"
                      }`}
                    >
                      <span className="truncate pr-2">{s.server}</span>
                      <span className="text-[10px] font-bold">{playable ? shortQuality(s.quality) || "PLAY" : "MKV"}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {menuTab === "subtitles" && (
              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => loadSubtitleTrack(null)}
                  className={`block w-full rounded-xl px-2.5 py-2 text-left text-xs ${!activeSub ? "bg-[#E50936]/20 text-white" : "text-[#D4D4D8] hover:bg-white/10"}`}
                >
                  Off
                </button>
                {mergedSubtitles.map((s, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => loadSubtitleTrack(s)}
                    className={`block w-full rounded-xl px-2.5 py-2 text-left text-xs ${activeSub?.url === s.url ? "bg-[#E50936]/20 text-white" : "text-[#D4D4D8] hover:bg-white/10"}`}
                  >
                    {s.label} ({s.format.toUpperCase()})
                  </button>
                ))}
              </div>
            )}

            {menuTab === "speed" && (
              <div className="space-y-1">
                {[0.5, 0.75, 1, 1.25, 1.5, 2].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => {
                      if (videoRef.current) videoRef.current.playbackRate = sp;
                      setSpeed(sp);
                      setMenuTab("none");
                    }}
                    className={`block w-full rounded-xl px-2.5 py-2 text-left text-xs ${speed === sp ? "bg-[#E50936]/20 text-white" : "text-[#D4D4D8] hover:bg-white/10"}`}
                  >
                    {sp}×
                  </button>
                ))}
              </div>
            )}

            {menuTab === "audio" && (
              <div className="space-y-1">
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
                      className={`block w-full rounded-xl px-2.5 py-2 text-left text-xs ${activeHlsTrack === t.id ? "bg-[#E50936]/20 text-white" : "text-[#D4D4D8] hover:bg-white/10"}`}
                    >
                      {t.name}
                    </button>
                  ))
                ) : (
                  <p className="text-[11px] text-[#71717A]">
                    Switch servers to change audio language for MP4 sources.
                  </p>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="space-y-2 bg-[#11131A] px-3 py-2.5">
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
          }}
          className="h-1.5 w-full cursor-pointer accent-[#E50936]"
        />
        <div className="flex flex-wrap items-center gap-2 text-xs text-white">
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
              className="inline-flex items-center gap-1 rounded-lg bg-white/5 px-2 py-1 text-[11px] font-semibold hover:bg-white/15"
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
            <button type="button" onClick={togglePip} aria-label="Picture in picture" className="rounded-lg p-1.5 hover:bg-white/10">
              <PictureInPicture2 className="h-4 w-4" />
            </button>
            <button type="button" onClick={toggleFullscreen} aria-label="Fullscreen" className="rounded-lg p-1.5 hover:bg-white/10">
              {fullscreen ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
