import type { EditConfig, VideoPart } from "@/types/edit";
import { playedSeconds, playedToSource, type SlowPart } from "./stretch.ts";

/** A split closer than this to the video's edge or another split is refused. */
export const MIN_PART_LENGTH = 0.3;

const fix = (n: number) => String(Math.round(n * 1000) / 1000);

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
  // Not inside a shortened (removed) piece of the part.
  const keptFrom = part.start + (part.cutStart ?? 0);
  const keptTo = part.end - (part.cutEnd ?? 0);
  if (
    !part.deleted &&
    (time - keptFrom < MIN_PART_LENGTH || keptTo - time < MIN_PART_LENGTH)
  ) {
    return null;
  }
  const first: VideoPart = { ...part, id: newPartId(), end: time, cutEnd: 0 };
  const second: VideoPart = {
    ...part,
    id: newPartId(),
    start: time,
    cutStart: 0,
  };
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

/** 🔊 Sound on/off for the part under `time` (no split: the whole video). */
export function toggleSoundAt(config: EditConfig, time: number): EditConfig {
  const parts = partsOf(config);
  const index = partIndexAt(parts, time);
  if (index === -1) return config;
  return {
    ...config,
    parts: parts.map((p, i) => {
      if (i !== index) return p;
      if (!p.sound) return { ...p, sound: true };
      const { sound: _off, ...rest } = p;
      return rest;
    }),
  };
}

/**
 * The original sound per part (source times, kept video only): volume null
 * (= the main Original volume) where 🔊 Sound is on, 0 (silent) where it
 * is off. `soundOnlyOn`: the video has a Burmese voice or your own audio,
 * so the original is heard ONLY on parts with Sound on. Otherwise (a plain
 * video) it plays everywhere until some part has Sound on.
 */
export function partVolumeRanges(
  config: EditConfig | null | undefined,
  soundOnlyOn = false,
): { start: number; end: number; volume: number | null }[] {
  return partVolumesOf(partsOf(config), soundOnlyOn);
}

/** partVolumeRanges for a list of parts. */
export function partVolumesOf(
  parts: VideoPart[],
  soundOnlyOn = false,
): { start: number; end: number; volume: number | null }[] {
  const kept = parts.filter((p) => !p.deleted);
  if (!soundOnlyOn && !kept.some((p) => p.sound)) return [];
  return kept
    .map((p) => ({ ...keptSpan(p), volume: p.sound ? null : 0 }))
    .filter((r) => r.to - r.from > 0.001)
    .map((r) => ({ start: r.from, end: r.to, volume: r.volume }));
}

/** The original sound's volume at source time `time`. */
export function originalVolumeAt(
  ranges: { start: number; end: number; volume: number | null }[],
  time: number,
  main: number,
): number {
  const r = ranges.find((x) => time >= x.start && time < x.end);
  return r && r.volume != null ? r.volume : main;
}

/**
 * FFmpeg volume filter for the original sound: `main` everywhere, and each
 * range's own volume inside it (null = main; times on the filter's clock).
 */
export function buildOriginalVolumeFilter(
  main: number,
  ranges: { start: number; end: number; volume: number | null }[],
): string {
  const list = ranges.filter(
    (r) => r.end - r.start > 0.001 && r.volume != null && r.volume !== main,
  );
  if (list.length === 0) return `volume=${fix(main)}`;
  const expr = list.reduceRight(
    (rest, r) =>
      `if(between(t,${fix(r.start)},${fix(r.end)}),${fix(r.volume ?? main)},${rest})`,
    fix(main),
  );
  return `volume='${expr}':eval=frame`;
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

/** Where a part's kept picture starts and ends (inside its blue handles). */
export function keptSpan(part: VideoPart): { from: number; to: number } {
  return {
    from: part.start + (part.cutStart ?? 0),
    to: part.end - (part.cutEnd ?? 0),
  };
}

/**
 * Move a part's blue handle: `side` "start" or "end" to source time `time`.
 * The part always keeps at least MIN_PART_LENGTH.
 */
export function setPartEdge(
  config: EditConfig,
  partId: string,
  side: "start" | "end",
  time: number,
): EditConfig {
  const parts = partsOf(config);
  return {
    ...config,
    parts: parts.map((p) => {
      if (p.id !== partId) return p;
      const { from, to } = keptSpan(p);
      if (side === "start") {
        const t = Math.min(Math.max(time, p.start), to - MIN_PART_LENGTH);
        return {
          ...p,
          cutStart: Math.max(0, Math.round((t - p.start) * 1000) / 1000),
        };
      }
      const t = Math.max(Math.min(time, p.end), from + MIN_PART_LENGTH);
      return {
        ...p,
        cutEnd: Math.max(0, Math.round((p.end - t) * 1000) / 1000),
      };
    }),
  };
}

/**
 * 🗑 Delete (or bring back) the part under `time`. null: it is the only
 * part left in the video (a video can't be empty).
 */
export function toggleDeleteAt(
  config: EditConfig,
  time: number,
): EditConfig | null {
  const parts = partsOf(config);
  const index = partIndexAt(parts, time);
  if (index === -1) return null;
  const part = parts[index];
  if (!part.deleted && parts.filter((p) => !p.deleted).length <= 1) {
    return null;
  }
  return {
    ...config,
    parts: parts.map((p, i) =>
      i === index ? { ...p, deleted: !p.deleted } : p,
    ),
  };
}

/** Source stretches left out of the video (deleted parts, shortened ends). */
export function removedRanges(
  config: EditConfig | null | undefined,
): { start: number; end: number }[] {
  return removedFromParts(partsOf(config));
}

/** removedRanges for a list of parts. */
export function removedFromParts(
  parts: VideoPart[],
): { start: number; end: number }[] {
  const raw: { start: number; end: number }[] = [];
  for (const p of parts) {
    if (p.deleted) {
      raw.push({ start: p.start, end: p.end });
      continue;
    }
    const { from, to } = keptSpan(p);
    if (from - p.start > 0.001) raw.push({ start: p.start, end: from });
    if (p.end - to > 0.001) raw.push({ start: to, end: p.end });
  }
  const ranges: { start: number; end: number }[] = [];
  for (const r of raw) {
    const last = ranges[ranges.length - 1];
    if (last && r.start - last.end < 0.001)
      last.end = Math.max(last.end, r.end);
    else ranges.push({ ...r });
  }
  return ranges;
}

/**
 * The closed-up strip (CapCut style): only kept video takes space. `spans`
 * are the kept source stretches in order; `total` their length. With `slow`
 * (the voice's freezes, slowed and cut parts) places are seconds of the
 * FINISHED video: the white ball goes on during a freeze, and cuts take no
 * space.
 */
export interface StripMap {
  spans: { from: number; to: number }[];
  total: number;
  slow?: SlowPart[];
}

export function stripMap(
  parts: VideoPart[],
  duration: number,
  slow: SlowPart[] = [],
): StripMap {
  const list = parts.length > 0 ? parts : [];
  const spans =
    list.length === 0
      ? [{ from: 0, to: duration }]
      : list
          .filter((p) => !p.deleted)
          .map(keptSpan)
          .filter((s) => s.to - s.from > 0.001);
  if (slow.length > 0 && spans.length > 0) {
    const end = spans[spans.length - 1].to;
    return { spans, total: playedSeconds(end, slow, spans), slow };
  }
  const total = spans.reduce((n, s) => n + (s.to - s.from), 0);
  return { spans, total };
}

/** Source time -> place on the strip (seconds of kept video before it). */
export function sourceToStrip(map: StripMap, time: number): number {
  if (map.slow) return playedSeconds(time, map.slow, map.spans);
  let before = 0;
  for (const s of map.spans) {
    if (time < s.from) return before;
    if (time <= s.to) return before + (time - s.from);
    before += s.to - s.from;
  }
  return before;
}

/** Place on the strip -> source time (a join goes to the next kept piece). */
export function stripToSource(map: StripMap, place: number): number {
  if (map.slow) return playedToSource(place, map.slow, map.spans);
  let before = 0;
  for (const s of map.spans) {
    const length = s.to - s.from;
    if (place < before + length) return s.from + Math.max(0, place - before);
    before += length;
  }
  const last = map.spans[map.spans.length - 1];
  return last ? last.to : 0;
}
