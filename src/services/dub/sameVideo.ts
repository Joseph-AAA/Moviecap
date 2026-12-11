/**
 * "Same video again": when a video MovieCap already translated is imported
 * again, its Burmese lines (and voice pieces) are reused instead of asking
 * Gemini again. Pure matching rules, so they run in `npm test`; copying the
 * files lives in sameVideoStore.ts.
 */
import type { DubTrack, EditConfig } from "../../types/edit.ts";

export interface SameVideoCandidate {
  id: string;
  duration: number;
  fileSize: number;
  config: EditConfig | null;
}

export type SameVideoMatch = SameVideoCandidate & {
  config: EditConfig & { dub: DubTrack };
};

/** Saved lengths this close count as the same video (same file = same length). */
const DURATION_TOLERANCE = 1;

/**
 * The most recently edited OTHER project with the same video (same file
 * size and length) whose AI Dub has lines of the wanted kind, or null.
 */
export function pickSameVideo(
  target: { id: string; duration: number; fileSize: number },
  candidates: SameVideoCandidate[],
  mode: "dialogue" | "recap",
): SameVideoMatch | null {
  const matches = candidates.filter(
    (c): c is SameVideoMatch =>
      c.id !== target.id &&
      target.fileSize > 0 &&
      c.fileSize === target.fileSize &&
      Math.abs(c.duration - target.duration) <= DURATION_TOLERANCE &&
      !!c.config?.dub &&
      c.config.dub.segments.length > 0 &&
      (c.config.dub.mode ?? "dialogue") === mode &&
      // Only Burmese lines are used again (an English story never is).
      !c.config.dub.storyLanguage,
  );
  matches.sort((a, b) =>
    (b.config.updatedAt ?? "").localeCompare(a.config.updatedAt ?? ""),
  );
  return matches[0] ?? null;
}
