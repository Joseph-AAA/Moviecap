import type { EditConfig, VideoPart } from "@/types/edit";

/** A split closer than this to the video's edge or another split is refused. */
export const MIN_PART_LENGTH = 0.3;

let idCounter = 0;
function newPartId(): string {
  idCounter += 1;
  return `part-${Date.now().toString(36)}-${idCounter}`;
}

/** The main video's parts, in order. No split yet = one part, the whole video. */
export function partsOf(config: EditConfig | null | undefined): VideoPart[] {
  if (!config) return [];
  const parts = config.parts;
  if (parts && parts.length > 0) return parts;
  return [{ id: "part-whole", start: 0, end: config.sourceDuration }];
}

/** Index of the part that plays at `time` (the last part at the very end). */
export function partIndexAt(parts: VideoPart[], time: number): number {
  if (parts.length === 0) return -1;
  const index = parts.findIndex((p) => time >= p.start && time < p.end);
  return index === -1 ? (time < parts[0].start ? 0 : parts.length - 1) : index;
}

/** The times where the video is split (between parts). */
export function splitTimes(parts: VideoPart[]): number[] {
  return parts.slice(1).map((p) => p.start);
}

/**
 * ✂ Split the part under `time` into two there. Returns null when `time` is
 * too close to the video's edge or to another split.
 */
export function splitAt(config: EditConfig, time: number): EditConfig | null {
  const parts = partsOf(config);
  const index = partIndexAt(parts, time);
  if (index === -1) return null;
  const part = parts[index];
  if (
    time - part.start < MIN_PART_LENGTH ||
    part.end - time < MIN_PART_LENGTH
  ) {
    return null;
  }
  const first: VideoPart = { ...part, id: newPartId(), end: time };
  const second: VideoPart = { ...part, id: newPartId(), start: time };
  return {
    ...config,
    parts: [...parts.slice(0, index), first, second, ...parts.slice(index + 1)],
  };
}

/** ⇋ Mirror on/off for the part under `time` (no split: the whole video). */
export function toggleMirrorAt(config: EditConfig, time: number): EditConfig {
  const parts = partsOf(config);
  const index = partIndexAt(parts, time);
  if (index === -1) return config;
  return {
    ...config,
    parts: parts.map((p, i) => (i === index ? { ...p, mirror: !p.mirror } : p)),
  };
}

/** The mirrored stretches (source times), next-door parts joined. */
export function mirroredRanges(
  config: EditConfig | null | undefined,
): { start: number; end: number }[] {
  const ranges: { start: number; end: number }[] = [];
  for (const p of partsOf(config)) {
    if (!p.mirror) continue;
    const last = ranges[ranges.length - 1];
    if (last && Math.abs(last.end - p.start) < 0.001) last.end = p.end;
    else ranges.push({ start: p.start, end: p.end });
  }
  return ranges;
}

const fix = (n: number) => String(Math.round(n * 1000) / 1000);

/**
 * FFmpeg filter that flips the mirrored stretches of a picture whose time 0
 * is source time `rangeStart` and that lasts `duration` s. The whole picture
 * mirrored: a plain hflip; only some parts: a flipped copy laid over those
 * times. null when nothing in the range is mirrored.
 */
export function buildMirrorFilter(
  ranges: { start: number; end: number }[],
  rangeStart: number,
  duration: number,
  input: string,
  output: string,
): string | null {
  const spans = ranges
    .map((r) => ({
      from: Math.max(0, r.start - rangeStart),
      to: Math.min(duration, r.end - rangeStart),
    }))
    .filter((s) => s.to - s.from > 0.001);
  if (spans.length === 0) return null;
  if (
    spans.length === 1 &&
    spans[0].from <= 0.001 &&
    spans[0].to >= duration - 0.001
  ) {
    return `[${input}]hflip[${output}]`;
  }
  const enable = spans
    .map((s) => `between(t,${fix(s.from)},${fix(s.to)})`)
    .join("+");
  return (
    `[${input}]split[mirA][mirB];[mirB]hflip[mirF];` +
    `[mirA][mirF]overlay=eof_action=pass:enable='${enable}'[${output}]`
  );
}
