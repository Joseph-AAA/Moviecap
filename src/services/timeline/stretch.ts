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
  /**
   * A commentary freeze: ONE frame (PAUSE_SOURCE s) held for the freeze
   * length while the narrator comments; the movie's sound is silent then.
   */
  pause?: boolean;
  /**
   * The hold near the end of the video so the last voice can finish (a
   * `pause` too: one frame held, the movie's sound silent).
   */
  endHold?: boolean;
  /**
   * ✂ Cut to voice: this stretch is left out (it takes no time in the
   * output). Its `speed` is CUT_SPEED.
   */
  cut?: boolean;
}

/** The "speed" of a cut stretch (a number, so it can be saved as JSON). */
export const CUT_SPEED = 1000000;

/** Output seconds per source second in a part (0 = cut out). */
const stretchOf = (p: SlowPart) => (p.cut ? 0 : 1 / p.speed);

/** Source length a freeze holds (one frame): its speed = this / length. */
export const PAUSE_SOURCE = 0.04;

/** A commentary freeze of `length` s at source time `at`, as a part. */
export function pausePart(at: number, length: number): SlowPart {
  return {
    start: round(at),
    end: round(at + PAUSE_SOURCE),
    speed: PAUSE_SOURCE / Math.max(PAUSE_SOURCE * 2, length),
    pause: true,
  };
}

/**
 * The source time `seconds` (output) after a freeze started. The picture
 * stands still, but subtitles and layers go on: without this, one that
 * starts during the freeze would never be shown in the preview.
 */
export function heldTime(part: SlowPart, seconds: number): number {
  const length = (part.end - part.start) / part.speed;
  const share = Math.min(0.999, Math.max(0, seconds / length));
  return part.start + share * (part.end - part.start);
}

/** The end hold sits this far before the video's end (the preview's
 * time updates come every 0.1 s, so a hold on the very last frame could be
 * missed). */
export const END_HOLD_BEFORE = 0.3;
/** Extra stillness after the last voice ends, before the video finishes. */
export const END_HOLD_TAIL = 0.3;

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
    extra += covered * (stretchOf(p) - 1);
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
  return parts.find((p) => !p.cut && t >= p.start && t < p.end)?.speed ?? 1;
}

/** The stretches that are cut out (✂ Cut to voice), as source times. */
export function cutRanges(
  parts: SlowPart[] | null | undefined,
): { start: number; end: number }[] {
  return (parts ?? [])
    .filter((p) => p.cut)
    .map((p) => ({ start: p.start, end: p.end }));
}

/**
 * How much of your own clip (music, video on top) plays between two source
 * times: the same length, or (✂ Cut to voice) as long as that stretch lasts
 * in the finished video, so the music plays on without jumps.
 */
export function clipTime(
  parts: SlowPart[] | null | undefined,
  from: number,
  to: number,
): number {
  return parts?.some((p) => p.cut)
    ? sourceToOutput(to, parts) - sourceToOutput(from, parts)
    : to - from;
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
    const stretched = (p.end - p.start) * stretchOf(p);
    if (o <= output + stretched) return source + (o - output) * p.speed;
    output += stretched;
    source = p.end;
  }
  return source + (o - output);
}

/**
 * The bars run on the FINISHED video's clock: they go on during a
 * freeze and don't jump at a cut. `spans` is the kept video (source times;
 * empty = all of it). Seconds of finished video before source time `t`.
 */
export function playedSeconds(
  t: number,
  parts: SlowPart[],
  spans: { from: number; to: number }[],
): number {
  if (spans.length === 0) return sourceToOutput(t, parts);
  let played = 0;
  for (const s of spans) {
    if (t <= s.from) break;
    played +=
      sourceToOutput(Math.min(t, s.to), parts) - sourceToOutput(s.from, parts);
  }
  return played;
}

/** Inverse of playedSeconds (a place on a bar -> source time). */
export function playedToSource(
  seconds: number,
  parts: SlowPart[],
  spans: { from: number; to: number }[],
): number {
  if (spans.length === 0) return outputToSource(seconds, parts);
  let left = Math.max(0, seconds);
  for (const s of spans) {
    const from = sourceToOutput(s.from, parts);
    const length = sourceToOutput(s.to, parts) - from;
    // (A join goes to the next kept piece.)
    if (left < length)
      return Math.min(
        s.to,
        Math.max(s.from, outputToSource(from + left, parts)),
      );
    left -= length;
  }
  return spans[spans.length - 1].to;
}

/**
 * The source time `seconds` of FINISHED video after source time `t`. (Simply
 * adding source seconds jumps right over a freeze, which is one frame.)
 */
export function timeAfter(
  t: number,
  seconds: number,
  parts: SlowPart[],
): number {
  return outputToSource(sourceToOutput(t, parts) + seconds, parts);
}

/** Parts inside [start, end), shifted so `start` becomes 0 (for an export range). */
export function partsInRange(
  parts: SlowPart[],
  start: number,
  end: number,
): SlowPart[] {
  return parts
    .map((p) => ({
      // Keep every mark (e.g. `pause`: a commentary freeze is silent).
      ...p,
      start: Math.max(p.start, start) - start,
      end: Math.min(p.end, end) - start,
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
      `${round(stretchOf(p) - 1)}*clip(T-${round(p.start)},0,${round(p.end - p.start)})`,
  );
  return `(T${terms.map((t) => `+${t}`).join("")})/TB`;
}

/** Zoom of a held picture at the end of its freeze (1 + this). */
const FREEZE_ZOOM = 0.12;

/**
 * FFmpeg filter that slowly zooms in on the middle of the picture during
 * every freeze (`width` x `height`; t = OUTPUT time). One filter for all of
 * them: cutting each freeze out and laying it back kept all the video
 * before it in memory. null without freezes.
 */
export function freezeZoomFilter(
  parts: SlowPart[],
  width: number,
  height: number,
): string | null {
  const terms = parts
    .filter((p) => p.pause)
    .map((p) => {
      const at = round(sourceToOutput(p.start, parts));
      const length = round((p.end - p.start) / p.speed);
      return `between(t,${at},${round(at + length)})*(t-${at})/${length}`;
    });
  if (terms.length === 0) return null;
  const extra = `${FREEZE_ZOOM}*(${terms.join("+")})`;
  return (
    `scale=w='trunc(iw*(1+${extra})/2)*2':h='trunc(ih*(1+${extra})/2)*2':eval=frame,` +
    `crop=${width}:${height}:x='trunc(${width}*${extra}/2)':y='trunc(${height}*${extra}/2)'`
  );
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
  lines: { start: number; seconds: number; freeze?: number }[],
  duration: number,
  gap = 0.15,
): {
  slowParts: SlowPart[];
  placements: { at: number; speed: number }[];
  outputDuration: number;
} {
  // Commentary freezes first: the video holds still there for the comment.
  const slowParts: SlowPart[] = lines
    .filter((l) => (l.freeze ?? 0) > 0)
    .map((l) => pausePart(l.start, l.freeze!));
  const pauses = [...slowParts];
  const voiceSpeeds: number[] = [];
  lines.forEach((line, i) => {
    if ((line.freeze ?? 0) > 0) {
      // A commentary: spoken during its freeze (a little faster if needed).
      const room = line.freeze! - gap;
      voiceSpeeds.push(
        line.seconds > room
          ? Math.round(Math.min(MAX_VOICE_SPEEDUP, line.seconds / room) * 100) /
              100
          : 1,
      );
      return;
    }
    const slotEnd = Math.min(duration, lines[i + 1]?.start ?? duration);
    // A freeze inside this line's slot: never slow over it (the next line
    // simply waits if the voice is too long).
    if (pauses.some((p) => p.start >= line.start && p.start < slotEnd)) {
      voiceSpeeds.push(1);
      return;
    }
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

  const place = () => {
    const placements: { at: number; speed: number }[] = [];
    let free = 0;
    lines.forEach((line, i) => {
      const at = Math.max(sourceToOutput(line.start, slowParts), free);
      placements.push({ at: round(at), speed: voiceSpeeds[i] });
      free = at + line.seconds / voiceSpeeds[i] + gap;
    });
    return { placements, voiceEnd: free - gap };
  };
  let { placements, voiceEnd } = place();

  // The last voice still goes past the end of the video: the video holds
  // a picture near its end (like a commentary freeze) until it finishes,
  // instead of the voice being cut.
  if (voiceEnd > outputDuration(duration, slowParts) + 0.05) {
    const holdAt = round(Math.max(0, duration - END_HOLD_BEFORE));
    const free = !slowParts.some(
      (p) => p.pause && p.end > holdAt && p.start < holdAt + PAUSE_SOURCE,
    );
    if (free && holdAt > 0) {
      // A slowed part over that moment now ends there (parts never overlap).
      for (let i = slowParts.length - 1; i >= 0; i--) {
        const p = slowParts[i];
        if (p.pause || p.end <= holdAt) continue;
        if (p.start >= holdAt - 0.001) slowParts.splice(i, 1);
        else slowParts[i] = { ...p, end: holdAt };
      }
      ({ placements, voiceEnd } = place());
      const over = voiceEnd - outputDuration(duration, slowParts);
      if (over > 0) {
        slowParts.push({
          ...pausePart(holdAt, over + END_HOLD_TAIL + PAUSE_SOURCE),
          endHold: true,
        });
      }
    }
  }
  return {
    slowParts,
    placements,
    outputDuration: round(outputDuration(duration, slowParts)),
  };
}

/**
 * When each subtitle is shown (OUTPUT times) for a voice placed by
 * planVoice: from the moment its voice starts (a line that had to wait for
 * the one before starts late too) until its own end, or until its voice
 * ends if that is later; never after the next line's voice starts.
 */
export function shownTimes(
  lines: { end: number; seconds: number }[],
  placements: { at: number; speed: number }[],
  slowParts: SlowPart[],
): { start: number; end: number }[] {
  return lines.map((line, i) => {
    const start = placements[i].at;
    const voiceEnd = start + line.seconds / placements[i].speed;
    const ownEnd = sourceToOutput(line.end, slowParts);
    const next = placements[i + 1]?.at ?? Infinity;
    const end = Math.min(next, Math.max(voiceEnd, ownEnd));
    return { start: round(start), end: round(Math.max(start + 0.1, end)) };
  });
}

/**
 * How long the video must hold still at its end for a voice of `seconds`
 * starting at source time `start` with `room` s of video left (0 = none):
 * after slowing to MIN_VIDEO_SPEED and speeding the voice up to
 * MAX_VOICE_SPEEDUP. Matches planVoice (for hints while typing).
 */
export function endHoldSeconds(seconds: number, room: number, gap = 0.15) {
  const slot = Math.max(0, room - gap);
  if (seconds <= slot) return 0;
  const left = seconds / MAX_VOICE_SPEEDUP - slot / MIN_VIDEO_SPEED;
  return left > 0 ? round(left + END_HOLD_TAIL) : 0;
}
