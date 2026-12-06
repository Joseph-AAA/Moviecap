/**
 * ➕ Join to end of main video: the FFmpeg command that writes ONE new main
 * video = the main video + a clip after it. Both are made the same size,
 * frame rate and sound format so they play as one file:
 * - the main video keeps its size;
 * - the clip is fitted inside (nothing cut off) over a blurred, enlarged
 *   copy of itself, so a different shape never shows black bars;
 * - only filters the app's FFmpeg build has (FFmpeg 6 CRASHES the app on an
 *   unknown filter or option instead of failing);
 * - a video without sound gets silence for its length.
 * Pure (no React Native imports) so it runs in `npm test`.
 */

export interface JoinInput {
  /** Main video (plain file path). */
  mainPath: string;
  /** Display size of the main video (rotation applied). */
  width: number;
  height: number;
  frameRate: number;
  mainDuration: number;
  mainHasAudio: boolean;
  /** The clip (plain file path) and the part of it to use. */
  clipPath: string;
  clipOffset: number;
  clipLength: number;
  clipHasAudio: boolean;
  outputPath: string;
  encoder: "h264_mediacodec" | "mpeg4";
  /** Video bitrate for h264_mediacodec (bits per second). */
  bitrate: number;
  /** Read the main video / the clip with the phone's video chip (H.264). */
  mainHwDecode?: boolean;
  clipHwDecode?: boolean;
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const num = (n: number) => String(Math.round(n * 1000) / 1000);
/** Before an `-i`: read this input's H.264 video with the phone's video chip. */
const hwDecoder = (on: boolean | undefined) =>
  on ? ["-c:v", "h264_mediacodec"] : [];

export function buildJoinArgs(input: JoinInput): string[] {
  const w = even(input.width);
  const h = even(input.height);
  const fps = Math.min(60, Math.max(1, Math.round(input.frameRate || 30)));
  const look = `setsar=1,fps=${fps},format=yuv420p`;
  const sound = "aformat=sample_rates=48000:channel_layouts=stereo";

  const graph = [
    `[0:v]scale=${w}:${h},${look}[v0]`,
    `[1:v]split[cb][cf]`,
    // Blurred background: fill the frame, shrink (averaging away detail),
    // soften, stretch back. Same filters as the blur tool (boxblur is not
    // in the app's FFmpeg build, and a missing filter crashes FFmpeg 6).
    `[cb]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},` +
      `scale=${even(w / 16)}:${even(h / 16)}:flags=area,` +
      `avgblur=sizeX=1:sizeY=1,avgblur=sizeX=1:sizeY=1,` +
      `scale=${w}:${h}:flags=bicubic[cbg]`,
    `[cf]scale=${w}:${h}:force_original_aspect_ratio=decrease[cfg]`,
    `[cbg][cfg]overlay=(W-w)/2:(H-h)/2,${look}[v1]`,
    input.mainHasAudio
      ? // Exactly the video's length, so the clip's sound stays in step.
        `[0:a]${sound},apad,atrim=duration=${num(input.mainDuration)}[a0]`
      : `anullsrc=r=48000:cl=stereo,atrim=duration=${num(input.mainDuration)}[a0]`,
    input.clipHasAudio
      ? `[1:a]${sound},apad,atrim=duration=${num(input.clipLength)}[a1]`
      : `anullsrc=r=48000:cl=stereo,atrim=duration=${num(input.clipLength)}[a1]`,
    `[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]`,
  ].join(";");

  const codec =
    input.encoder === "h264_mediacodec"
      ? ["-c:v", "h264_mediacodec", "-b:v", String(Math.round(input.bitrate)), "-g", String(fps)]
      : ["-c:v", "mpeg4", "-q:v", "3", "-g", String(fps)];

  return [
    "-y",
    ...hwDecoder(input.mainHwDecode),
    "-i",
    input.mainPath,
    "-ss",
    num(input.clipOffset),
    "-t",
    num(input.clipLength),
    ...hwDecoder(input.clipHwDecode),
    "-i",
    input.clipPath,
    "-filter_complex",
    graph,
    "-map",
    "[v]",
    "-map",
    "[a]",
    ...codec,
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    input.outputPath,
  ];
}

export interface MoveInput {
  /** Main video (plain file path). */
  mainPath: string;
  width: number;
  height: number;
  frameRate: number;
  hasAudio: boolean;
  /** Stretches of the main video, in the new order (seconds). */
  pieces: { start: number; end: number }[];
  outputPath: string;
  encoder: "h264_mediacodec" | "mpeg4";
  bitrate: number;
  /** Read the video with the phone's video chip (H.264 only). */
  hwDecode?: boolean;
}

/**
 * ✋ Move a part: the FFmpeg command that writes the main video again with
 * its stretches in a new order. Each stretch is its own input (`-ss`/`-t`),
 * so FFmpeg reads them one after another instead of keeping frames of a
 * later stretch in memory while it writes an earlier one.
 */
export function buildMoveArgs(input: MoveInput): string[] {
  const w = even(input.width);
  const h = even(input.height);
  const fps = Math.min(60, Math.max(1, Math.round(input.frameRate || 30)));
  // One file in, the same file out: no frame-rate step. The size step
  // stays (it is also the colour conversion, and keeps every piece the
  // same size for joining).
  const look = "setsar=1,format=yuv420p";
  const sound = "aformat=sample_rates=48000:channel_layouts=stereo";
  const n = input.pieces.length;

  const inputs = input.pieces.flatMap((p) => [
    "-ss",
    num(p.start),
    "-t",
    num(p.end - p.start),
    ...hwDecoder(input.hwDecode),
    "-i",
    input.mainPath,
  ]);
  const chains = input.pieces.flatMap((p, i) => {
    const length = num(p.end - p.start);
    return [
      `[${i}:v]scale=${w}:${h},${look}[v${i}]`,
      input.hasAudio
        ? `[${i}:a]${sound},apad,atrim=duration=${length}[a${i}]`
        : `anullsrc=r=48000:cl=stereo,atrim=duration=${length}[a${i}]`,
    ];
  });
  const joins = input.pieces.map((_, i) => `[v${i}][a${i}]`).join("");
  const graph = [...chains, `${joins}concat=n=${n}:v=1:a=1[v][a]`].join(";");

  const codec =
    input.encoder === "h264_mediacodec"
      ? ["-c:v", "h264_mediacodec", "-b:v", String(Math.round(input.bitrate)), "-g", String(fps)]
      : ["-c:v", "mpeg4", "-q:v", "3", "-g", String(fps)];

  return [
    "-y",
    ...inputs,
    "-filter_complex",
    graph,
    "-map",
    "[v]",
    "-map",
    "[a]",
    ...codec,
    "-c:a",
    "aac",
    "-b:a",
    "128k",
    "-movflags",
    "+faststart",
    input.outputPath,
  ];
}
