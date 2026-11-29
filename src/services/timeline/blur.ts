/**
 * Blur Tool logic (pure, type-only imports, unit-tested with `node --test`).
 *
 * A blur is a rectangle on the picture (x/y/width/height as FRACTIONS of the
 * video frame, so it fits any output size) shown from `start` to `end`
 * seconds. Nothing is ever blurred automatically; Default / My Default /
 * Unapply never touch blur regions.
 */

import type { BlurRegion, EditConfig } from "@/types/edit";

/** Strength choices -> stored intensity (1..10). */
export const BLUR_STRENGTHS = [
  { label: "Light", intensity: 3 },
  { label: "Medium", intensity: 5 },
  { label: "Strong", intensity: 7 },
  { label: "Max", intensity: 10 },
] as const;
export const DEFAULT_BLUR_INTENSITY = 7;

/** Smallest box: 4% of the frame in each direction. */
export const MIN_BLUR_SIZE = 0.04;
/** Shortest time range a blur can have (seconds). */
export const MIN_BLUR_SECONDS = 0.5;

/** Colours that tell blurs apart on the video and the blur timeline. */
export const BLUR_COLORS = ["#22D3EE", "#F472B6", "#A3E635", "#FBBF24", "#818CF8", "#FB7185"];

export function blurColor(region: BlurRegion): string {
  const n = region.number ?? 1;
  return BLUR_COLORS[(n - 1) % BLUR_COLORS.length];
}

export function blurName(region: BlurRegion): string {
  return `Blur ${region.number ?? 1}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/** Keep a box inside the frame and at least MIN_BLUR_SIZE big. */
export function clampBox(box: Pick<BlurRegion, "x" | "y" | "width" | "height">) {
  const width = clamp(box.width, MIN_BLUR_SIZE, 1);
  const height = clamp(box.height, MIN_BLUR_SIZE, 1);
  return {
    x: round(clamp(box.x, 0, 1 - width)),
    y: round(clamp(box.y, 0, 1 - height)),
    width: round(width),
    height: round(height),
  };
}

/** Keep a time range inside the video and at least MIN_BLUR_SECONDS long. */
export function clampTimes(start: number, end: number, duration: number) {
  const s = clamp(start, 0, Math.max(0, duration - MIN_BLUR_SECONDS));
  const e = clamp(end, s + MIN_BLUR_SECONDS, duration);
  return { start: round(s, 3), end: round(e, 3) };
}

/**
 * Tap "Blur Tool": a new blur as a wide band at the bottom of the picture
 * (where original subtitles usually are), for the whole video.
 */
export function addBlur(config: EditConfig, now: Date = new Date()): { config: EditConfig; id: string } {
  const number = Math.max(0, ...config.custom.blurs.map((b) => b.number ?? 0)) + 1;
  const id = `blur-${now.getTime().toString(36)}-${number}`;
  const region: BlurRegion = {
    id,
    number,
    start: 0,
    end: round(config.sourceDuration, 3),
    x: 0.05,
    y: 0.8,
    width: 0.9,
    height: 0.12,
    intensity: DEFAULT_BLUR_INTENSITY,
    shape: "rectangle",
  };
  return {
    id,
    config: {
      ...config,
      custom: { ...config.custom, blurs: [...config.custom.blurs, region] },
      updatedAt: now.toISOString(),
    },
  };
}

/** Change one blur (box and/or times are clamped to stay valid). */
export function updateBlur(
  config: EditConfig,
  id: string,
  patch: Partial<Omit<BlurRegion, "id" | "number">>,
  now: Date = new Date(),
): EditConfig {
  return {
    ...config,
    custom: {
      ...config.custom,
      blurs: config.custom.blurs.map((b) => {
        if (b.id !== id) return b;
        const merged = { ...b, ...patch };
        return {
          ...merged,
          ...clampBox(merged),
          ...clampTimes(merged.start, merged.end, config.sourceDuration),
          intensity: clamp(Math.round(merged.intensity), 1, 10),
        };
      }),
    },
    updatedAt: now.toISOString(),
  };
}

export function deleteBlur(config: EditConfig, id: string, now: Date = new Date()): EditConfig {
  return {
    ...config,
    custom: { ...config.custom, blurs: config.custom.blurs.filter((b) => b.id !== id) },
    updatedAt: now.toISOString(),
  };
}

/** Blurs visible at a moment. */
export function activeBlursAt(regions: BlurRegion[], time: number): BlurRegion[] {
  return regions.filter((b) => time >= b.start && time < b.end);
}

/**
 * Lane packing for the blur timeline: each blur goes into the FIRST row
 * where it doesn't overlap another blur in time, so rows are only added
 * when blurs really overlap. Returns blur id -> row index (0 = top).
 */
export function blurLanes(regions: BlurRegion[]): Record<string, number> {
  const laneEnds: number[] = [];
  const lanes: Record<string, number> = {};
  const ordered = [...regions].sort((a, b) => a.start - b.start || (a.number ?? 0) - (b.number ?? 0));

  for (const region of ordered) {
    let lane = laneEnds.findIndex((end) => end <= region.start + 1e-6);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(region.end);
    } else {
      laneEnds[lane] = region.end;
    }
    lanes[region.id] = lane;
  }
  return lanes;
}

/** Number of rows the blur timeline needs. */
export function blurLaneCount(regions: BlurRegion[]): number {
  const lanes = Object.values(blurLanes(regions));
  return lanes.length === 0 ? 0 : Math.max(...lanes) + 1;
}

function even(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded - (rounded % 2);
}

/**
 * FFmpeg filter chain that blurs every region on a video of width x height
 * whose output time 0 is source time `rangeStart`. Each region: crop the
 * box, Gaussian-blur it, overlay it back only during its time range.
 * Returns null when nothing in the range needs blurring.
 *
 * Uses crop / scale / avgblur / overlay / split, all in the bundled FFmpeg build.
 */
/**
 * Size (px on a 720-wide picture) that each averaged cell covers.
 * Light 13 px (the earlier "Max"), Medium 33 px (2.5x), Strong 46 px (3.5x),
 * Max 52 px (4x).
 */
export function blurCellSize(intensity: number): number {
  const level = clamp(intensity, 1, 10);
  if (level >= 10) return 52;
  if (level >= 7) return 46;
  if (level >= 5) return 33;
  return 13;
}

export function buildBlurFilter(
  regions: BlurRegion[],
  width: number,
  height: number,
  rangeStart: number,
  rangeEnd: number,
  input: string,
  output: string,
): string | null {
  const visible = regions.filter((b) => b.end > rangeStart && b.start < rangeEnd);
  if (visible.length === 0) return null;

  // Strength scales with picture size so previews (480 px) and exports
  // (full size) look the same.
  const sizeScale = width / 720;
  const parts: string[] = [];
  let current = input;

  visible.forEach((b, i) => {
    const w = even(b.width * width);
    const h = even(b.height * height);
    const x = even(clamp(b.x * width, 0, width - w));
    const y = even(clamp(b.y * height, 0, height - h));
    // Shrink the area (averaging away detail), soften it, then stretch it
    // back smoothly. Never fewer than 8 px per side: shrinking a thin band
    // to 2 rows made it look like two separate layers.
    const cell = Math.max(2, blurCellSize(b.intensity) * sizeScale);
    const tw = Math.min(w, Math.max(8, even(w / cell)));
    const th = Math.min(h, Math.max(8, even(h / cell)));
    // Soften with avgblur twice (smooth, like a Gaussian). NOT gblur: on a
    // small picture gblur paints bright GREEN bars along the edge.
    const soften = ",avgblur=sizeX=1:sizeY=1,avgblur=sizeX=1:sizeY=1";
    const from = round(Math.max(0, b.start - rangeStart), 3);
    const to = round(Math.min(rangeEnd, b.end) - rangeStart, 3);
    const next = i === visible.length - 1 ? output : `bl${i}`;

    parts.push(
      `[${current}]split[bb${i}][bc${i}]`,
      `[bc${i}]crop=${w}:${h}:${x}:${y},scale=${tw}:${th}:flags=area${soften},scale=${w}:${h}:flags=bicubic[bg${i}]`,
      `[bb${i}][bg${i}]overlay=${x}:${y}:enable='between(t,${from},${to})'[${next}]`,
    );
    current = next;
  });

  return parts.join(";");
}
