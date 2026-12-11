/**
 * Piece-by-piece rendering plan (pure, unit-tested with `node --test`).
 *
 * Instead of one huge FFmpeg filter graph (which can stall or buffer the
 * whole video on a phone), every timeline item is rendered by its OWN small
 * FFmpeg run, then the pieces are joined without re-encoding and the
 * original audio is added once:
 *
 *   piece i  = clip | freeze (zoomed still)      [+ transition at its start]
 *   final    = concat(pieces) re-encoded ONCE + original audio for the range
 *
 * The final step re-encodes instead of copying: a phone's hardware encoder
 * writes slightly different H.264 headers (SPS) into each piece, and a
 * stream-copied join keeps only the first one, so Android's hardware decoder
 * showed GREEN frames in later pieces. One encode gives one clean header.
 * Pieces are encoded at a higher bitrate to offset the second encode.
 *
 * Sync: piece boundaries are computed in WHOLE FRAMES from the timeline, and
 * every piece is cut to its exact frame count, so the joined video has
 * exactly round(duration * fps) frames and lines up with the audio.
 *
 * A transition into item i is rendered inside piece i as an OVERLAP: the
 * previous item's last seconds (still moving) are mixed with item i's first
 * seconds, so the effect shows between two different moments. Item i still
 * starts at the cut and the audio is the untouched original, so nothing is
 * skipped and lengths never change.
 *
 * Only filters present in the bundled FFmpegKit "min" build are used.
 */

import type {
  BlurRegion,
  Box,
  FrameSettings,
  FreezeEffect,
  LogoBorder,
  LogoCrop,
  LogoShape,
  Timeline,
  TransitionKind,
  ZoomDirection,
} from "@/types/edit";
import { buildBlurFilter } from "../timeline/blur.ts";
import { buildBackgroundFilter } from "../timeline/background.ts";
import { freezeStillTime } from "../timeline/editTimeline.ts";
import { buildFrameFilter } from "../timeline/frame.ts";
import { buildLogoFilter, hasLogoStyle } from "../timeline/logoShape.ts";
import {
  buildMirrorFilter,
  buildOriginalVolumeFilter,
} from "../timeline/parts.ts";
import {
  cutRanges,
  freezeZoomFilter,
  outputDuration,
  setptsExpression,
  sourceToOutput,
  timeRanges,
  type SlowPart,
} from "../timeline/stretch.ts";
import { clampSubtitleY, DEFAULT_SUBTITLE_Y } from "../dub/subtitleStyle.ts";

export interface SourceInfo {
  /** Display width/height (rotation applied). */
  width: number;
  height: number;
  frameRate: number;
  hasAudio: boolean;
  videoBitrate: number;
}

export type VideoEncoder = "h264_mediacodec" | "mpeg4";

const AUDIO_RATE = 48000;
const DEFAULT_FPS = 30;
const MAX_FPS = 60;
const FALLBACK_BITRATE = 8_000_000;
const MAX_BITRATE = 20_000_000;

export interface PiecePlan {
  index: number;
  frames: number;
  content:
    | { type: "clip"; sourceStart: number }
    | {
        type: "freeze";
        freeze: FreezeEffect;
        zoomFrom: number;
        zoomTo: number;
      };
  /**
   * Transition INTO this piece. The outgoing layer is the last `frames` of
   * the previous piece's rendered file (`fromPiece`), so it already contains
   * a freeze's zoom, and nothing re-reads the long source video.
   */
  transitionIn: {
    kind: TransitionKind;
    frames: number;
    fromPiece: number;
  } | null;
}

/**
 * xfade options for a transition kind (built-in xfade transitions in
 * FFmpeg 6.0). Checkerboard and snow drift use maskTransition instead.
 */
export function xfadeTransition(kind: TransitionKind): string {
  switch (kind) {
    case "wipe":
      return "transition=wipeleft";
    case "pixelize":
      return "transition=pixelize";
    case "elastic":
      return "transition=squeezeh";
    case "checkerboard":
    case "snowdrift":
    case "wave":
      // Rendered with maskTransition (fast); xfade fade is only a fallback.
      return "transition=fade";
    default:
      return `transition=${kind}`;
  }
}

/**
 * Fast mask-based version of a transition, or null to use xfade.
 * `expr` is a geq expression giving 0 (old picture) .. 255 (new picture);
 * X/W and Y/H are relative so it works on every plane; T is seconds.
 */
export function maskTransition(
  kind: TransitionKind,
  seconds: number,
  width: number,
  height: number,
): { width: number; height: number; expr: string; smooth?: boolean } | null {
  const progress = `clip(T/${num(seconds, 4)},0,1)`;
  switch (kind) {
    case "checkerboard": {
      // 8 squares across. Even squares change in the first half, odd ones
      // in the second half, each with a short soft fade.
      const rows = even((8 * height) / width);
      const parity = `mod(floor(X/W*8)+floor(Y/H*${rows}),2)`;
      return {
        width: 8,
        height: rows,
        expr: `255*clip((${progress}-${parity}*0.5)*2,0,1)`,
      };
    }
    case "snowdrift": {
      // Chunky snow: a noisy edge drifting from the top to the bottom.
      const cols = 72;
      return {
        width: cols,
        height: even((cols * height) / width),
        expr: `255*gte(${progress}*1.6-0.6*Y/H-0.4*random(0),0)`,
      };
    }
    case "wave": {
      // A soft, gently waving edge moving from the top-right corner to the
      // bottom-left: d = 0 at the top-right, 1 at the bottom-left. Enlarged
      // smoothly (not blocky) so the edge stays soft.
      const cols = 48;
      const d = "((1-X/W)+Y/H)/2";
      // Big, round curves (deep, few bends) that roll as it moves.
      const amplitude = 0.08;
      const ripple = `${amplitude}*sin(2*PI*1.2*(X/W+Y/H)+T*2.5)`;
      const soft = 0.12;
      const reach = amplitude + soft;
      const front = `(${progress}*${num(1 + 2 * reach, 4)}-${num(reach, 4)})`;
      return {
        width: cols,
        height: even((cols * height) / width),
        expr: `255*clip((${front}-${d}-${ripple})/${soft},0,1)`,
        smooth: true,
      };
    }
    default:
      return null;
  }
}

/** Fixed-precision number for filter strings (avoids 1e-7 style output). */
function num(value: number, digits = 3): string {
  return Number(value.toFixed(digits)).toString();
}

function even(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded - (rounded % 2);
}

export function outputFps(source: SourceInfo): number {
  const fps = source.frameRate;
  if (!Number.isFinite(fps) || fps < 10) return DEFAULT_FPS;
  return Math.min(MAX_FPS, Math.round(fps * 100) / 100);
}

function zoomOrigin(direction: ZoomDirection): { x: string; y: string } {
  const right = "iw-iw/zoom";
  const bottom = "ih-ih/zoom";
  switch (direction) {
    case "top-left":
      return { x: "0", y: "0" };
    case "top-right":
      return { x: right, y: "0" };
    case "bottom-left":
      return { x: "0", y: bottom };
    case "bottom-right":
      return { x: right, y: bottom };
    default:
      return { x: "(iw-iw/zoom)/2", y: "(ih-ih/zoom)/2" };
  }
}

/**
 * Split the (cropped) timeline into pieces with exact frame counts.
 * Items shorter than one frame are skipped.
 */
export function planPieces(timeline: Timeline, fps: number): PiecePlan[] {
  const toFrame = (seconds: number) => Math.round(seconds * fps);
  // The very end rounds DOWN: a 40.033 s video at 30 fps has 1200 frames,
  // not 1201, so never ask the last piece for a frame that doesn't exist.
  const lastFrame = Math.floor(timeline.outputDuration * fps + 1e-6);
  const endFrame = (seconds: number) => Math.min(lastFrame, toFrame(seconds));
  const plans: PiecePlan[] = [];
  const planIndexOfItem = new Map<number, number>();

  timeline.items.forEach((item, i) => {
    const frames = endFrame(item.outputEnd) - endFrame(item.outputStart);
    if (frames <= 0) return;

    planIndexOfItem.set(i, plans.length);
    plans.push({
      index: plans.length,
      frames,
      content:
        item.type === "clip"
          ? { type: "clip", sourceStart: item.sourceStart }
          : {
              type: "freeze",
              freeze: item.freeze,
              zoomFrom: item.freeze.zoomFrom,
              zoomTo: item.freeze.zoomTo,
            },
      transitionIn: null,
    });
  });

  for (const cut of timeline.cuts) {
    if (!cut.transition) continue;
    const afterPlan = planIndexOfItem.get(cut.afterItemIndex + 1);
    const beforePlan = planIndexOfItem.get(cut.afterItemIndex);
    if (afterPlan === undefined || beforePlan === undefined) continue;

    const frames = Math.min(
      Math.max(1, toFrame(cut.transition.duration)),
      plans[afterPlan].frames,
      plans[beforePlan].frames,
    );
    if (frames < 2) continue; // too short to see; plain cut

    plans[afterPlan].transitionIn = {
      kind: cut.transition.kind,
      frames,
      fromPiece: beforePlan,
    };
  }

  return plans;
}

export interface PieceArgsInput {
  piece: PiecePlan;
  source: SourceInfo;
  inputPath: string;
  outputPath: string;
  encoder: VideoEncoder;
  /** Rendered file of the previous piece (required when transitionIn). */
  previousPiecePath?: string;
}

/** FFmpeg arguments that render ONE piece (video only, exact frame count). */
export function buildPieceArgs(input: PieceArgsInput): string[] {
  const { piece, source, inputPath, outputPath, encoder, previousPiecePath } =
    input;
  const width = even(source.width);
  const height = even(source.height);
  const fps = outputFps(source);
  const normalise = `fps=${fps},scale=${width}:${height}:flags=bicubic,setsar=1,format=yuv420p,settb=AVTB`;

  const zoomStill = (
    label: string,
    freeze: FreezeEffect,
    frames: number,
    from: number,
    to: number,
    out: string,
  ) => {
    // Smoothstep easing: gradual start and gradual stop (cinematic, no jerk).
    const p = `(on/${Math.max(1, frames - 1)})`;
    const zoom =
      from === to
        ? num(to)
        : `${num(from)}+(${num(to - from)})*${p}*${p}*(3-2*${p})`;
    const origin = zoomOrigin(freeze.zoomDirection);
    return (
      `[${label}]trim=end_frame=1,setpts=PTS-STARTPTS,` +
      // Upscale first so zoompan's integer crop steps are sub-pixel: no jitter.
      `scale=${width * 2}:${height * 2}:flags=lanczos,` +
      `zoompan=z='${zoom}':x='${origin.x}':y='${origin.y}':d=${frames}:s=${width}x${height}:fps=${fps},` +
      `${normalise}[${out}]`
    );
  };

  // Every input is seeked AND length-limited (-t), so FFmpeg decodes only
  // what this piece needs. Without -t, FFmpeg 6.0 (the version on the phone)
  // keeps decoding to the end of the video and holds the frames in memory:
  // that used ~3.5 GB and Android killed the app.
  const STILL_READ_SECONDS = 0.25;
  const inputs: string[] =
    piece.content.type === "clip"
      ? [
          "-ss",
          num(piece.content.sourceStart),
          "-t",
          num(piece.frames / fps + 0.5),
          "-i",
          inputPath,
        ]
      : [
          "-ss",
          num(freezeStillTime(piece.content.freeze)),
          "-t",
          num(STILL_READ_SECONDS),
          "-i",
          inputPath,
        ];
  const filters: string[] = [];
  const own = piece.transitionIn ? "o" : "v";

  if (piece.content.type === "clip") {
    // At the very end of the video the clip can be a few frames short of
    // what the plan expects: repeat its last frame. Without this, a
    // transition into a short last clip waits for frames that never come
    // and the phone's FFmpeg (6.0) hangs for ever (stuck at 64%).
    filters.push(
      `[0:v]${normalise},tpad=stop_mode=clone:stop_duration=${num(1 + 1 / fps)},trim=end_frame=${piece.frames}[${own}]`,
    );
  } else {
    filters.push(
      zoomStill(
        "0:v",
        piece.content.freeze,
        piece.frames,
        piece.content.zoomFrom,
        piece.content.zoomTo,
        own,
      ),
    );
  }

  if (piece.transitionIn) {
    const { kind, frames } = piece.transitionIn;
    if (!previousPiecePath)
      throw new Error("A transition needs the previous piece's file.");
    // Input 1: the LAST `frames` of the previous piece, still MOVING (an
    // overlap transition between two different moments, so the effect is
    // clearly visible). -sseof seeks that far before its end; -t limits the
    // read. The incoming piece still starts at the cut and the original
    // audio is untouched, so nothing is skipped and sync is kept.
    inputs.push(
      "-sseof",
      num(-frames / fps, 4),
      "-t",
      num(frames / fps + STILL_READ_SECONDS),
      "-i",
      previousPiecePath,
    );
    const mask = maskTransition(kind, frames / fps, width, height);
    // If the read comes up a frame short, repeat its last frame.
    const outgoing = (length: number) =>
      `[1:v]setpts=PTS-STARTPTS,${normalise},` +
      `tpad=stop_mode=clone:stop_duration=${num(length / fps + 1)},trim=end_frame=${length}[h]`;

    if (!mask) {
      filters.push(outgoing(frames));
      filters.push(
        `[h][o]xfade=${xfadeTransition(kind)}:duration=${num(frames / fps, 4)}:offset=0[v]`,
      );
    } else {
      // Mask transitions: the pattern is computed on a TINY image and
      // enlarged with hard edges, then mixes old (A) into new (B). This is
      // ~100x faster than a per-pixel xfade expression on a phone.
      // A is padded to the whole piece; after the transition the mask is
      // fully "new", so only B shows.
      filters.push(outgoing(piece.frames));
      filters.push(
        `color=c=black:s=${mask.width}x${mask.height}:r=${fps}:d=${num(piece.frames / fps + 1)},format=yuv420p,` +
          `geq=lum='${mask.expr}':cb='${mask.expr}':cr='${mask.expr}',` +
          `scale=${width}:${height}:flags=${mask.smooth ? "bilinear" : "neighbor"},format=yuv420p,setsar=1,settb=AVTB,` +
          `trim=end_frame=${piece.frames}[m]`,
      );
      filters.push(`[h][o][m]maskedmerge[v]`);
    }
  }

  const videoCodec = videoCodecArgs(encoder, source, "piece");

  return [
    "-y",
    ...inputs,
    "-filter_complex",
    filters.join(";"),
    "-map",
    "[v]",
    "-frames:v",
    String(piece.frames),
    "-an",
    ...videoCodec,
    outputPath,
  ];
}

/**
 * Encoder arguments. Pieces are temporary, so they get twice the bitrate
 * (and a finer mpeg4 quantiser) to keep quality after the final encode.
 */
export function videoCodecArgs(
  encoder: VideoEncoder,
  source: SourceInfo,
  stage: "piece" | "final",
): string[] {
  const fps = outputFps(source);
  const base =
    source.videoBitrate > 0
      ? Math.round(source.videoBitrate)
      : FALLBACK_BITRATE;
  const bitrate = Math.min(MAX_BITRATE, stage === "piece" ? base * 2 : base);
  return encoder === "h264_mediacodec"
    ? [
        "-c:v",
        "h264_mediacodec",
        "-b:v",
        String(bitrate),
        "-g",
        String(Math.round(fps)),
      ]
    : [
        "-c:v",
        "mpeg4",
        "-q:v",
        stage === "piece" ? "2" : "3",
        "-g",
        String(Math.round(fps)),
      ];
}

/**
 * Edit-page preview only: join the finished pieces WITHOUT encoding the
 * picture again (stream copy), plus the original sound of the range (also
 * copied). Much faster than the final encode; the export never uses it.
 */
export function buildCopyJoinArgs(input: {
  listPath: string;
  inputPath: string;
  outputPath: string;
  rangeStart: number;
  duration: number;
  hasAudio: boolean;
}): string[] {
  return [
    "-y",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    input.listPath,
    ...(input.hasAudio
      ? [
          "-ss",
          num(input.rangeStart, 3),
          "-t",
          num(input.duration, 3),
          "-i",
          input.inputPath,
        ]
      : []),
    "-map",
    "0:v:0",
    ...(input.hasAudio ? ["-map", "1:a:0", "-c:a", "copy"] : []),
    "-c:v",
    "copy",
    "-movflags",
    "+faststart",
    input.outputPath,
  ];
}

/** Contents of the concat-demuxer list file. */
export function buildConcatList(piecePaths: string[]): string {
  return (
    piecePaths.map((p) => `file '${p.replace(/'/g, "'\\''")}'`).join("\n") +
    "\n"
  );
}

export interface FinalArgsInput {
  /**
   * Only the sound (an .m4a): the same mix and timing as the video export,
   * without any picture work (no pieces are needed; `listPath` is unused).
   */
  audioOnly?: boolean;
  listPath: string;
  inputPath: string;
  outputPath: string;
  /** Source time where the exported range starts (audio start). */
  rangeStart: number;
  /** Exported length in seconds. */
  duration: number;
  hasAudio: boolean;
  source: SourceInfo;
  encoder: VideoEncoder;
  /**
   * ⇋ Mirror: stretches flipped left <-> right (source times). Applied
   * first, so blur boxes sit where the user saw them on the flipped picture.
   */
  mirrors?: { start: number; end: number }[];
  /**
   * Pieces removed with the part handles / 🗑 Delete part: OUTPUT times
   * (relative to the range, before the speed change). Cut out of the
   * finished picture and sound together at the very end, so all timing
   * before it stays as it is.
   */
  removed?: { start: number; end: number }[];
  /** User blur regions (source times); applied in this final encode. */
  blurs?: BlurRegion[];
  /**
   * AI Dub: the Burmese voice track (source timeline, plain path) mixed with
   * the original sound. Volumes are 0-1 (1 = unchanged).
   */
  dub?: { path: string; originalVolume: number; voiceVolume: number } | null;
  /**
   * Burmese subtitles as transparent images (plain paths), with times
   * already relative to the exported range. Drawn last: above the blur.
   */
  subtitles?: { path: string; start: number; end: number }[];
  /**
   * Text (and later image) layers as transparent images: top-left x/y and
   * width as fractions of the picture, OUTPUT times. Drawn above the blur,
   * below the subtitles.
   */
  layers?: {
    path: string;
    start: number;
    end: number;
    x: number;
    y: number;
    width: number;
    /** 0..1 (missing = fully visible). */
    opacity?: number;
    /** Image logos: own height / width, shape and border (see logoShape). */
    aspect?: number;
    shape?: LogoShape;
    border?: LogoBorder | null;
    crop?: LogoCrop;
  }[];
  /**
   * Your own audio: play `length` s of the file from `offset`, starting at
   * OUTPUT time `at` (relative to the range), at `volume`.
   */
  audios?: {
    path: string;
    offset: number;
    length: number;
    at: number;
    volume: number;
  }[];
  /**
   * Speed of the whole finished video (0.5-2; 1 = normal). Applied last,
   * to the picture and all sound together (voices keep their pitch).
   */
  speed?: number;
  /** Border around the picture for the whole video (null: none). */
  frame?: FrameSettings | null;
  /**
   * Background: the main picture is cut by `cut` px (at the picture's size)
   * on every side, resized into `videoBox` and placed over the background.
   * A video background is a concat list (`list: true`, already looped); an
   * image is read as a still picture. Times are OUTPUT times.
   */
  background?: {
    cut: number;
    videoBox: Box;
    backgroundBox: Box;
    source: {
      path: string;
      list: boolean;
      at: number;
      length: number;
    } | null;
  } | null;
  /** Original sound volume when your own audio is mixed in (no voice). */
  originalVolume?: number;
  /**
   * 🔊 Original sound per part (OUTPUT times relative to the range, before
   * removed pieces are cut): 0 = silent there, null = the main volume.
   */
  partVolumes?: { start: number; end: number; volume: number | null }[];
  /**
   * Other videos on top (picture-in-picture): `length` s of the clip from
   * `offset`, shown from OUTPUT time `at`, placed like a layer; its sound
   * mixed in at `volume` (0 = muted).
   */
  videos?: {
    path: string;
    offset: number;
    length: number;
    at: number;
    x: number;
    y: number;
    width: number;
    volume: number;
    hasAudio: boolean;
    /** Own height / width, shape and border (see logoShape). */
    aspect?: number;
    shape?: LogoShape;
    border?: LogoBorder | null;
    crop?: LogoCrop;
  }[];
  /** Bottom edge of the subtitles as a fraction of the height (default 0.95). */
  subtitleBottomY?: number;
  /** The subtitles' zoom (corner handle; missing = 1). */
  subtitleZoom?: number;
  /**
   * Parts played slower (times relative to the range start) so long Burmese
   * lines fit; the output gets longer. Applied after the blur, before the
   * subtitles. Subtitle times must already be OUTPUT times.
   */
  slowParts?: SlowPart[];
  /** Where the voice track starts for this range (OUTPUT time of rangeStart). */
  voiceStart?: number;
}

/**
 * The original sound of a video with slowed, held or cut parts, stretch by
 * stretch. `silent` > 0: that many (output) seconds of silence. Silent: a
 * freeze, anything slower than atempo's 0.5 limit (it would crash the
 * phone's FFmpeg), and stretches where the sound is off (`volumes` 0, as
 * OUTPUT times). Silent neighbours are one; cut stretches are left out.
 */
export function soundRanges(
  parts: SlowPart[],
  duration: number,
  volumes: { start: number; end: number; volume: number | null }[],
): { start: number; end: number; speed: number; silent: number }[] {
  const off: { start: number; end: number }[] = [];
  for (const v of [...volumes].sort((a, b) => a.start - b.start)) {
    if (v.volume !== 0) continue;
    const last = off[off.length - 1];
    if (last && v.start - last.end < 0.01) last.end = Math.max(last.end, v.end);
    else off.push({ start: v.start, end: v.end });
  }
  const ranges: ReturnType<typeof soundRanges> = [];
  for (const r of timeRanges(parts, duration)) {
    if (r.cut) continue;
    const length = (r.end - r.start) / r.speed;
    const at = sourceToOutput(r.start, parts);
    const silent =
      r.pause ||
      r.speed < 0.5 ||
      off.some((o) => at >= o.start - 0.01 && at + length <= o.end + 0.01);
    const last = ranges[ranges.length - 1];
    if (silent && last && last.silent > 0) {
      last.end = r.end;
      last.silent += length;
    } else {
      ranges.push({
        start: r.start,
        end: r.end,
        speed: r.speed,
        silent: silent ? length : 0,
      });
    }
  }
  return ranges;
}

/**
 * Join the pieces (re-encoding the video ONCE, so the file has a single
 * consistent H.264 header), apply any blur regions, and add the original
 * audio for the same range.
 */
export function buildFinalArgs(input: FinalArgsInput): string[] {
  const {
    listPath,
    inputPath,
    outputPath,
    rangeStart,
    duration,
    hasAudio,
    source,
    encoder,
    dub,
  } = input;
  const slowParts = (input.slowParts ?? []).filter(
    (p) => p.end > p.start && (p.cut || p.speed < 1),
  );
  // The exported length: the range, plus what the slowed parts add.
  const outDuration = slowParts.length
    ? outputDuration(duration, slowParts)
    : duration;

  // ---- Inputs (index 0 = the joined pieces).
  const inputs: string[] = [];
  let nextIndex = 1;
  const addInput = (args: string[]) => {
    inputs.push(...args);
    return nextIndex++;
  };

  // Original sound: one input for the range, or (with slowed parts) one per
  // normal/slowed stretch so each can be slowed separately (no buffering).
  // Silent stretches (freezes, parts without 🔊 Sound) read nothing: a video
  // cut to its voice has hundreds of short stretches.
  const audioRanges = hasAudio
    ? slowParts.length
      ? soundRanges(slowParts, duration, input.partVolumes ?? [])
      : [{ start: 0, end: duration, speed: 1, silent: 0 }]
    : [];
  const audioIndexes = audioRanges.map((r) =>
    r.silent > 0
      ? -1
      : addInput([
          "-ss",
          num(rangeStart + r.start),
          "-t",
          num(r.end - r.start),
          "-i",
          inputPath,
        ]),
  );
  const dubIndex = dub
    ? addInput([
        "-ss",
        num(input.voiceStart ?? rangeStart),
        "-t",
        num(outDuration),
        "-i",
        dub.path,
      ])
    : -1;
  const audios = (input.audios ?? []).filter((a) => a.length > 0.05);
  const audioLayerIndexes = audios.map((a) =>
    addInput(["-ss", num(a.offset), "-t", num(a.length), "-i", a.path]),
  );
  const videos = (input.videos ?? []).filter((v) => v.length > 0.05);
  const videoIndexes = videos.map((v) =>
    addInput(["-ss", num(v.offset), "-t", num(v.length), "-i", v.path]),
  );
  const audioOnly = input.audioOnly === true;
  // Audio only: no pictures (layers, subtitles) are read at all.
  const layers = audioOnly
    ? []
    : (input.layers ?? []).filter((l) => l.end > l.start);
  const layerIndexes = layers.map((l) => addInput(["-i", l.path]));
  const background = audioOnly ? null : (input.background ?? null);
  const backgroundSource =
    background?.source && background.source.length > 0.05
      ? background.source
      : null;
  const backgroundIndex = backgroundSource
    ? addInput(
        backgroundSource.list
          ? ["-f", "concat", "-safe", "0", "-i", backgroundSource.path]
          : [
              "-loop",
              "1",
              "-framerate",
              num(outputFps(source)),
              "-t",
              num(backgroundSource.length + 1),
              "-i",
              backgroundSource.path,
            ],
      )
    : -1;
  const subtitles = audioOnly
    ? []
    : (input.subtitles ?? []).filter((s) => s.end > s.start);
  const subtitleIndexes = subtitles.map((s) => addInput(["-i", s.path]));

  // ---- Video: blur (source timing) -> slow parts -> layers -> subtitles
  //      (output timing).
  const graphParts: string[] = [];
  let videoLabel = "0:v";
  let finalVideo: string | null = null;
  const nextVideo = (name: string, isLast: boolean) => (isLast ? "vout" : name);
  const hasStretch = slowParts.length > 0;
  const hasSubtitles = subtitles.length > 0;
  const hasLayers = layers.length > 0;
  const hasVideos = videos.length > 0;
  const hasFrame = Boolean(input.frame);
  const hasBackground = Boolean(background);

  // ---- The picture (skipped for an audio-only export).
  const mirrorFilter = audioOnly
    ? null
    : buildMirrorFilter(
        input.mirrors ?? [],
        rangeStart,
        duration,
        "0:v",
        "vmir",
      );
  if (!audioOnly) {
    let blurFilter = buildBlurFilter(
      input.blurs ?? [],
      even(source.width),
      even(source.height),
      rangeStart,
      rangeStart + duration,
      "0:v",
      "vout",
    );
    if (mirrorFilter) {
      // Flipped first; everything after reads the flipped picture.
      const last =
        !blurFilter &&
        !hasStretch &&
        !hasBackground &&
        !hasVideos &&
        !hasLayers &&
        !hasFrame &&
        !hasSubtitles;
      graphParts.push(
        last ? mirrorFilter.replace(/\[vmir\]$/, "[vout]") : mirrorFilter,
      );
      videoLabel = last ? "vout" : "vmir";
      blurFilter = blurFilter?.split("[0:v]").join("[vmir]") ?? null;
    }
    if (blurFilter) {
      const label = nextVideo(
        "vblur",
        !hasStretch &&
          !hasBackground &&
          !hasVideos &&
          !hasLayers &&
          !hasFrame &&
          !hasSubtitles,
      );
      graphParts.push(
        label === "vout"
          ? blurFilter
          : blurFilter.replace(/\[vout\]$/, `[${label}]`),
      );
      videoLabel = label;
    }
    if (hasStretch) {
      // Re-time frames so each slowed part lasts longer; fps re-fills the
      // frames at a steady rate (frames repeat in the slowed parts).
      const label = nextVideo(
        "vslow",
        !hasBackground &&
          !hasVideos &&
          !hasLayers &&
          !hasFrame &&
          !hasSubtitles,
      );
      // ✂ Cut to voice: the frames of cut stretches are dropped first.
      const cuts = cutRanges(slowParts);
      const drop = cuts.length
        ? `select='not(${cuts
            .map(
              (r) =>
                `gte(t,${num(r.start - 0.001)})*lt(t,${num(r.end - 0.001)})`,
            )
            .join("+")})',`
        : "";
      // A freeze just before a cut to the end has no later frame to last
      // until: the last frame is repeated up to the full length.
      const fill = cuts.length
        ? `,tpad=stop_mode=clone:stop_duration=${num(
            1 +
              slowParts.reduce(
                (n, p) =>
                  p.pause ? Math.max(n, (p.end - p.start) / p.speed) : n,
                0,
              ),
          )},trim=duration=${num(outDuration)}`
        : "";
      // Freezes: the held frame slowly zooms in.
      const zoom = freezeZoomFilter(
        slowParts,
        even(source.width),
        even(source.height),
      );
      graphParts.push(
        `[${videoLabel}]${drop}setpts='${setptsExpression(slowParts)}',fps=${num(outputFps(source))}${fill}` +
          `${zoom ? `,${zoom}` : ""}[${label}]`,
      );
      videoLabel = label;
    }
    if (background) {
      // The main picture, cut and smaller, over the background (below
      // videos, images, the frame and subtitles, which use the whole picture).
      const label = nextVideo(
        "vbg",
        !hasVideos && !hasLayers && !hasFrame && !hasSubtitles,
      );
      graphParts.push(
        buildBackgroundFilter({
          input: videoLabel,
          output: label,
          width: even(source.width),
          height: even(source.height),
          fps: outputFps(source),
          duration: outDuration,
          cut: background.cut,
          videoBox: background.videoBox,
          backgroundBox: background.backgroundBox,
          background: backgroundSource
            ? {
                index: backgroundIndex,
                at: backgroundSource.at,
                length: backgroundSource.length,
              }
            : null,
        }),
      );
      videoLabel = label;
    }
    if (hasVideos) {
      // Each clip at its place and width, its own clock starting at `at`;
      // shown only during its time (below images, text and subtitles).
      videos.forEach((v, i) => {
        const label = nextVideo(
          `vv${i}`,
          i === videos.length - 1 && !hasLayers && !hasFrame && !hasSubtitles,
        );
        if (hasLogoStyle(v.shape, v.border)) {
          // ▢ / ◯ shape and border first, then its clock.
          graphParts.push(
            ...buildLogoFilter({
              id: `pv${i}`,
              inputLabel: `${videoIndexes[i]}:v`,
              outputLabel: `pq${i}`,
              width: source.width * v.width,
              aspect: v.aspect ?? 1,
              shape: v.shape,
              border: v.border,
              crop: v.crop,
            }),
            `[pq${i}]setpts=PTS-STARTPTS+${num(v.at)}/TB[pip${i}]`,
          );
        } else {
          graphParts.push(
            `[${videoIndexes[i]}:v]scale=${even(source.width * v.width)}:-2,` +
              `setpts=PTS-STARTPTS+${num(v.at)}/TB[pip${i}]`,
          );
        }
        graphParts.push(
          `[${videoLabel}][pip${i}]overlay=x=main_w*${num(v.x)}:y=main_h*${num(v.y)}:` +
            `eof_action=pass:enable='between(t,${num(v.at)},${num(v.at + v.length)})'[${label}]`,
        );
        videoLabel = label;
      });
    }
    if (hasLayers) {
      // Each layer at its place and width, only during its time.
      layers.forEach((l, i) => {
        const label = nextVideo(
          `vl${i}`,
          i === layers.length - 1 && !hasFrame && !hasSubtitles,
        );
        const faded = l.opacity !== undefined && l.opacity < 1;
        if (hasLogoStyle(l.shape, l.border)) {
          // ▢ / ◯ shape and border (already RGBA), then the opacity.
          graphParts.push(
            ...buildLogoFilter({
              id: `pl${i}`,
              inputLabel: `${layerIndexes[i]}:v`,
              outputLabel: faded ? `lq${i}` : `lay${i}`,
              width: source.width * l.width,
              aspect: l.aspect ?? 1,
              shape: l.shape,
              border: l.border,
              crop: l.crop,
            }),
          );
          if (faded)
            graphParts.push(
              `[lq${i}]colorchannelmixer=aa=${num(l.opacity!)}[lay${i}]`,
            );
        } else {
          graphParts.push(
            `[${layerIndexes[i]}:v]scale=${even(source.width * l.width)}:-1` +
              (faded
                ? `,format=rgba,colorchannelmixer=aa=${num(l.opacity!)}`
                : "") +
              `[lay${i}]`,
          );
        }
        graphParts.push(
          `[${videoLabel}][lay${i}]overlay=x=main_w*${num(l.x)}:y=main_h*${num(l.y)}:` +
            `enable='between(t,${num(l.start)},${num(l.end)})'[${label}]`,
        );
        videoLabel = label;
      });
    }
    if (input.frame) {
      // Border around the picture (above images/text, below the subtitles).
      const label = nextVideo("vframe", !hasSubtitles);
      graphParts.push(
        buildFrameFilter(
          input.frame,
          even(source.width),
          even(source.height),
          outputFps(source),
          outDuration,
          videoLabel,
          label,
        ),
      );
      videoLabel = label;
    }
    if (hasSubtitles) {
      // Overlaid at the chosen height, centred, 94% of the width (times the
      // corner handle's zoom), during their line.
      const subWidth = even(source.width * 0.94 * (input.subtitleZoom ?? 1));
      const subtitleY = clampSubtitleY(
        input.subtitleBottomY ?? DEFAULT_SUBTITLE_Y,
      );
      subtitles.forEach((s, i) => {
        const label = nextVideo(`vs${i}`, i === subtitles.length - 1);
        graphParts.push(
          `[${subtitleIndexes[i]}:v]scale=${subWidth}:-1[sub${i}]`,
          `[${videoLabel}][sub${i}]overlay=x=(main_w-overlay_w)/2:y=main_h*${num(subtitleY)}-overlay_h:` +
            `enable='between(t,${num(s.start)},${num(s.end)})'[${label}]`,
        );
        videoLabel = label;
      });
    }
    if (
      mirrorFilter ||
      blurFilter ||
      hasStretch ||
      hasBackground ||
      hasVideos ||
      hasLayers ||
      hasFrame ||
      hasSubtitles
    )
      finalVideo = "[vout]";
  }

  // ---- Audio: original (slowed parts stretched, pitch kept) + Burmese voice.
  let originalLabel: string | null = null;
  if (hasAudio && hasStretch) {
    audioRanges.forEach((r, k) => {
      // A commentary freeze: the movie's sound is silent while it holds.
      const fit = `aresample=${AUDIO_RATE},aformat=channel_layouts=stereo`;
      graphParts.push(
        r.silent > 0
          ? `aevalsrc=0|0:s=${AUDIO_RATE}:d=${num(r.silent)},aformat=channel_layouts=stereo[ar${k}]`
          : `[${audioIndexes[k]}:a]${fit},${r.speed < 1 ? `atempo=${num(r.speed)}` : "anull"}[ar${k}]`,
      );
    });
    graphParts.push(
      `${audioRanges.map((_, k) => `[ar${k}]`).join("")}concat=n=${audioRanges.length}:v=0:a=1[orig0]`,
    );
    originalLabel = "orig0";
  } else if (hasAudio) {
    originalLabel = `${audioIndexes[0]}:a`;
  }

  // Your own sounds: audio clips, and clips' sound when not muted.
  const ownSounds = [
    ...audios.map((a, i) => ({
      input: audioLayerIndexes[i],
      at: a.at,
      volume: a.volume,
    })),
    ...videos.flatMap((v, i) =>
      v.hasAudio && v.volume > 0
        ? [{ input: videoIndexes[i], at: v.at, volume: v.volume }]
        : [],
    ),
  ];
  // The main original volume (no voice and no own audio: unchanged), with
  // each 🔊 part's own volume inside its times.
  const partVolumes = (input.partVolumes ?? []).filter(
    (r) => r.end - r.start > 0.01 && r.volume != null,
  );
  const originalVolumeFilter = (main: number) =>
    buildOriginalVolumeFilter(main, partVolumes);
  let audioMap: string | null = null;
  if (ownSounds.length > 0) {
    // Your own audio, mixed with the original sound and the Burmese voice.
    const mix: string[] = [];
    if (originalLabel) {
      graphParts.push(
        `[${originalLabel}]${originalVolumeFilter(dub ? dub.originalVolume : (input.originalVolume ?? 1))}[orig]`,
      );
      mix.push("[orig]");
    }
    if (dub) {
      graphParts.push(`[${dubIndex}:a]volume=${num(dub.voiceVolume)}[voice]`);
      mix.push("[voice]");
    }
    ownSounds.forEach((a, i) => {
      const delay = Math.round(Math.max(0, a.at) * 1000);
      graphParts.push(
        `[${a.input}:a]aresample=${AUDIO_RATE},volume=${num(a.volume)},adelay=${delay}:all=1[my${i}]`,
      );
      mix.push(`[my${i}]`);
    });
    graphParts.push(
      mix.length > 1
        ? `${mix.join("")}amix=inputs=${mix.length}:duration=longest:normalize=0,apad[aout]`
        : `${mix[0]}apad[aout]`,
    );
    audioMap = "[aout]";
  } else if (dub && originalLabel) {
    graphParts.push(
      `[${originalLabel}]${originalVolumeFilter(dub.originalVolume)}[orig]`,
      `[${dubIndex}:a]volume=${num(dub.voiceVolume)}[voice]`,
      `[orig][voice]amix=inputs=2:duration=first:normalize=0[aout]`,
    );
    audioMap = "[aout]";
  } else if (dub) {
    graphParts.push(`[${dubIndex}:a]volume=${num(dub.voiceVolume)},apad[aout]`);
    audioMap = "[aout]";
  } else if (originalLabel && partVolumes.length > 0) {
    graphParts.push(`[${originalLabel}]${originalVolumeFilter(1)}[orig]`);
    audioMap = "[orig]";
  } else if (originalLabel === "orig0") {
    audioMap = "[orig0]";
  } else if (originalLabel) {
    audioMap = `${audioIndexes[0]}:a:0`;
  }

  // ---- Removed pieces: cut out of the finished picture and sound together.
  const removed = (input.removed ?? [])
    .map((r) => ({
      start: Math.max(0, r.start),
      end: Math.min(outDuration, r.end),
    }))
    .filter((r) => r.end - r.start > 0.01)
    .sort((a, b) => a.start - b.start);
  const removedLength = removed.reduce((sum, r) => sum + (r.end - r.start), 0);
  const keptLength = Math.max(0.1, outDuration - removedLength);
  if (removed.length > 0) {
    const keep = `not(${removed
      .map((r) => `between(t,${num(r.start)},${num(r.end)})`)
      .join("+")})`;
    if (!audioOnly) {
      const videoIn = (finalVideo ?? "[0:v]").replace(/:0\]$/, "]");
      graphParts.push(
        `${videoIn.startsWith("[") ? videoIn : `[${videoIn}]`}select='${keep}',setpts=N/(${num(outputFps(source))}*TB)[vcut]`,
      );
      finalVideo = "[vcut]";
    }
    if (audioMap) {
      const audioIn = audioMap.startsWith("[")
        ? audioMap
        : `[${audioMap.replace(/:0$/, "")}]`;
      graphParts.push(`${audioIn}aselect='${keep}',asetpts=N/SR/TB[acut]`);
      audioMap = "[acut]";
    }
  }

  // ---- Speed: the finished picture and sound, faster or slower together.
  const speed = Math.min(2, Math.max(0.5, input.speed ?? 1));
  let finalLength = keptLength;
  if (Math.abs(speed - 1) > 0.001 && audioOnly) {
    if (audioMap) {
      const audioIn = audioMap.startsWith("[")
        ? audioMap
        : `[${audioMap.replace(/:0$/, "")}]`;
      graphParts.push(`${audioIn}atempo=${num(speed)}[aspeed]`);
      audioMap = "[aspeed]";
    }
    finalLength = keptLength / speed;
  } else if (Math.abs(speed - 1) > 0.001) {
    const videoIn = (finalVideo ?? "[0:v]").replace(/:0\]$/, "]");
    graphParts.push(
      `${videoIn.startsWith("[") ? videoIn : `[${videoIn}]`}setpts=PTS/${num(speed)},fps=${num(outputFps(source))}[vspeed]`,
    );
    finalVideo = "[vspeed]";
    if (audioMap) {
      const audioIn = audioMap.startsWith("[")
        ? audioMap
        : `[${audioMap.replace(/:0$/, "")}]`;
      graphParts.push(`${audioIn}atempo=${num(speed)}[aspeed]`);
      audioMap = "[aspeed]";
    }
    finalLength = keptLength / speed;
  }

  const audioCodec = ["-c:a", "aac", "-b:a", "160k", "-ar", String(AUDIO_RATE)];
  if (audioOnly) {
    if (!audioMap) throw new Error("This video has no sound to export.");
    return [
      "-y",
      // Input 0 is normally the joined picture; a tiny silent stand-in keeps
      // the other inputs' numbers the same (never used).
      "-f",
      "lavfi",
      "-t",
      "0.1",
      "-i",
      `anullsrc=r=${AUDIO_RATE}:cl=stereo`,
      ...inputs,
      ...(graphParts.length ? ["-filter_complex", graphParts.join(";")] : []),
      "-map",
      audioMap,
      ...audioCodec,
      "-vn",
      "-t",
      num(finalLength),
      "-movflags",
      "+faststart",
      outputPath,
    ];
  }
  return [
    "-y",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    listPath,
    ...inputs,
    ...(graphParts.length ? ["-filter_complex", graphParts.join(";")] : []),
    "-map",
    finalVideo ?? "0:v:0",
    ...(audioMap ? ["-map", audioMap, ...audioCodec] : []),
    ...videoCodecArgs(encoder, source, "final"),
    "-t",
    num(finalLength),
    "-movflags",
    "+faststart",
    outputPath,
  ];
}
