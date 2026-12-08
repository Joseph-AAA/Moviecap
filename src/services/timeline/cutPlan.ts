/**
 * ✂ Cut to voice: the video follows the Burmese voice. Each line starts at
 * its own scene; when its voice ends, the video jumps to the next line.
 * - "smart": the extra video after each line is cut, but scenes without
 *   speech longer than KEEP_SILENT_SCENE stay.
 * - "speech": everything without a voice is cut.
 * - "clips" (recap style): each line shows only short clips of its scene,
 *   a little slowed, then a zoomed freeze until the voice ends.
 * The result is a list of parts (see SlowPart) on the SOURCE timeline, like
 * planVoice's: a cut is a part that takes no time in the output. Pure (no
 * React Native imports) for `npm test`.
 */
import type { CutSettings } from "../../types/edit.ts";
import {
  CUT_SPEED,
  MAX_VOICE_SPEEDUP,
  MIN_VIDEO_SPEED,
  outputDuration,
  PAUSE_SOURCE,
  pausePart,
  sourceToOutput,
  type SlowPart,
} from "./stretch.ts";

/** The scene is seen this long before its line is spoken. */
export const VOICE_LEAD = 0.2;
/** ...and this long after the voice ends, before the next scene. */
export const VOICE_TAIL = 0.25;
/** "smart": a scene without speech longer than this stays in the video. */
export const KEEP_SILENT_SCENE = 3;
/** Cuts shorter than this aren't worth a jump: that video stays. */
export const MIN_CUT = 0.25;
/** "clips": clips are slowed to this; the rest of the voice is a freeze. */
export const CLIP_SPEED = 0.7;
/** "clips": the longest freeze before another clip is used instead. */
export const MAX_CLIP_FREEZE = 2.3;
/** "clips": a freeze shorter than this is too hectic (slow a bit more). */
export const MIN_CLIP_FREEZE = 0.6;
/** "clips": a voice this much longer than a clip still needs no slowing. */
const CLIP_STRETCH = 1.15;
/** Two lines start at least this far apart (source time). */
const MIN_STEP = 0.1;

export const DEFAULT_CLIP_SECONDS = 2;

/** Two Cut to voice settings give the same video (missing / null = off). */
export function sameCut(
  a: CutSettings | null | undefined,
  b: CutSettings | null | undefined,
): boolean {
  if (!a || !b) return !a && !b;
  return (
    a.mode === b.mode &&
    (a.mode !== "clips" ||
      (a.clip ?? DEFAULT_CLIP_SECONDS) === (b.clip ?? DEFAULT_CLIP_SECONDS))
  );
}

const round = (v: number) => Math.round(v * 1000) / 1000;

export interface CutLine {
  start: number;
  /** Where the line's own scene / speech ends. */
  end: number;
  /** Length of its voice at normal speed. */
  seconds: number;
  /** A commentary: the picture stands still while it is spoken. */
  freeze?: number;
}

/** A kept stretch of the video; anything between two of them is cut. */
interface Kept {
  start: number;
  end: number;
  speed: number;
  /** Seconds the last frame is held (with a zoom). */
  hold?: number;
}

/** Start times in order, at least MIN_STEP apart, inside the video. */
function lineStarts(lines: CutLine[], duration: number): number[] {
  const starts: number[] = [];
  for (const line of lines) {
    const before = starts[starts.length - 1];
    starts.push(
      Math.max(0, line.start, before === undefined ? 0 : before + MIN_STEP),
    );
  }
  let limit = duration;
  for (let i = starts.length - 1; i >= 0; i--) {
    limit -= MIN_STEP;
    starts[i] = round(Math.max(0, Math.min(starts[i], limit)));
    limit = starts[i];
  }
  return starts;
}

/** "clips": the short clips (and freeze) that fill `time` s of one scene. */
export function fillWithClips(
  from: number,
  to: number,
  sceneEnd: number,
  time: number,
  clip: number,
): Kept[] {
  if (time <= clip * CLIP_STRETCH && to - from >= time)
    return [{ start: from, end: from + time, speed: 1 }];
  const count = Math.max(
    1,
    Math.ceil((time - MAX_CLIP_FREEZE) / (clip / CLIP_SPEED)),
  );
  // Clips come from the line's own scene; a short scene borrows the video
  // after it (never past the next line).
  const room = Math.min(to - from, Math.max(sceneEnd - from, count * clip));
  const spread = count > 1 && room / count - clip >= MIN_CUT;
  const clips: Kept[] = spread
    ? Array.from({ length: count }, (_, k) => {
        const start = from + (k * room) / count;
        return { start, end: start + clip, speed: 1 };
      })
    : [{ start: from, end: from + Math.min(room, count * clip), speed: 1 }];
  const length = clips.reduce((n, c) => n + c.end - c.start, 0);
  const exact = length / time;
  let speed = Math.min(1, Math.max(CLIP_SPEED, exact));
  let hold = time - length / speed;
  if (hold < MIN_CLIP_FREEZE && exact >= MIN_VIDEO_SPEED) {
    speed = Math.min(1, exact);
    hold = 0;
  }
  return clips.map((c, i) => ({
    ...c,
    speed,
    hold: i === clips.length - 1 && hold > 0.05 ? hold : undefined,
  }));
}

interface Range {
  start: number;
  end: number;
}

/** Less than this left of a stretch beside a skipped scene: not shown. */
const MIN_PIECE = 0.1;

/**
 * Times on the video WITHOUT the skipped scenes (only a logo or channel
 * name), and back. The plan is made there, so nothing in it can show them.
 */
function withoutSkipped(skip: Range[]) {
  /** A moment inside a skipped scene is the moment right after it. */
  const toShort = (t: number) =>
    t - skip.reduce((n, r) => n + Math.max(0, Math.min(t, r.end) - r.start), 0);
  /** At a join: the moment after the skipped scene. */
  const toFull = (t: number) => {
    let full = t;
    for (const r of skip) if (full >= r.start - 0.0005) full += r.end - r.start;
    return full;
  };
  /** A kept stretch that crosses a skipped scene becomes two. */
  const keptToFull = (k: Kept): Kept[] => {
    const pieces: Kept[] = [];
    let start = toFull(k.start);
    let left = k.end - k.start;
    for (const r of skip) {
      if (left <= 0.0005 || r.start <= start) continue;
      const length = r.start - start;
      if (left <= length + 0.0005) break;
      pieces.push({ start, end: r.start, speed: k.speed });
      left -= length;
      start = r.end;
    }
    pieces.push({ start, end: start + left, speed: k.speed });
    const shown =
      pieces.length > 1
        ? pieces.filter((p) => p.end - p.start >= MIN_PIECE)
        : pieces;
    if (shown.length === 0) shown.push(pieces[0]);
    shown[shown.length - 1].hold = k.hold;
    return shown;
  };
  return { toShort, toFull, keptToFull };
}

/**
 * Plan the voice for a video that is cut to it. Same result as planVoice,
 * plus `spoken`: when each line is heard (OUTPUT times), for the subtitles.
 */
export function planCutVoice(
  allLines: CutLine[],
  fullDuration: number,
  settings: CutSettings,
  /** Scenes never shown (in order, not overlapping). */
  skip: Range[] = [],
): {
  slowParts: SlowPart[];
  placements: { at: number; speed: number }[];
  spoken: { start: number; end: number }[];
  outputDuration: number;
} {
  const { mode } = settings;
  const clip = settings.clip ?? DEFAULT_CLIP_SECONDS;
  const short = withoutSkipped(skip);
  const duration = short.toShort(fullDuration);
  const lines = allLines.map((l) => ({
    ...l,
    start: short.toShort(l.start),
    end: short.toShort(l.end),
  }));
  const starts = lineStarts(lines, duration);
  const kept: Kept[] = [];
  const speeds: number[] = [];

  // Before the first line.
  const first = starts[0] ?? duration;
  if (lines.length === 0 || (mode === "smart" && first > KEEP_SILENT_SCENE))
    kept.push({ start: 0, end: first, speed: 1 });

  lines.forEach((line, i) => {
    const from = starts[i];
    const to = starts[i + 1] ?? duration;
    const room = to - from;
    const around = VOICE_LEAD + VOICE_TAIL;
    const time = line.seconds + around;
    let used = from;
    let voiceSpeed = 1;

    if ((line.freeze ?? 0) > 0) {
      // A commentary: one picture, held as long as it is spoken.
      used = from + PAUSE_SOURCE;
      kept.push({ start: from, end: used, speed: 1, hold: time });
    } else if (mode === "clips") {
      const clips = fillWithClips(from, to, line.end, time, clip);
      kept.push(...clips);
      used = clips[clips.length - 1].end;
    } else if (room >= time) {
      used = from + time;
      kept.push({ start: from, end: used, speed: 1 });
    } else {
      // Too long: slow the scene, then speak a little faster, then hold.
      used = to;
      const speed = Math.max(MIN_VIDEO_SPEED, room / time);
      const slowed = room / speed;
      if (time > slowed + 0.001)
        voiceSpeed = Math.min(
          MAX_VOICE_SPEEDUP,
          line.seconds / Math.max(0.1, slowed - around),
        );
      const left = line.seconds / voiceSpeed + around - slowed;
      kept.push({
        start: from,
        end: to,
        speed,
        hold: left > 0.05 ? left : undefined,
      });
    }
    speeds.push(Math.round(voiceSpeed * 100) / 100);

    // A long scene without speech after the line: "smart" keeps it.
    const silentFrom = Math.max(used, Math.min(line.end, to));
    if (
      mode === "smart" &&
      to - Math.max(from, Math.min(line.end, to)) > KEEP_SILENT_SCENE &&
      to - silentFrom > 0.001
    )
      kept.push({ start: silentFrom, end: to, speed: 1 });
  });

  // The kept stretches as parts; what lies between them is cut.
  const parts: SlowPart[] = [];
  let cursor = 0;
  const cutTo = (time: number) => {
    if (time - cursor >= MIN_CUT)
      parts.push({
        start: round(cursor),
        end: round(time),
        speed: CUT_SPEED,
        cut: true,
      });
  };
  for (const k of kept.flatMap(short.keptToFull)) {
    cutTo(k.start);
    const holdFrom = k.hold ? Math.max(k.start, k.end - PAUSE_SOURCE) : k.end;
    if (k.speed < 0.999 && holdFrom - k.start > 0.001)
      parts.push({
        start: round(k.start),
        end: round(holdFrom),
        speed: round(k.speed),
      });
    // The held frame's own moment counts too.
    if (k.hold)
      parts.push(pausePart(holdFrom, k.hold + (k.end - holdFrom) / k.speed));
    cursor = k.end;
  }
  cutTo(fullDuration);

  // Where each voice goes (never over the one before).
  let free = 0;
  const placements = lines.map((line, i) => {
    const at = Math.max(
      sourceToOutput(short.toFull(starts[i]), parts) + VOICE_LEAD,
      free,
    );
    free = at + line.seconds / speeds[i] + 0.05;
    return { at: round(at), speed: speeds[i] };
  });
  return {
    slowParts: parts,
    placements,
    spoken: placements.map((p, i) => ({
      start: round(Math.max(0, p.at - VOICE_LEAD / 2)),
      end: round(p.at + lines[i].seconds / p.speed + 0.1),
    })),
    outputDuration: round(outputDuration(fullDuration, parts)),
  };
}
