import { describe, expect, it } from "vitest";
import {
  MAX_FOLDER_NAME_LENGTH,
  cleanWatchlistFolderName,
  normalizeWatchlistFolderIds,
  normalizeWatchlistFolders,
  watchlistFolderNameTaken,
  type WatchlistFolder
} from "@/lib/watchlist-folders";

const folders: WatchlistFolder[] = [
  { id: "folder_1", name: "Weekend Binge" },
  { id: "folder_2", name: "Top Anime" },
  { id: "folder_3", name: "Watch Later" }
];

describe("custom watchlist folders", () => {
  it("handles missing and legacy folder data safely", () => {
    expect(normalizeWatchlistFolders(undefined)).toEqual([]);
    expect(normalizeWatchlistFolders(null)).toEqual([]);
    expect(normalizeWatchlistFolders({})).toEqual([]);
    expect(normalizeWatchlistFolders(["bad", null, { id: "", name: "x" }, { id: "x", name: "" }])).toEqual([]);
    expect(normalizeWatchlistFolderIds(undefined, folders)).toEqual([]);
  });

  it("trims and bounds names and prevents duplicate IDs and case-insensitive duplicate names", () => {
    expect(cleanWatchlistFolderName("  Weekend   Binge  ")).toBe("Weekend Binge");
    expect(cleanWatchlistFolderName("x".repeat(MAX_FOLDER_NAME_LENGTH + 10))).toHaveLength(MAX_FOLDER_NAME_LENGTH);
    expect(
      normalizeWatchlistFolders([
        ...folders,
        { id: "folder_1", name: "Different" },
        { id: "folder_4", name: "weekend binge" },
        { id: "folder_5", name: " New Folder " }
      ])
    ).toEqual([...folders, { id: "folder_5", name: "New Folder" }]);
  });

  it("checks name conflicts while allowing the currently renamed folder", () => {
    expect(watchlistFolderNameTaken(folders, "weekend binge")).toBe(true);
    expect(watchlistFolderNameTaken(folders, " WEEKEND   BINGE ")).toBe(true);
    expect(watchlistFolderNameTaken(folders, "Weekend Binge", "folder_1")).toBe(false);
    expect(watchlistFolderNameTaken(folders, "Weekend Binge", "folder_2")).toBe(true);
    expect(watchlistFolderNameTaken(folders, "New Collection")).toBe(false);
    expect(watchlistFolderNameTaken(folders, "")).toBe(false);
  });

  it("keeps only known folder IDs, removes orphans, and deduplicates membership", () => {
    expect(
      normalizeWatchlistFolderIds(
        ["folder_1", "folder_1", "orphan", "folder_3", "", "folder_2", null, 3],
        folders
      )
    ).toEqual(["folder_1", "folder_3", "folder_2"]);
  });

  it("treats titles without folderIds as unfiled and does not mutate existing folders", () => {
    const original = [...folders];
    expect(normalizeWatchlistFolderIds(undefined, folders)).toEqual([]);
    expect(normalizeWatchlistFolders(folders)).toEqual(folders);
    expect(folders).toEqual(original);
  });
});
