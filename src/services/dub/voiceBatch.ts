/**
 * Fewer voice requests: several Burmese lines are spoken in ONE Gemini
 * request (same voice, a pause between lines) and the audio is cut back
 * into one piece per line at the pauses. Pure (no React Native imports)
 * so it is tested with `npm test`.
 */

/** Lines per request, and a size limit so Gemini reads them reliably. */
export const MAX_LINES_PER_GROUP = 6;
export const MAX_CHARS_PER_GROUP = 360;

/**
 * Consecutive lines with the same voice, at most MAX_LINES_PER_GROUP and
 * MAX_CHARS_PER_GROUP each (a line longer than that is a group alone).
 */
export function groupLines<T extends { text: string; voice: string }>(
  lines: T[],
  maxLines = MAX_LINES_PER_GROUP,
  maxChars = MAX_CHARS_PER_GROUP,
): T[][] {
  const groups: T[][] = [];
  let current: T[] = [];
  let chars = 0;
  for (const line of lines) {
    const fits =
      current.length > 0 &&
      current[0].voice === line.voice &&
      current.length < maxLines &&
      chars + line.text.length <= maxChars;
    if (!fits && current.length > 0) {
      groups.push(current);
      current = [];
      chars = 0;
    }
    current.push(line);
    chars += line.text.length;
  }
  if (current.length > 0) groups.push(current);
  return groups;
}

/** The text of a group: one line per paragraph (Gemini pauses between them). */
/** How much a longer pause counts when choosing where lines end (s per s). */
const PAUSE_WEIGHT = 1;

export const groupText = (texts: string[]) =>
  texts.map((t) => t.trim()).join("\n\n");

/**
 * Cut one recording of `count` lines into one piece per line at the
 * `count - 1` longest pauses. `weights` (e.g. text lengths) check that each
 * piece is about as long as its line should be; when the pauses don't
 * match the lines, null is returned and the lines are spoken one by one.
 * Returns [start, end) sample ranges.
 */
export function splitAtPauses(
  samples: Int16Array,
  sampleRate: number,
  count: number,
  weights: number[],
): [number, number][] | null {
  if (count <= 1) return [[0, samples.length]];
  const frame = Math.max(1, Math.round(sampleRate * 0.02));
  const frames = Math.floor(samples.length / frame);
  if (frames < count * 10) return null;

  // Loudness per 20 ms.
  const rms = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    let sum = 0;
    for (let i = f * frame; i < (f + 1) * frame; i++)
      sum += samples[i] * samples[i];
    rms[f] = Math.sqrt(sum / frame);
  }
  const sorted = [...rms].sort((a, b) => a - b);
  const loud = sorted[Math.floor(sorted.length * 0.9)];
  const quiet = Math.max(150, loud * 0.08);

  // Quiet runs (not touching the very start or end).
  const minFrames = Math.max(1, Math.round(0.12 / 0.02));
  const edge = Math.round(0.15 / 0.02);
  const runs: { start: number; end: number }[] = [];
  let runStart = -1;
  for (let f = 0; f <= frames; f++) {
    const isQuiet = f < frames && rms[f] < quiet;
    if (isQuiet && runStart < 0) runStart = f;
    if (!isQuiet && runStart >= 0) {
      if (f - runStart >= minFrames && runStart > edge && f < frames - edge)
        runs.push({ start: runStart, end: f });
      runStart = -1;
    }
  }
  if (runs.length < count - 1) return null;

  // Where each line should end, by its share of the letters. For each of
  // those moments the pause nearest to it is used (a longer pause counts a
  // little more): Gemini's pause BETWEEN two lines can be shorter than a
  // pause inside a line, so "the longest pauses" cut lines in the wrong place.
  const weightSum = weights.reduce((a, b) => a + Math.max(1, b), 0);
  const expectedEnds: number[] = [];
  let sum = 0;
  for (let k = 0; k < count - 1; k++) {
    sum += Math.max(1, weights[k] ?? 1);
    expectedEnds.push((sum / weightSum) * frames);
  }
  const framesPerSecond = 1 / 0.02;
  const cost = (k: number, r: { start: number; end: number }) =>
    (Math.abs((r.start + r.end) / 2 - expectedEnds[k]) -
      PAUSE_WEIGHT * (r.end - r.start)) /
    framesPerSecond;
  // Best choice of count-1 pauses in time order (k-th boundary at run j).
  const n = runs.length;
  const best: number[][] = [];
  const from: number[][] = [];
  for (let k = 0; k < count - 1; k++) {
    best.push(new Array<number>(n).fill(Infinity));
    from.push(new Array<number>(n).fill(-1));
    for (let j = k; j < n; j++) {
      if (k === 0) {
        best[k][j] = cost(k, runs[j]);
        continue;
      }
      for (let i = k - 1; i < j; i++) {
        const c = best[k - 1][i] + cost(k, runs[j]);
        if (c < best[k][j]) {
          best[k][j] = c;
          from[k][j] = i;
        }
      }
    }
  }
  let last = -1;
  for (let j = 0; j < n; j++)
    if (last < 0 || best[count - 2][j] < best[count - 2][last]) last = j;
  const chosen: number[] = [];
  for (let k = count - 2, j = last; k >= 0; j = from[k][j], k--)
    chosen.unshift(j);
  const cuts = chosen.map((j) =>
    Math.round(((runs[j].start + runs[j].end) / 2) * frame),
  );

  const bounds = [0, ...cuts, samples.length];
  const pieces: [number, number][] = [];
  for (let i = 0; i < count; i++) pieces.push([bounds[i], bounds[i + 1]]);

  // Each piece must be about as long as its line (else the pauses were
  // inside a line, not between lines).
  const total = samples.length;
  for (let i = 0; i < count; i++) {
    const [a, b] = pieces[i];
    if ((b - a) / sampleRate < 0.25) return null;
    const share = (b - a) / total;
    const expected = Math.max(1, weights[i] ?? 1) / weightSum;
    const ratio = share / expected;
    if (ratio < 0.35 || ratio > 2.8) return null;
  }
  return pieces;
}

/**
 * Steady pacing under Google's per-minute limit: requests start at least
 * `interval` ms apart; when Google still says "too many", the interval
 * grows (and is kept for the next lines).
 */
export class RequestPacer {
  interval: number;
  private readonly maxInterval: number;
  private nextStart = 0;
  constructor(interval = 3000, maxInterval = 15000) {
    this.interval = interval;
    this.maxInterval = maxInterval;
  }
  /** How long to wait before the next request may start (and book it). */
  reserve(now: number): number {
    const start = Math.max(now, this.nextStart);
    this.nextStart = start + this.interval;
    return start - now;
  }
  /** Google said "too many requests": go slower from now on. */
  slowDown(): void {
    this.interval = Math.min(this.maxInterval, Math.round(this.interval * 1.5));
  }
}
