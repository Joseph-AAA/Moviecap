import type { EditConfig } from "@/types/edit";

import { dubForParts } from "./moveEdit.ts";

/** How many steps ↶ Undo remembers. */
export const MAX_UNDO_STEPS = 30;
/** Changes closer together than this are one step (e.g. setup on open). */
export const MERGE_MS = 400;

export interface EditHistory {
  past: EditConfig[];
  future: EditConfig[];
  lastAt: number;
}

export function emptyHistory(): EditHistory {
  return { past: [], future: [], lastAt: 0 };
}

/**
 * What Undo compares and restores: everything except AI Dub (it has its own
 * line Undo, and a finished translation must never be thrown away) and the
 * save time.
 */
function undoKey(config: EditConfig): string {
  return JSON.stringify({
    ...config,
    dub: undefined,
    aiDubEnabled: undefined,
    updatedAt: undefined,
    sourceDuration: undefined,
  });
}

/** Remember `before` when a change really changed something. */
export function recordChange(
  history: EditHistory,
  before: EditConfig,
  after: EditConfig,
  now: number,
): EditHistory {
  if (undoKey(before) === undoKey(after)) return history;
  const merge = history.past.length > 0 && now - history.lastAt < MERGE_MS;
  const past = merge ? history.past : [...history.past, before];
  return {
    past: past.slice(-MAX_UNDO_STEPS),
    future: [],
    lastAt: now,
  };
}

/**
 * AI Dub always stays as it is now. Only when the main video file changes
 * back (✋ a moved part) do its lines go back with their parts.
 */
function keepDub(target: EditConfig, current: EditConfig): EditConfig {
  return {
    ...target,
    dub:
      current.dub && target.sourceUri !== current.sourceUri
        ? dubForParts(current.dub, current, target)
        : current.dub,
    aiDubEnabled: current.aiDubEnabled,
  };
}

/** ↶ Undo: the edit to show, and the new history. null = nothing to undo. */
export function undo(
  history: EditHistory,
  current: EditConfig,
): { config: EditConfig; history: EditHistory } | null {
  const previous = history.past[history.past.length - 1];
  if (!previous) return null;
  return {
    config: keepDub(previous, current),
    history: {
      past: history.past.slice(0, -1),
      future: [...history.future, current],
      lastAt: 0,
    },
  };
}

/** ↷ Redo: the reverse of undo. null = nothing to redo. */
export function redo(
  history: EditHistory,
  current: EditConfig,
): { config: EditConfig; history: EditHistory } | null {
  const next = history.future[history.future.length - 1];
  if (!next) return null;
  return {
    config: keepDub(next, current),
    history: {
      past: [...history.past, current].slice(-MAX_UNDO_STEPS),
      future: history.future.slice(0, -1),
      lastAt: 0,
    },
  };
}
