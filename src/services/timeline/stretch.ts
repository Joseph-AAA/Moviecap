/**
 * Slowed parts of the video ("stretches"): where a Burmese line needs more
 * time than the video gives it, that part of the video plays slower (at
 * `speed`, e.g. 0.75 = 75%) so the voice can stay at normal speed. The rest
 * plays normally. Pure (no React Native imports) for `npm test`.
 *
 * Source time = the original video's time. Output time = the time in the
 * exported video (longer by the slowed parts).
 */

export interface SlowPart {
  /** Source times (seconds). */
  start: number;
  end: number;
  /** Playback speed in this part, 0 < speed < 1. */
  speed: number;
}

/** Never slower than this (so it doesn't look like slow-motion). */
export const MIN_VIDEO_SPEED = 0.6;
/** If a line still doesn't fit at the slowest video, the voice may go this much faster. */
export const MAX_VOICE_SPEEDUP = 1.15;

const round = (v: number) => Math.round(v * 1000) / 1000;

/** Extra output seconds a part adds up to source time `t`. */
function extraUntil(parts: SlowPart[], t: number): number {
  let extra = 0;
  for (const p of parts) {
    const covered = Math.min(Math.max(t - p.start, 0), p.end - p.start);
    extra += covered * (1 / p.speed - 1);
  }
  return extra;
}

export function sourceToOutput(t: number, parts: SlowPart[]): number {
  return t + extraUntil(parts, t);
}

export function outputDuration(duration: number, parts: SlowPart[]): number {
  return sourceToOutput(duration, parts);
}

/** Playback speed at source time `t` (1 outside slowed parts). */
export function speedAt(t: number, parts: SlowPart[]): number {
  return parts.find((p) => t >= p.start && t < p.end)?.speed ?? 1;
}

/** Inverse of sourceToOutput. */
export function outputToSource(o: number, parts: SlowPart[]): number {
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  let source = 0;
  let output = 0;
  for (const p of sorted) {
    if (o <= output + (p.start - source)) return source + (o - output);
    output += p.start - source;
    source = p.start;
    const stretched = (p.end - p.start) / p.speed;
    if (o <= output + stretched) return source + (o - output) * p.speed;
    output += stretched;
    source = p.end;
  }
  return source + (o - output);
}

/** Parts inside [start, end), shifted so `start` becomes 0 (for an export range). */
export function partsInRange(
  parts: SlowPart[],
  start: number,
  end: number,
): SlowPart[] {
  return parts
    .map((p) => ({
      start: Math.max(p.start, start) - start,
      end: Math.min(p.end, end) - start,
      speed: p.speed,
    }))
    .filter((p) => p.end - p.start > 0.001);
}

/**
 * FFmpeg setpts expression that re-times frames (T = seconds) so each slowed
 * part lasts longer: new time = T + extra(T).
 */
export function setptsExpression(parts: SlowPart[]): string {
  const terms = parts.map(
    (p) =>
      `${round(1 / p.speed - 1)}*clip(T-${round(p.start)},0,${round(p.end - p.start)})`,
  );
  return `(T${terms.map((t) => `+${t}`).join("")})/TB`;
}

/**
 * Normal and slowed stretches covering [0, duration], in order (for slowing
 * the original sound piece by piece).
 */
export function timeRanges(parts: SlowPart[], duration: number): SlowPart[] {
  const sorted = [...parts].sort((a, b) => a.start - b.start);
  const ranges: SlowPart[] = [];
  let t = 0;
  for (const p of sorted) {
    if (p.start > t + 0.001) ranges.push({ start: t, end: p.start, speed: 1 });
    ranges.push(p);
    t = p.end;
  }
  if (duration > t + 0.001) ranges.push({ start: t, end: duration, speed: 1 });
  return ranges;
}

/**
 * Plan the Burmese voice: which parts of the video to slow and where each
 * spoken line goes (OUTPUT time), so the voice stays at normal speed.
 * - A line that fits before the next line: as is.
 * - Too long: that line's stretch of video is slowed just enough (never
 *   below MIN_VIDEO_SPEED). Still too long: the voice speeds up a little
 *   (max MAX_VOICE_SPEEDUP); anything left over makes the next line wait.
 * Voices never overlap (gap between lines).
 */
export function planVoice(
  lines: { start: number; seconds: number }[],
  duration: number,
  gap = 0.15,
): {
  slowParts: SlowPart[];
  placements: { at: number; speed: number }[];
  outputDuration: number;
} {
  const slowParts: SlowPart[] = [];
  const voiceSpeeds: number[] = [];
  lines.forEach((line, i) => {
    const slotEnd = Math.min(duration, lines[i + 1]?.start ?? duration);
    const slot = slotEnd - line.start - gap;
    if (slot <= 0 || line.seconds <= slot) {
      voiceSpeeds.push(1);
      return;
    }
    const videoSpeed = Math.max(MIN_VIDEO_SPEED, slot / line.seconds);
    const stretchedSlot = slot / videoSpeed;
    const voiceSpeed =
      line.seconds > stretchedSlot
        ? Math.min(MAX_VOICE_SPEEDUP, line.seconds / stretchedSlot)
        : 1;
    voiceSpeeds.push(Math.round(voiceSpeed * 100) / 100);
    if (videoSpeed < 0.999 && slotEnd > line.start) {
      slowParts.push({
        start: round(line.start),
        end: round(slotEnd),
        speed: Math.round(videoSpeed * 1000) / 1000,
      });
    }
  });

  const placements: { at: number; speed: number }[] = [];
  let free = 0;
  lines.forEach((line, i) => {
    const at = Math.max(sourceToOutput(line.start, slowParts), free);
    placements.push({ at: round(at), speed: voiceSpeeds[i] });
    free = at + line.seconds / voiceSpeeds[i] + gap;
  });
  return {
    slowParts,
    placements,
    outputDuration: round(outputDuration(duration, slowParts)),
  };
}
