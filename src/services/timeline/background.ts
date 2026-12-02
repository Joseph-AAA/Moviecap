/**
 * Background behind the main video: the main video is cut by a few pixels
 * on every side, made smaller and placed over a background (the app's
 * default video, the user's own video or image). Pure helpers for the
 * editor and the FFmpeg export. Type-only imports so it runs in `npm test`.
 */

import type {
  BackgroundSettings,
  BackgroundSource,
  Box,
} from "../../types/edit.ts";

/** Pixels cut off each side of a newly imported video. */
export const DEFAULT_CUT = 10;
/** Size of the main video on the background (fraction of the picture). */
export const DEFAULT_VIDEO_SCALE = 0.8;
/** Length of the app's default background video (seconds). */
export const DEFAULT_BACKGROUND_DURATION = 6.663;
/** Smallest box side (fraction), so a box can't disappear. */
export const MIN_BOX = 0.1;
export const MAX_CUT = 200;

export const FULL_BOX: Box = { x: 0, y: 0, width: 1, height: 1 };

export function centredBox(scale: number): Box {
  return {
    x: round((1 - scale) / 2),
    y: round((1 - scale) / 2),
    width: scale,
    height: scale,
  };
}

/** The app's default background, looping for the whole video. */
export function defaultBackgroundSource(
  videoDuration: number,
): BackgroundSource {
  return {
    kind: "default",
    uri: "",
    name: "Default background",
    fileDuration: DEFAULT_BACKGROUND_DURATION,
    offset: 0,
    start: 0,
    end: videoDuration,
  };
}

/** A new video's background: cut 10 px, 80% centred, default video behind. */
export function defaultBackground(videoDuration: number): BackgroundSettings {
  return {
    enabled: true,
    cut: DEFAULT_CUT,
    videoBox: centredBox(DEFAULT_VIDEO_SCALE),
    source: defaultBackgroundSource(videoDuration),
    backgroundBox: { ...FULL_BOX },
  };
}

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
function round(v: number, digits = 4) {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** Keep a box at least MIN_BOX big; it may reach past the edges a little. */
export function clampBox(box: Box): Box {
  const width = round(clamp(box.width, MIN_BOX, 2));
  const height = round(clamp(box.height, MIN_BOX, 2));
  return {
    x: round(clamp(box.x, -width + MIN_BOX, 1 - MIN_BOX)),
    y: round(clamp(box.y, -height + MIN_BOX, 1 - MIN_BOX)),
    width,
    height,
  };
}

/** The looped part of a background video: [from, to) in the file. */
export function loopPart(source: BackgroundSource): {
  from: number;
  to: number;
} {
  const fileEnd = source.fileDuration > 0 ? source.fileDuration : Infinity;
  const from = clamp(
    source.offset,
    0,
    Number.isFinite(fileEnd) ? fileEnd : source.offset,
  );
  const to = Math.min(fileEnd, source.offsetEnd ?? fileEnd);
  return { from, to: to > from + 0.05 ? to : fileEnd };
}

/**
 * Contents of the concat-demuxer list that plays the looped part of a
 * background video again and again until `length` seconds are covered (one
 * file is open at a time, so a long video doesn't use more memory).
 */
export function buildBackgroundLoopList(
  path: string,
  source: BackgroundSource,
  length: number,
  /** Seconds already played before this export range (keeps the loop in step). */
  skip = 0,
): string {
  const { from, to } = loopPart(source);
  const part = Number.isFinite(to) ? to - from : length + skip;
  const phase = part > 0.1 ? skip % part : 0;
  const count = Math.max(
    1,
    Math.ceil((length + phase) / Math.max(0.1, part)) + 1,
  );
  const file = `file '${path.replace(/'/g, "'\\''")}'`;
  const outpoint =
    Number.isFinite(to) && to < source.fileDuration - 0.01
      ? `\noutpoint ${num(to)}`
      : "";
  const entry = (start: number) =>
    file + (start > 0.001 ? `\ninpoint ${num(start)}` : "") + outpoint;
  return (
    Array.from({ length: count }, (_, i) =>
      entry(i === 0 ? from + phase : from),
    ).join("\n") + "\n"
  );
}

function num(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString();
}

const even = (v: number) => {
  const r = Math.max(2, Math.round(v));
  return r - (r % 2);
};

export interface BackgroundFilterInput {
  /** Label of the main picture so far (e.g. "0:v"). */
  input: string;
  output: string;
  /** Size of the picture (output keeps it). */
  width: number;
  height: number;
  fps: number;
  /** Length of the picture (seconds). */
  duration: number;
  /** Pixels cut off each side, at THIS picture's size. */
  cut: number;
  videoBox: Box;
  backgroundBox: Box;
  /**
   * FFmpeg input index of the background (already looped / an image), shown
   * from `at` for `length` seconds. null: black.
   */
  background: { index: number; at: number; length: number } | null;
}

/**
 * Filter graph part: background (black base when it doesn't cover the whole
 * picture for the whole time) + the cut, resized main video on top.
 */
export function buildBackgroundFilter(input: BackgroundFilterInput): string {
  const { width, height, fps, duration, videoBox, backgroundBox } = input;
  const parts: string[] = [];
  const cut = Math.max(0, Math.min(input.cut, width / 4, height / 4));
  const cutW = even(width - 2 * cut);
  const cutH = even(height - 2 * cut);
  const vw = even(width * videoBox.width);
  const vh = even(height * videoBox.height);
  const vx = Math.round(width * videoBox.x);
  const vy = Math.round(height * videoBox.y);

  const bg = input.background;
  const coversAll =
    bg !== null &&
    bg.at <= 0.001 &&
    bg.length >= duration - 0.001 &&
    backgroundBox.x <= 0 &&
    backgroundBox.y <= 0 &&
    backgroundBox.x + backgroundBox.width >= 1 &&
    backgroundBox.y + backgroundBox.height >= 1;

  let base: string;
  if (bg && coversAll) {
    // The background fills everything: it is the base itself.
    const bw = even(width * backgroundBox.width);
    const bh = even(height * backgroundBox.height);
    const crop =
      bw !== width || bh !== height
        ? `,crop=${width}:${height}:${Math.round(-width * backgroundBox.x)}:${Math.round(-height * backgroundBox.y)}`
        : "";
    parts.push(
      `[${bg.index}:v]setpts=PTS-STARTPTS,fps=${num(fps)},scale=${bw}:${bh},setsar=1${crop},format=yuv420p,` +
        `tpad=stop_mode=clone:stop_duration=1,trim=duration=${num(duration)}[bgbase]`,
    );
    base = "bgbase";
  } else {
    parts.push(
      `color=c=black:s=${width}x${height}:r=${num(fps)}:d=${num(duration)},format=yuv420p[bgblack]`,
    );
    base = "bgblack";
    if (bg) {
      const bw = even(width * backgroundBox.width);
      const bh = even(height * backgroundBox.height);
      parts.push(
        `[${bg.index}:v]setpts=PTS-STARTPTS,fps=${num(fps)},scale=${bw}:${bh},setsar=1,` +
          `trim=duration=${num(bg.length)},setpts=PTS+${num(bg.at)}/TB[bgsrc]`,
        `[bgblack][bgsrc]overlay=x=${Math.round(width * backgroundBox.x)}:y=${Math.round(height * backgroundBox.y)}:` +
          `eof_action=pass:enable='between(t,${num(bg.at)},${num(bg.at + bg.length)})'[bgplaced]`,
      );
      base = "bgplaced";
    }
  }
  parts.push(
    `[${input.input}]crop=${cutW}:${cutH}:${Math.round(cut)}:${Math.round(cut)},scale=${vw}:${vh},setsar=1[bgmain]`,
    `[${base}][bgmain]overlay=x=${vx}:y=${vy}:shortest=1[${input.output}]`,
  );
  return parts.join(";");
}
