/**
 * Choosing a project thumbnail that isn't an empty (black) picture.
 * Pure (no React Native imports) so it runs in `npm test`.
 */

/**
 * A 400 px wide JPEG of one flat colour is about 2.4 KB; a real picture,
 * even a dark scene, is 7 KB or more. Smaller than this = looks empty.
 */
export const BLANK_THUMBNAIL_BYTES = 4000;

/**
 * Times to try, in SECONDS (what expo-video's generateThumbnailsAsync
 * takes; 1000 meant "1000 s", past the end, so phones gave the last frame,
 * which is black in many videos). Order: 1 s, 3 s, then the middle; only
 * times inside the video are kept.
 */
export function thumbnailTimes(durationSeconds: number): number[] {
  const end = durationSeconds > 0 ? durationSeconds : Infinity;
  const candidates = [1, 3, Math.round((end / 2) * 10) / 10];
  const times: number[] = [];
  for (const t of candidates) {
    if (!Number.isFinite(t) || t >= end) continue;
    if (!times.includes(t)) times.push(t);
  }
  return times.length > 0 ? times : [0];
}

/** True when a saved thumbnail of this many bytes looks empty. */
export function looksBlank(bytes: number): boolean {
  return bytes < BLANK_THUMBNAIL_BYTES;
}
