/**
 * Shared subtitle rules, so the Edit page preview and the exported video
 * match. Pure (no React Native imports).
 */

/** Subtitles never take more than two lines (long ones shrink a little). */
export const SUBTITLE_MAX_LINES = 2;

/** Default bottom edge of the subtitles: 95% down the picture. */
export const DEFAULT_SUBTITLE_Y = 0.95;

/** Keep subtitles inside the picture (bottom edge 20%–98% down). */
export function clampSubtitleY(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SUBTITLE_Y;
  return Math.round(Math.max(0.2, Math.min(0.98, value)) * 1000) / 1000;
}
