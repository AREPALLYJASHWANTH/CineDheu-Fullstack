export interface WatchlistFolder {
  id: string;
  name: string;
}

export const MAX_WATCHLIST_FOLDERS = 50;
export const MAX_FOLDER_NAME_LENGTH = 60;

function clean(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function cleanWatchlistFolderName(value: unknown): string {
  return clean(value).replace(/\s+/g, " ").slice(0, MAX_FOLDER_NAME_LENGTH);
}

export function normalizeWatchlistFolders(value: unknown): WatchlistFolder[] {
  if (!Array.isArray(value)) return [];
  const seenIds = new Set<string>();
  const seenNames = new Set<string>();
  const folders: WatchlistFolder[] = [];

  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const candidate = raw as Partial<WatchlistFolder>;
    const id = clean(candidate.id);
    const name = cleanWatchlistFolderName(candidate.name);
    if (!id || !name || seenIds.has(id) || seenNames.has(name.toLowerCase())) continue;
    seenIds.add(id);
    seenNames.add(name.toLowerCase());
    folders.push({ id, name });
    if (folders.length >= MAX_WATCHLIST_FOLDERS) break;
  }
  return folders;
}

export function watchlistFolderNameTaken(folders: WatchlistFolder[], name: unknown, exceptId?: string): boolean {
  const normalizedName = cleanWatchlistFolderName(name).toLowerCase();
  if (!normalizedName) return false;
  return normalizeWatchlistFolders(folders).some(
    (folder) => folder.name.toLowerCase() === normalizedName && folder.id !== exceptId
  );
}

export function normalizeWatchlistFolderIds(folderIds: unknown, folders: WatchlistFolder[]): string[] {
  if (!Array.isArray(folderIds)) return [];
  const validIds = new Set(normalizeWatchlistFolders(folders).map((folder) => folder.id));
  return Array.from(new Set(folderIds.map(clean).filter((id) => id && validIds.has(id)))).slice(0, MAX_WATCHLIST_FOLDERS);
}

export function createWatchlistFolderId(): string {
  const random =
    typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
  return `folder_${random}`;
}
