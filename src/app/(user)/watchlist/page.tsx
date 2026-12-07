"use client";

import React, { useState } from "react";
import Link from "next/link";
import { Bookmark, Check, Cloud, Compass, Folder, FolderPlus, Pencil, Trash2, X } from "lucide-react";
import { useAuth } from "@/lib/client/auth-context";
import { useLibrary } from "@/lib/client/library-store";
import { isSeriesType } from "@/lib/utils";
import { PosterCard } from "@/components/shared/poster-card";
import { Button } from "@/components/shared/ui";
import { MAX_FOLDER_NAME_LENGTH } from "@/lib/watchlist-folders";

export default function WatchlistPage() {
  const { user, openAuthModal } = useAuth();
  const {
    watchlist,
    watchlistFolders,
    clearWatchlist,
    cloudSyncEnabled,
    enableCloudSync,
    createWatchlistFolder,
    renameWatchlistFolder,
    deleteWatchlistFolder,
    setWatchlistFolderMembership
  } = useLibrary();
  const [filter, setFilter] = useState<"all" | "movie" | "series">("all");
  const [folderFilter, setFolderFilter] = useState<string>("all");
  const [newFolderName, setNewFolderName] = useState("");
  const [folderError, setFolderError] = useState("");
  const [editingFolderId, setEditingFolderId] = useState<string | null>(null);
  const [editingFolderName, setEditingFolderName] = useState("");
  const [confirmDeleteFolderId, setConfirmDeleteFolderId] = useState<string | null>(null);

  if (!user) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-white/15 bg-[#11131A] p-8 text-center">
        <Bookmark className="mx-auto mb-3 h-10 w-10 text-[#E50936]" />
        <h1 className="font-display text-2xl font-extrabold text-white">Sign in for Cloud Watchlist</h1>
        <p className="mt-2 text-xs leading-relaxed text-[#A1A1AA]">
          Guest browsing is read-only. Sign in to save titles to your synced cloud watchlist across web and Android.
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button onClick={() => openAuthModal({ mode: "signin", reason: "Sign in to access your watchlist." })}>
            Sign in
          </Button>
          <Link href="/browse">
            <Button variant="secondary">
              <Compass className="h-4 w-4" /> Browse Catalogue
            </Button>
          </Link>
        </div>
      </div>
    );
  }

  const knownFolderIds = new Set(watchlistFolders.map((folder) => folder.id));
  const folderIdsOf = (item: { folderIds?: string[] }) => (item.folderIds || []).filter((id) => knownFolderIds.has(id));
  const typeFiltered = watchlist.filter((w) => {
    const series = isSeriesType(w.mediaType);
    return filter === "all" ? true : filter === "series" ? series : !series;
  });
  const filteredWatchlist = typeFiltered.filter((w) => {
    const folderIds = folderIdsOf(w);
    if (folderFilter === "all") return true;
    if (folderFilter === "unfiled") return folderIds.length === 0;
    return folderIds.includes(folderFilter);
  });

  const createFolder = () => {
    const name = newFolderName.trim();
    if (!name) {
      setFolderError("Enter a folder name.");
      return;
    }
    const id = createWatchlistFolder(name);
    if (!id) {
      setFolderError(`Choose a unique folder name (${MAX_FOLDER_NAME_LENGTH} characters maximum).`);
      return;
    }
    setFolderFilter(id);
    setNewFolderName("");
    setFolderError("");
  };

  const startRename = (folderId: string, name: string) => {
    setEditingFolderId(folderId);
    setEditingFolderName(name);
    setFolderError("");
    setConfirmDeleteFolderId(null);
  };

  const saveRename = (folderId: string) => {
    if (!renameWatchlistFolder(folderId, editingFolderName)) {
      setFolderError(`Choose a non-empty unique name (${MAX_FOLDER_NAME_LENGTH} characters maximum).`);
      return;
    }
    setEditingFolderId(null);
    setEditingFolderName("");
    setFolderError("");
  };

  const removeFolder = (folderId: string) => {
    deleteWatchlistFolder(folderId);
    if (folderFilter === folderId) setFolderFilter("all");
    if (editingFolderId === folderId) setEditingFolderId(null);
    setConfirmDeleteFolderId(null);
    setFolderError("");
  };

  const toggleMembership = (contentUrl: string, currentIds: string[], folderId: string, checked: boolean) => {
    const next = checked ? [...currentIds, folderId] : currentIds.filter((id) => id !== folderId);
    setWatchlistFolderMembership(contentUrl, Array.from(new Set(next)));
  };

  return (
    <div className="space-y-6">
      {!cloudSyncEnabled && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#F59E0B]/30 bg-[#F59E0B]/10 p-3 text-xs text-[#FCD34D]">
          <span className="flex items-center gap-2">
            <Cloud className="h-4 w-4" /> Cloud sync is off. Watchlist changes are local only.
          </span>
          <Button size="sm" variant="secondary" onClick={() => enableCloudSync(true)}>
            Enable Cloud Sync
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-[#E50936]">Your Library</span>
          <h1 className="font-display text-2xl font-extrabold text-white">Watchlist</h1>
          <p className="text-xs text-[#A1A1AA]">
            {watchlist.length} saved titles · {watchlistFolders.length} private folders
          </p>
        </div>
        {watchlist.length > 0 && (
          <Button size="sm" variant="danger" onClick={clearWatchlist}>
            <Trash2 className="h-3.5 w-3.5" /> Clear Watchlist
          </Button>
        )}
      </div>

      <section className="space-y-3 rounded-2xl border border-white/10 bg-[#11131A] p-4">
        <div className="flex items-center gap-2">
          <Folder className="h-4 w-4 text-[#E50936]" />
          <h2 className="text-sm font-bold text-white">Custom Folders</h2>
          <span className="text-[10px] text-[#71717A]">Private · no sharing links</span>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createFolder();
          }}
          className="flex flex-wrap gap-2"
        >
          <input
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            maxLength={MAX_FOLDER_NAME_LENGTH}
            placeholder="Create a folder, e.g. Weekend Binge"
            aria-label="New folder name"
            className="h-10 min-w-0 flex-1 rounded-xl border border-white/10 bg-[#181B25] px-3.5 text-sm text-white focus:border-[#E50936] focus:outline-none"
          />
          <Button type="submit" size="sm"><FolderPlus className="h-3.5 w-3.5" /> Create Folder</Button>
        </form>
        {folderError && <p className="text-xs text-red-300">{folderError}</p>}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setFolderFilter("all")}
            aria-pressed={folderFilter === "all"}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${folderFilter === "all" ? "bg-[#E50936] text-white" : "border border-white/10 bg-[#0A0A0D] text-[#A1A1AA]"}`}
          >
            All ({watchlist.length})
          </button>
          <button
            type="button"
            onClick={() => setFolderFilter("unfiled")}
            aria-pressed={folderFilter === "unfiled"}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${folderFilter === "unfiled" ? "bg-[#E50936] text-white" : "border border-white/10 bg-[#0A0A0D] text-[#A1A1AA]"}`}
          >
            Unfiled ({watchlist.filter((w) => !folderIdsOf(w).length).length})
          </button>
        </div>

        {watchlistFolders.length > 0 && (
          <div className="space-y-2 border-t border-white/10 pt-3">
            {watchlistFolders.map((folder) => {
              const assignedCount = watchlist.filter((w) => folderIdsOf(w).includes(folder.id)).length;
              const editing = editingFolderId === folder.id;
              const confirmingDelete = confirmDeleteFolderId === folder.id;
              return (
                <div key={folder.id} className="flex min-w-0 flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#181B25] p-2">
                  {editing ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        saveRename(folder.id);
                      }}
                      className="flex min-w-0 flex-1 flex-wrap gap-2"
                    >
                      <input
                        value={editingFolderName}
                        onChange={(e) => setEditingFolderName(e.target.value)}
                        maxLength={MAX_FOLDER_NAME_LENGTH}
                        aria-label={`Rename ${folder.name}`}
                        className="h-9 min-w-0 flex-1 rounded-lg border border-white/10 bg-[#0A0A0D] px-3 text-xs text-white"
                      />
                      <Button type="submit" size="sm"><Check className="h-3.5 w-3.5" /> Save</Button>
                      <button type="button" onClick={() => setEditingFolderId(null)} className="rounded-lg px-2 py-1 text-xs text-[#A1A1AA]">
                        Cancel
                      </button>
                    </form>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => setFolderFilter(folder.id)}
                        aria-pressed={folderFilter === folder.id}
                        className={`min-w-0 flex-1 truncate rounded-lg px-2 py-1.5 text-left text-xs font-semibold ${folderFilter === folder.id ? "text-[#E50936]" : "text-white hover:text-[#E50936]"}`}
                      >
                        {folder.name} <span className="text-[#71717A]">({assignedCount})</span>
                      </button>
                      <button type="button" onClick={() => startRename(folder.id, folder.name)} aria-label={`Rename folder ${folder.name}`} className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-white">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      {confirmingDelete ? (
                        <>
                          <button type="button" onClick={() => removeFolder(folder.id)} className="rounded-lg px-2 py-1 text-[11px] font-bold text-red-300 hover:bg-red-500/10">
                            Confirm delete
                          </button>
                          <button type="button" onClick={() => setConfirmDeleteFolderId(null)} className="rounded-lg p-1.5 text-[#A1A1AA]">
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </>
                      ) : (
                        <button type="button" onClick={() => setConfirmDeleteFolderId(folder.id)} aria-label={`Delete folder ${folder.name}`} className="rounded-lg p-1.5 text-[#A1A1AA] hover:text-red-300">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {watchlist.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {(["all", "movie", "series"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold capitalize ${
                filter === k ? "bg-[#E50936] text-white" : "border border-white/10 bg-[#11131A] text-[#A1A1AA]"
              }`}
            >
              {k}
            </button>
          ))}
        </div>
      )}

      {filteredWatchlist.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-white/15 bg-[#11131A] p-10 text-center">
          <p className="text-sm font-bold text-white">{watchlist.length === 0 ? "Your watchlist is empty" : "No titles match these filters"}</p>
          <p className="mt-1 text-xs text-[#71717A]">
            {watchlist.length === 0 ? "Tap the bookmark icon on any movie or series card to add it here." : "Choose another folder, type, or restore hidden filters."}
          </p>
          {watchlist.length === 0 && (
            <Link href="/browse" className="mt-4 inline-block"><Button size="sm">Browse Catalogue</Button></Link>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-7">
          {filteredWatchlist.map((w) => {
            const currentIds = folderIdsOf(w);
            return (
              <div key={w.stableId || w.contentUrl} className="min-w-0">
                <PosterCard
                  item={{
                    id: w.stableId,
                    title: w.title,
                    link: w.contentUrl,
                    image: w.posterUrl,
                    backdrop: w.backdropUrl,
                    type: w.mediaType,
                    quality: w.quality,
                    language: w.language,
                    views: "",
                    uploadTime: "",
                    isPinned: false,
                    seasonTag: "",
                    episodeTag: "",
                    rating: w.rating,
                    source: ""
                  }}
                />
                {watchlistFolders.length > 0 ? (
                  <details className="mt-1 rounded-lg border border-white/10 bg-[#11131A] p-1.5">
                    <summary className="cursor-pointer truncate text-[9px] font-semibold text-[#A1A1AA] hover:text-white">
                      Folders{currentIds.length ? ` (${currentIds.length})` : ""}
                    </summary>
                    <div className="mt-1 space-y-1">
                      {watchlistFolders.map((folder) => (
                        <label key={folder.id} className="flex min-w-0 items-center gap-1.5 text-[10px] text-[#D4D4D8]">
                          <input
                            type="checkbox"
                            checked={currentIds.includes(folder.id)}
                            onChange={(e) => toggleMembership(w.contentUrl, currentIds, folder.id, e.target.checked)}
                            className="h-3 w-3 flex-none accent-[#E50936]"
                          />
                          <span className="truncate">{folder.name}</span>
                        </label>
                      ))}
                    </div>
                  </details>
                ) : (
                  <p className="mt-1 text-center text-[9px] text-[#71717A]">Create a folder to organize</p>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
