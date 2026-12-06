import { Directory, File, Paths } from "expo-file-system";

import { getProjects } from "@/services/database";
import { isFileInUse } from "@/services/render/activeRenders";

/**
 * What MovieCap keeps on the phone, and tidying up what it no longer needs.
 *
 * Kept (never removed here): each project's original video, thumbnail,
 * Burmese voice and exported clips.
 * Temporary (safe to remove when nothing is running): the photo picker's
 * copy of imported videos (the project has its own copy), subtitle
 * pictures made for exports, and work folders of exports, voices and
 * translations. Edited previews are re-made when needed.
 */

const projectsRoot = () => new Directory(Paths.document, "projects");

/** Cache items that are only ever temporary. */
function isTemporary(item: File | Directory): boolean {
  const name = item.name;
  if (item instanceof Directory) {
    return (
      name === "ImagePicker" ||
      name === "ImageManipulator" ||
      name === "voice-try" ||
      /^(render|dub|voice)-/.test(name)
    );
  }
  return /^ReactNative-snapshot-image.*\.png$/.test(name);
}

/** Picker folders hold files the user may have JUST picked: kept for an hour. */
const PICKER_FOLDERS = new Set(["ImagePicker", "ImageManipulator"]);
const KEEP_RECENT_MS = 60 * 60 * 1000;

/**
 * Remove a temporary item. Picker folders: only files older than an hour
 * (iOS restarts the app when photo access changes, right after picking).
 */
function removeTemporary(item: File | Directory, now: number): number {
  if (!(item instanceof Directory) || !PICKER_FOLDERS.has(item.name))
    return remove(item);
  let freed = 0;
  for (const child of item.list()) {
    if (child instanceof File) {
      const changed = child.lastModified ?? 0;
      if (now - changed > KEEP_RECENT_MS) freed += remove(child);
    } else {
      freed += removeTemporary(child, now);
    }
  }
  return freed;
}

const sizeOf = (item: File | Directory) =>
  (item instanceof Directory ? item.size : item.size) ?? 0;

function remove(item: File | Directory): number {
  // Never what a running export or preview reads or writes right now.
  if (isFileInUse(item.uri)) return 0;
  const size = sizeOf(item);
  try {
    item.delete();
    return size;
  } catch {
    return 0;
  }
}

export interface StorageUsage {
  /** Original (imported) videos. */
  originals: number;
  /** Exported videos (Recent Clips). */
  exports: number;
  /** Burmese voices (tracks and line pieces). */
  voices: number;
  /** Thumbnails and other small project files. */
  other: number;
  /** Edited previews (made again when needed). */
  previews: number;
  /** Temporary files (safe to remove). */
  temporary: number;
  /** Free space left on the phone. */
  free: number;
  /** Per project, biggest first. */
  projects: { id: string; name: string; bytes: number }[];
}

/** Sizes of everything MovieCap stores. */
export async function getStorageUsage(): Promise<StorageUsage> {
  const usage: StorageUsage = {
    originals: 0,
    exports: 0,
    voices: 0,
    other: 0,
    previews: 0,
    temporary: 0,
    free: 0,
    projects: [],
  };
  const names = new Map((await getProjects()).map((p) => [p.id, p.name]));

  const root = projectsRoot();
  if (root.exists) {
    for (const folder of root.list()) {
      if (!(folder instanceof Directory)) continue;
      let bytes = 0;
      for (const item of folder.list()) {
        const size = sizeOf(item);
        bytes += size;
        if (item instanceof Directory && item.name === "dub")
          usage.voices += size;
        else if (/^original\./.test(item.name)) usage.originals += size;
        else if (/^(edit|trimmed)-.*\.mp4$/.test(item.name))
          usage.exports += size;
        else usage.other += size;
      }
      usage.projects.push({
        id: folder.name,
        name: names.get(folder.name) ?? "(deleted project)",
        bytes,
      });
    }
  }
  usage.projects.sort((a, b) => b.bytes - a.bytes);

  for (const item of new Directory(Paths.cache).list()) {
    if (item.name === "edited-previews") usage.previews += sizeOf(item);
    else if (isTemporary(item)) usage.temporary += sizeOf(item);
  }
  try {
    usage.free = Paths.availableDiskSpace;
  } catch {
    usage.free = 0;
  }
  return usage;
}

/**
 * Remove temporary files. Call only when nothing is importing, exporting or
 * making a voice (app start, or the Storage page's Clean up button).
 * - Always: picker copies, subtitle pictures, old work folders.
 * - Folders of projects that no longer exist, and their edited previews.
 * - `previews: true` also removes every edited preview.
 * Returns the bytes freed.
 */
export async function tidyStorage(
  options: { previews?: boolean } = {},
): Promise<number> {
  let freed = 0;
  const known = new Set((await getProjects()).map((p) => p.id));

  for (const item of new Directory(Paths.cache).list()) {
    if (isTemporary(item)) freed += removeTemporary(item, Date.now());
    else if (item instanceof Directory && item.name === "edited-previews") {
      for (const folder of item.list()) {
        if (options.previews || !known.has(folder.name))
          freed += remove(folder);
      }
    }
  }

  // A project folder with no project (e.g. the app was closed mid-import
  // or mid-delete).
  const root = projectsRoot();
  if (root.exists) {
    for (const folder of root.list()) {
      if (folder instanceof Directory && !known.has(folder.name))
        freed += remove(folder);
    }
  }
  return freed;
}

/** Delete one temporary file right after it was used (errors ignored). */
export function deleteTemporaryFile(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    const file = new File(uri.startsWith("file://") ? uri : `file://${uri}`);
    if (file.exists) file.delete();
  } catch {
    // only a temporary file
  }
}

/** 1234567 -> "1.2 MB". */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}
