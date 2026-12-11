/**
 * Shared subtitle rules, so the Edit page preview and the exported video
 * match. Pure (no React Native imports).
 */

/** A subtitle shows at most two lines; longer lines are split into parts. */
export const SUBTITLE_MAX_LINES = 2;

/** Default bottom edge of the subtitles: 95% down the picture. */
export const DEFAULT_SUBTITLE_Y = 0.95;

/** Each part of a split line stays on screen at least this long (seconds). */
export const MIN_PART_SECONDS = 0.8;

/** Keep subtitles inside the picture (bottom edge 20%–98% down). */
export function clampSubtitleY(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_SUBTITLE_Y;
  return Math.round(Math.max(0.2, Math.min(0.98, value)) * 1000) / 1000;
}

/**
 * Myanmar vowel signs/marks sit on a letter and take (almost) no width.
 * Built from code points (U+102B–103E, U+1056–1059, …, zero-width chars)
 * so no invisible characters end up in the source.
 */
const COMBINING_RANGES: [number, number][] = [
  [0x102b, 0x103e],
  [0x1056, 0x1059],
  [0x105e, 0x1060],
  [0x1062, 0x1064],
  [0x1067, 0x106d],
  [0x1071, 0x1074],
  [0x1082, 0x108d],
  [0x108f, 0x108f],
  [0x109a, 0x109d],
  [0x200b, 0x200d],
];
const COMBINING = new RegExp(
  `[${COMBINING_RANGES.map(([a, b]) => `${String.fromCharCode(a)}-${String.fromCharCode(b)}`).join("")}]`,
  "g",
);

/** Roughly how much text there is to read (marks and spaces not counted). */
export function visibleLength(text: string): number {
  return text.replace(COMBINING, "").replace(/\s+/g, "").length;
}

const SENTENCE_END = /[။၊.!?,]\s*$/;

/**
 * Group the wrapped lines of a subtitle (as laid out on screen) into parts
 * of at most two lines. When a part's first line ends a sentence and the
 * next sentence would be cut across parts, the part ends there instead.
 */
export function groupIntoParts(
  lines: string[],
  maxLines = SUBTITLE_MAX_LINES,
): string[] {
  // Wrapped lines are joined back EXACTLY as laid out (Burmese can wrap
  // between syllables with no space, so adding spaces would widen a part).
  const clean = lines.filter((l) => l.trim().length > 0);
  if (clean.length <= maxLines)
    return clean.length ? [clean.join("").trim()] : [];
  const parts: string[] = [];
  let i = 0;
  while (i < clean.length) {
    let take = Math.min(maxLines, clean.length - i);
    const remainingAfter = clean.length - i - take;
    if (
      take === 2 &&
      remainingAfter > 0 &&
      SENTENCE_END.test(clean[i]) &&
      !SENTENCE_END.test(clean[i + 1])
    ) {
      take = 1;
    }
    parts.push(clean.slice(i, i + take).join(""));
    i += take;
  }
  // A part must not end in the middle of a word: if it doesn't end at a
  // space, move the piece after its last space to the start of the next
  // part (Android wraps Burmese between syllables).
  for (let p = 0; p < parts.length - 1; p++) {
    if (/\s$/.test(parts[p])) continue;
    const cut = parts[p].search(/\s\S*$/);
    if (cut <= 0) continue;
    parts[p + 1] = parts[p].slice(cut).trimStart() + parts[p + 1];
    parts[p] = parts[p].slice(0, cut);
  }
  return parts.map((part) => part.trim()).filter((part) => part.length > 0);
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
  /** The 2nd language, drawn smaller under `text` (both subtitles on). */
  second?: string;
}

/** The 2nd subtitle is drawn at this share of the main size. */
export const SECOND_SUBTITLE_SCALE = 0.72;

/**
 * Split the 2nd subtitle into `count` parts, to go with a main line that is
 * shown in that many parts: at spaces, about the same amount of text in
 * each. Without spaces to split at, every part shows all of it.
 */
export function splitSecond(text: string, count: number): string[] {
  const clean = text.trim();
  if (count <= 1 || !clean)
    return Array.from({ length: Math.max(1, count) }, () => clean);
  const words = clean.split(/\s+/);
  if (words.length < count) return Array.from({ length: count }, () => clean);
  const total = words.reduce((n, w) => n + visibleLength(w), 0);
  const parts: string[] = [];
  let current: string[] = [];
  let done = 0;
  words.forEach((word, i) => {
    current.push(word);
    done += visibleLength(word);
    const left = words.length - i - 1;
    const partsLeft = count - parts.length - 1;
    // End this part at its share of the text, keeping a word for each part after it.
    if (
      partsLeft > 0 &&
      left >= partsLeft &&
      (done >= (total * (parts.length + 1)) / count || left === partsLeft)
    ) {
      parts.push(current.join(" "));
      current = [];
    }
  });
  if (current.length) parts.push(current.join(" "));
  return parts;
}

/**
 * Share a line's time between its parts by how much text each has, each
 * part at least MIN_PART_SECONDS (if the line is long enough to allow it).
 */
export function timeParts(
  parts: string[],
  start: number,
  end: number,
): SubtitleCue[] {
  const total = Math.max(0, end - start);
  if (parts.length === 0) return [];
  if (parts.length === 1) return [{ start, end, text: parts[0] }];
  const weights = parts.map((p) => Math.max(1, visibleLength(p)));
  const sum = weights.reduce((a, b) => a + b, 0);
  let durations = weights.map((w) => (w / sum) * total);
  if (total >= MIN_PART_SECONDS * parts.length) {
    // Give short parts the minimum, taken from the longer ones.
    const short = durations.map((d) => d < MIN_PART_SECONDS);
    const fixed = short.filter(Boolean).length * MIN_PART_SECONDS;
    const restWeight = weights.reduce((a, w, i) => (short[i] ? a : a + w), 0);
    durations = durations.map((_, i) =>
      short[i] ? MIN_PART_SECONDS : (weights[i] / restWeight) * (total - fixed),
    );
  } else {
    durations = parts.map(() => total / parts.length);
  }
  const cues: SubtitleCue[] = [];
  let t = start;
  parts.forEach((text, i) => {
    const partEnd =
      i === parts.length - 1 ? end : Math.round((t + durations[i]) * 100) / 100;
    cues.push({ start: Math.round(t * 100) / 100, end: partEnd, text });
    t = partEnd;
  });
  return cues;
}
