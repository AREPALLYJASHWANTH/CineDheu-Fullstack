"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { collection, doc, getDoc, getDocs, setDoc, deleteDoc } from "firebase/firestore";
import { DEFAULT_USER_PREFERENCES } from "@/lib/constants";
import { getFirebaseClientDb } from "@/lib/firebase/client";
import { useAuth } from "@/lib/client/auth-context";
import { stableMediaId, stableProgressKey } from "@/lib/utils";
import type { CatalogueItem } from "@/lib/schemas/catalogue";
import {
  MAX_WATCHLIST_FOLDERS,
  cleanWatchlistFolderName,
  createWatchlistFolderId,
  normalizeWatchlistFolderIds,
  normalizeWatchlistFolders,
  watchlistFolderNameTaken,
  type WatchlistFolder
} from "@/lib/watchlist-folders";
import { toast } from "sonner";

export interface WatchlistEntry {
  stableId: string;
  title: string;
  contentUrl: string;
  posterUrl: string;
  backdropUrl: string;
  mediaType: string;
  overview: string;
  rating: string;
  quality: string;
  language: string;
  addedAt: string;
  folderIds?: string[];
}

export interface ProgressEntry {
  progressKey: string;
  mediaId: string;
  episodeId: string;
  title: string;
  subtitle: string;
  contentUrl: string;
  seriesUrl: string;
  posterUrl: string;
  backdropUrl: string;
  mediaType: string;
  positionMs: number;
  durationMs: number;
  watched?: boolean;
  updatedAt: string;
}

export interface SearchHistoryEntry {
  query: string;
  searchedAt: string;
}

export type UserPrefs = typeof DEFAULT_USER_PREFERENCES & { updatedAt?: string };

const PREFIX = "cinedheu:v2:";

function safeRead<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeWrite(key: string, val: unknown) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(val));
  } catch {
    // ignore storage quota
  }
}

interface LibraryContextValue {
  watchlist: WatchlistEntry[];
  watchlistFolders: WatchlistFolder[];
  progress: ProgressEntry[];
  searchHistory: SearchHistoryEntry[];
  prefs: UserPrefs;
  cloudSyncEnabled: boolean;
  syncConsentPending: boolean;
  isInWatchlist: (contentUrl: string) => boolean;
  toggleWatchlist: (item: Partial<CatalogueItem> & { link: string; title: string }) => void;
  removeWatchlist: (contentUrl: string) => void;
  clearWatchlist: () => void;
  createWatchlistFolder: (name: string) => string | null;
  renameWatchlistFolder: (folderId: string, name: string) => boolean;
  deleteWatchlistFolder: (folderId: string) => void;
  setWatchlistFolderMembership: (contentUrl: string, folderIds: string[]) => void;
  savePlaybackProgress: (entry: Omit<ProgressEntry, "progressKey" | "updatedAt">) => void;
  setEpisodeWatched: (entry: Omit<ProgressEntry, "progressKey" | "updatedAt">, watched: boolean) => void;
  removeProgress: (progressKey: string) => void;
  clearProgress: () => void;
  findProgress: (contentUrl: string, episodeId?: string) => ProgressEntry | null;
  findLatestProgress: (contentUrl: string) => ProgressEntry | null;
  addSearchHistory: (q: string) => void;
  removeSearchHistory: (q: string) => void;
  clearSearchHistory: () => void;
  updatePrefs: (patch: Partial<UserPrefs>) => void;
  resetAllLocal: () => void;
  exportBackup: () => void;
  importBackup: (file: File) => Promise<void>;
  enableCloudSync: (merge: boolean) => Promise<void>;
  disableCloudSync: () => void;
  declineSyncConsent: () => void;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

function mergeByTimestamp<T extends Record<string, any>>(
  local: T[],
  remote: T[],
  keyField: keyof T,
  timeField: keyof T
): T[] {
  const map = new Map<string, T>();
  for (const item of [...local, ...remote]) {
    const key = String(item[keyField] || "");
    if (!key) continue;
    const prev = map.get(key);
    if (!prev) {
      map.set(key, item);
      continue;
    }
    const prevTime = Date.parse(String(prev[timeField] || 0)) || 0;
    const curTime = Date.parse(String(item[timeField] || 0)) || 0;
    if (curTime >= prevTime) map.set(key, item);
  }
  return Array.from(map.values()).sort(
    (a, b) => (Date.parse(String(b[timeField] || 0)) || 0) - (Date.parse(String(a[timeField] || 0)) || 0)
  );
}

export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const { user, isVip, openAuthModal } = useAuth();
  const [watchlist, setWatchlist] = useState<WatchlistEntry[]>([]);
  const [progress, setProgress] = useState<ProgressEntry[]>([]);
  const [searchHistory, setSearchHistory] = useState<SearchHistoryEntry[]>([]);
  const [prefs, setPrefs] = useState<UserPrefs>(DEFAULT_USER_PREFERENCES);
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState(false);
  const [syncConsentPending, setSyncConsentPending] = useState(false);
  const watchlistFolders = normalizeWatchlistFolders(prefs.watchlistFolders);

  useEffect(() => {
    setWatchlist(safeRead<WatchlistEntry[]>("watchlist", []));
    setProgress(safeRead<ProgressEntry[]>("progress", []));
    setSearchHistory(safeRead<SearchHistoryEntry[]>("searchHistory", []));
    setPrefs({ ...DEFAULT_USER_PREFERENCES, ...safeRead<Partial<UserPrefs>>("prefs", {}) });
  }, []);

  useEffect(() => {
    if (typeof document === "undefined") return;
    document.body.classList.toggle("reduce-motion", Boolean(prefs.reduceMotion));
    document.body.classList.remove("theme-obsidian", "theme-crimson-gold", "theme-royal-noir", "theme-emerald-gold");
    const theme = isVip ? prefs.profileTheme : "obsidian";
    document.body.classList.add(`theme-${theme}`);
  }, [prefs.reduceMotion, prefs.profileTheme, isVip]);

  const syncDownAndMerge = useCallback(
    async (uid: string, merge: boolean) => {
      try {
        const db = getFirebaseClientDb();
        const [wlSnap, progSnap, prefsSnap] = await Promise.all([
          getDocs(collection(db, "users", uid, "watchlist")),
          getDocs(collection(db, "users", uid, "progress")),
          getDoc(doc(db, "users", uid, "preferences", "main")).catch(() => null)
        ]);
        const remoteWl = wlSnap.docs.map((d) => d.data() as WatchlistEntry).filter((w) => w.contentUrl);
        const remoteProg = progSnap.docs.map((d) => d.data() as ProgressEntry).filter((p) => p.contentUrl);
        if (prefsSnap?.exists()) {
          const remotePrefs = { ...DEFAULT_USER_PREFERENCES, ...(prefsSnap.data() as Partial<UserPrefs>) };
          setPrefs(remotePrefs);
          safeWrite("prefs", remotePrefs);
        }

        setWatchlist((localWl) => {
          const next = merge ? mergeByTimestamp(localWl, remoteWl, "stableId", "addedAt") : remoteWl.length ? remoteWl : localWl;
          safeWrite("watchlist", next);
          if (merge) {
            next.forEach((item) => {
              setDoc(doc(db, "users", uid, "watchlist", item.stableId), item, { merge: true }).catch(() => {});
            });
          }
          return next;
        });

        setProgress((localProg) => {
          const next = (merge ? mergeByTimestamp(localProg, remoteProg, "progressKey", "updatedAt") : remoteProg.length ? remoteProg : localProg).slice(0, 80);
          safeWrite("progress", next);
          if (merge) {
            next.forEach((p) => {
              setDoc(doc(db, "users", uid, "progress", p.progressKey), p, { merge: true }).catch(() => {});
            });
          }
          return next;
        });
      } catch {
        // ignore if offline or Firestore unavailable
      }
    },
    []
  );

  useEffect(() => {
    if (!user) {
      setCloudSyncEnabled(false);
      setSyncConsentPending(false);
      return;
    }
    const syncChoice = localStorage.getItem(`${PREFIX}sync:${user.uid}`);
    if (syncChoice === "1") {
      setCloudSyncEnabled(true);
      setSyncConsentPending(false);
      syncDownAndMerge(user.uid, true);
    } else if (syncChoice === null) {
      const hasLocal = safeRead<WatchlistEntry[]>("watchlist", []).length > 0 || safeRead<ProgressEntry[]>("progress", []).length > 0;
      if (hasLocal) {
        setSyncConsentPending(true);
      } else {
        localStorage.setItem(`${PREFIX}sync:${user.uid}`, "1");
        setCloudSyncEnabled(true);
        syncDownAndMerge(user.uid, false);
      }
    } else {
      setCloudSyncEnabled(false);
      setSyncConsentPending(false);
    }
  }, [user, syncDownAndMerge]);

  const enableCloudSync = useCallback(
    async (merge: boolean) => {
      if (!user) {
        openAuthModal({ mode: "signin", reason: "Sign in to sync your library across devices." });
        return;
      }
      localStorage.setItem(`${PREFIX}sync:${user.uid}`, "1");
      setCloudSyncEnabled(true);
      setSyncConsentPending(false);
      await syncDownAndMerge(user.uid, merge);
      toast.success("Cloud sync enabled");
    },
    [user, openAuthModal, syncDownAndMerge]
  );

  const disableCloudSync = useCallback(() => {
    if (!user) return;
    localStorage.setItem(`${PREFIX}sync:${user.uid}`, "0");
    setCloudSyncEnabled(false);
    setSyncConsentPending(false);
    toast.info("Cloud sync paused. Local library stays on this device.");
  }, [user]);

  const declineSyncConsent = useCallback(() => {
    if (!user) return;
    localStorage.setItem(`${PREFIX}sync:${user.uid}`, "0");
    setCloudSyncEnabled(false);
    setSyncConsentPending(false);
  }, [user]);

  const isInWatchlist = useCallback(
    (contentUrl: string) => watchlist.some((w) => w.contentUrl === contentUrl),
    [watchlist]
  );

  const toggleWatchlist = useCallback(
    (item: Partial<CatalogueItem> & { link: string; title: string }) => {
      const execute = () => {
        const sid = stableMediaId(item.link);
        setWatchlist((prev) => {
          const exists = prev.some((w) => w.contentUrl === item.link);
          if (exists) {
            const next = prev.filter((w) => w.contentUrl !== item.link);
            safeWrite("watchlist", next);
            if (user && cloudSyncEnabled) {
              deleteDoc(doc(getFirebaseClientDb(), "users", user.uid, "watchlist", sid)).catch(() => {});
            }
            toast.info("Removed from watchlist");
            return next;
          }
          const entry: WatchlistEntry = {
            stableId: sid,
            title: item.title,
            contentUrl: item.link,
            posterUrl: item.image || "",
            backdropUrl: item.backdrop || "",
            mediaType: item.type || "",
            overview: item.synopsis || "",
            rating: item.rating || "",
            quality: item.quality || "",
            language: item.language || "",
            addedAt: new Date().toISOString(),
            folderIds: []
          };
          const next = [entry, ...prev];
          safeWrite("watchlist", next);
          if (user && cloudSyncEnabled) {
            setDoc(doc(getFirebaseClientDb(), "users", user.uid, "watchlist", sid), entry, { merge: true }).catch(() => {});
          }
          toast.success("Added to watchlist");
          return next;
        });
      };

      // Guests must sign in to save personalized watchlist items (preserving intended action)
      if (!user) {
        openAuthModal({
          mode: "signin",
          reason: `Sign in to save "${item.title}" to your watchlist and sync across devices.`,
          onSuccess: execute
        });
        return;
      }
      execute();
    },
    [user, cloudSyncEnabled, openAuthModal]
  );

  const removeWatchlist = useCallback(
    (contentUrl: string) => {
      const sid = stableMediaId(contentUrl);
      setWatchlist((prev) => {
        const next = prev.filter((w) => w.contentUrl !== contentUrl);
        safeWrite("watchlist", next);
        return next;
      });
      if (user && cloudSyncEnabled) {
        deleteDoc(doc(getFirebaseClientDb(), "users", user.uid, "watchlist", sid)).catch(() => {});
      }
      toast.info("Removed from watchlist");
    },
    [user, cloudSyncEnabled]
  );

  const clearWatchlist = useCallback(() => {
    setWatchlist((prev) => {
      if (user && cloudSyncEnabled) {
        const db = getFirebaseClientDb();
        prev.forEach((w) => {
          deleteDoc(doc(db, "users", user.uid, "watchlist", w.stableId)).catch(() => {});
        });
      }
      return [];
    });
    safeWrite("watchlist", []);
    toast.success("Watchlist cleared");
  }, [user, cloudSyncEnabled]);

  const savePlaybackProgress = useCallback(
    (entry: Omit<ProgressEntry, "progressKey" | "updatedAt">) => {
      const key = stableProgressKey(entry.contentUrl, entry.episodeId);
      const updatedAt = new Date().toISOString();
      const { watched, ...progressFields } = entry;
      const cloudPatch: Partial<ProgressEntry> = {
        ...progressFields,
        progressKey: key,
        updatedAt
      };
      if (watched !== undefined) cloudPatch.watched = watched;

      setProgress((prev) => {
        const existing = prev.find((p) => p.progressKey === key);
        const nextEntry: ProgressEntry = { ...progressFields, progressKey: key, updatedAt };
        if (watched !== undefined) nextEntry.watched = watched;
        else if (existing?.watched !== undefined) nextEntry.watched = existing.watched;
        const filtered = prev.filter((p) => p.progressKey !== key);
        const next = [nextEntry, ...filtered].slice(0, 80);
        safeWrite("progress", next);
        return next;
      });
      if (user && cloudSyncEnabled) {
        setDoc(doc(getFirebaseClientDb(), "users", user.uid, "progress", key), cloudPatch, { merge: true }).catch(() => {});
      }
    },
    [user, cloudSyncEnabled]
  );

  const setEpisodeWatched = useCallback(
    (entry: Omit<ProgressEntry, "progressKey" | "updatedAt">, watched: boolean) => {
      const key = stableProgressKey(entry.contentUrl, entry.episodeId);
      const updatedAt = new Date().toISOString();
      setProgress((prev) => {
        const existing = prev.find((p) => p.progressKey === key);
        const nextEntry: ProgressEntry = { ...existing, ...entry, progressKey: key, watched, updatedAt };
        const filtered = prev.filter((p) => p.progressKey !== key);
        const next = [nextEntry, ...filtered].slice(0, 80);
        safeWrite("progress", next);
        return next;
      });
      if (user && cloudSyncEnabled) {
        setDoc(
          doc(getFirebaseClientDb(), "users", user.uid, "progress", key),
          { ...entry, progressKey: key, watched, updatedAt },
          { merge: true }
        ).catch(() => {});
      }
    },
    [user, cloudSyncEnabled]
  );

  const removeProgress = useCallback(
    (progressKey: string) => {
      setProgress((prev) => {
        const next = prev.filter((p) => p.progressKey !== progressKey);
        safeWrite("progress", next);
        return next;
      });
      if (user && cloudSyncEnabled) {
        deleteDoc(doc(getFirebaseClientDb(), "users", user.uid, "progress", progressKey)).catch(() => {});
      }
    },
    [user, cloudSyncEnabled]
  );

  const clearProgress = useCallback(() => {
    setProgress((prev) => {
      if (user && cloudSyncEnabled) {
        const db = getFirebaseClientDb();
        prev.forEach((p) => {
          deleteDoc(doc(db, "users", user.uid, "progress", p.progressKey)).catch(() => {});
        });
      }
      return [];
    });
    safeWrite("progress", []);
    toast.success("Continue watching history cleared");
  }, [user, cloudSyncEnabled]);

  const findProgress = useCallback(
    (contentUrl: string, episodeId = "") => {
      const key = stableProgressKey(contentUrl, episodeId);
      return progress.find((p) => p.progressKey === key) || null;
    },
    [progress]
  );

  const findLatestProgress = useCallback(
    (contentUrl: string) =>
      progress
        .filter((p) => p.contentUrl === contentUrl)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0] || null,
    [progress]
  );

  const addSearchHistory = useCallback((q: string) => {
    const clean = q.trim();
    if (clean.length < 2) return;
    setSearchHistory((prev) => {
      const next = [{ query: clean, searchedAt: new Date().toISOString() }, ...prev.filter((h) => h.query.toLowerCase() !== clean.toLowerCase())].slice(0, 12);
      safeWrite("searchHistory", next);
      return next;
    });
  }, []);

  const removeSearchHistory = useCallback((q: string) => {
    setSearchHistory((prev) => {
      const next = prev.filter((h) => h.query.toLowerCase() !== q.toLowerCase());
      safeWrite("searchHistory", next);
      return next;
    });
  }, []);

  const clearSearchHistory = useCallback(() => {
    setSearchHistory([]);
    safeWrite("searchHistory", []);
  }, []);

  const updatePrefs = useCallback(
    (patch: Partial<UserPrefs>) => {
      setPrefs((prev) => {
        const next: UserPrefs = { ...prev, ...patch, updatedAt: new Date().toISOString() };
        safeWrite("prefs", next);
        if (user && cloudSyncEnabled) {
          setDoc(doc(getFirebaseClientDb(), "users", user.uid, "preferences", "main"), next, { merge: true }).catch(() => {});
        }
        return next;
      });
    },
    [user, cloudSyncEnabled]
  );

  const createWatchlistFolder = useCallback(
    (name: string): string | null => {
      const cleanName = cleanWatchlistFolderName(name);
      if (!cleanName || watchlistFolders.length >= MAX_WATCHLIST_FOLDERS || watchlistFolderNameTaken(watchlistFolders, cleanName)) return null;
      const id = createWatchlistFolderId();
      updatePrefs({ watchlistFolders: [...watchlistFolders, { id, name: cleanName }] });
      return id;
    },
    [watchlistFolders, updatePrefs]
  );

  const renameWatchlistFolder = useCallback(
    (folderId: string, name: string): boolean => {
      const cleanName = cleanWatchlistFolderName(name);
      if (!cleanName || !watchlistFolders.some((folder) => folder.id === folderId)) return false;
      if (watchlistFolderNameTaken(watchlistFolders, cleanName, folderId)) return false;
      updatePrefs({
        watchlistFolders: watchlistFolders.map((folder) => (folder.id === folderId ? { ...folder, name: cleanName } : folder))
      });
      return true;
    },
    [watchlistFolders, updatePrefs]
  );

  const deleteWatchlistFolder = useCallback(
    (folderId: string) => {
      if (!watchlistFolders.some((folder) => folder.id === folderId)) return;
      updatePrefs({ watchlistFolders: watchlistFolders.filter((folder) => folder.id !== folderId) });

      setWatchlist((prev) => {
        let changed = false;
        const next = prev.map((item) => {
          const currentFolderIds = item.folderIds || [];
          if (!currentFolderIds.includes(folderId)) return item;
          changed = true;
          const folderIds = currentFolderIds.filter((id) => id !== folderId);
          const updated = { ...item, folderIds };
          if (user && cloudSyncEnabled && item.stableId) {
            setDoc(doc(getFirebaseClientDb(), "users", user.uid, "watchlist", item.stableId), { folderIds }, { merge: true }).catch(() => {});
          }
          return updated;
        });
        if (!changed) return prev;
        safeWrite("watchlist", next);
        return next;
      });
    },
    [watchlistFolders, updatePrefs, user, cloudSyncEnabled]
  );

  const setWatchlistFolderMembership = useCallback(
    (contentUrl: string, folderIds: string[]) => {
      const sid = stableMediaId(contentUrl);
      const validFolderIds = normalizeWatchlistFolderIds(folderIds, watchlistFolders);
      setWatchlist((prev) => {
        const target = prev.find((item) => item.contentUrl === contentUrl || item.stableId === sid);
        if (!target) return prev;
        const next = prev.map((item) =>
          item.contentUrl === contentUrl || item.stableId === sid ? { ...item, folderIds: validFolderIds } : item
        );
        safeWrite("watchlist", next);
        if (user && cloudSyncEnabled) {
          setDoc(doc(getFirebaseClientDb(), "users", user.uid, "watchlist", sid), { folderIds: validFolderIds }, { merge: true }).catch(() => {});
        }
        return next;
      });
    },
    [watchlistFolders, user, cloudSyncEnabled]
  );

  const resetAllLocal = useCallback(() => {
    setWatchlist([]);
    setProgress([]);
    setSearchHistory([]);
    setPrefs(DEFAULT_USER_PREFERENCES);
    safeWrite("watchlist", []);
    safeWrite("progress", []);
    safeWrite("searchHistory", []);
    safeWrite("prefs", DEFAULT_USER_PREFERENCES);
    toast.success("All local library data cleared");
  }, []);

  const exportBackup = useCallback(() => {
    const payload = {
      app: "NovaFilm",
      exportedAt: new Date().toISOString(),
      watchlist,
      progress,
      searchHistory,
      prefs
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `novafilm-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast.success("Backup exported");
  }, [watchlist, progress, searchHistory, prefs]);

  const importBackup = useCallback(async (file: File) => {
    try {
      const text = await file.text();
      const data = JSON.parse(text) as Record<string, unknown>;
      if (!data || typeof data !== "object") {
        throw new Error("Invalid backup structure.");
      }
      if (Array.isArray(data.watchlist)) {
        const list = data.watchlist as WatchlistEntry[];
        setWatchlist(list);
        safeWrite("watchlist", list);
      }
      if (Array.isArray(data.progress)) {
        const prog = data.progress as ProgressEntry[];
        setProgress(prog);
        safeWrite("progress", prog);
      }
      if (Array.isArray(data.searchHistory)) {
        const sh = data.searchHistory as SearchHistoryEntry[];
        setSearchHistory(sh);
        safeWrite("searchHistory", sh);
      }
      if (data.prefs && typeof data.prefs === "object") {
        const next = { ...DEFAULT_USER_PREFERENCES, ...(data.prefs as Partial<UserPrefs>) };
        setPrefs(next);
        safeWrite("prefs", next);
      }
      toast.success("Backup restored");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not read backup file.");
    }
  }, []);

  return (
    <LibraryContext.Provider
      value={{
        watchlist,
        watchlistFolders,
        progress,
        searchHistory,
        prefs,
        cloudSyncEnabled,
        syncConsentPending,
        isInWatchlist,
        toggleWatchlist,
        removeWatchlist,
        clearWatchlist,
        createWatchlistFolder,
        renameWatchlistFolder,
        deleteWatchlistFolder,
        setWatchlistFolderMembership,
        savePlaybackProgress,
        setEpisodeWatched,
        removeProgress,
        clearProgress,
        findProgress,
        findLatestProgress,
        addSearchHistory,
        removeSearchHistory,
        clearSearchHistory,
        updatePrefs,
        resetAllLocal,
        exportBackup,
        importBackup,
        enableCloudSync,
        disableCloudSync,
        declineSyncConsent
      }}
    >
      {children}
    </LibraryContext.Provider>
  );
}

export function useLibrary() {
  const ctx = useContext(LibraryContext);
  if (!ctx) throw new Error("useLibrary must be used inside LibraryProvider");
  return ctx;
}
