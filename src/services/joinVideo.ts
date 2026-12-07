import { File, FileMode } from "expo-file-system";

import MoviecapFfmpeg from "../../modules/moviecap-ffmpeg";
import { exportStarted } from "@/services/render/activeRenders";
import { buildJoinArgs, buildMoveArgs } from "@/services/render/joinArgs";
import { codecInMoov, findMoov } from "@/services/render/mp4Codec";
import { createProjectDirectory } from "@/services/videoStorage";

const toFsPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ""));

/** Joining or moving was cancelled. */
export class JoinCancelledError extends Error {
  constructor() {
    super("Cancelled.");
    this.name = "JoinCancelledError";
  }
}

type Probe = {
  width: number;
  height: number;
  frameRate: number;
  duration: number;
  hasAudio: boolean;
  videoBitrate: number;
};
type Encoder = "h264_mediacodec" | "mpeg4";

/**
 * Read the video with the phone's video chip too. OFF: tested on a Galaxy
 * A05s (2026-12-07) it was only ~10% faster (1.3x -> 1.43x real time; the
 * chip's WRITING is the limit) and logged a decoder error ("dequeue input
 * buffer failed"), which can mean a broken frame on weak phones.
 */
const HW_DECODE = false;

/**
 * True when the video is surely H.264 (the phone's video chip can read
 * it). Any doubt (other format, can't read the file): false.
 */
async function isH264(uri: string): Promise<boolean> {
  try {
    const file = new File(uri);
    if (!file.exists) return false;
    const handle = file.open(FileMode.ReadOnly);
    try {
      const size = handle.size ?? file.size ?? 0;
      const read = (offset: number, length: number) => {
        handle.offset = offset;
        return handle.readBytes(Math.min(length, Math.max(0, size - offset)));
      };
      const moov = await findMoov(read, size);
      // A very large table of contents: not worth reading.
      if (!moov || moov.length > 32 * 1024 * 1024) return false;
      return codecInMoov(await read(moov.offset, moov.length)) === "h264";
    } finally {
      handle.close();
    }
  } catch {
    return false;
  }
}

/**
 * Writes a NEW main video file in the project folder with `build`'s FFmpeg
 * command. The old main video is not touched (↶ Undo goes back to it).
 * Hardware encoder first, then the software one if the phone's encoder
 * fails. `total(main)`: the new length, for the progress.
 */
function rewriteMain(
  projectId: string,
  mainUri: string,
  tag: string,
  total: (main: Probe) => number,
  build: (
    main: Probe,
    encoder: Encoder,
    bitrate: number,
    outputPath: string,
    hwDecode: boolean,
  ) => string[],
  /** Videos read (the phone's video chip is tried when all are H.264). */
  sources: string[],
  onProgress: (fraction: number) => void,
): { done: Promise<{ uri: string; duration: number }>; cancel: () => void } {
  const native = MoviecapFfmpeg;
  if (!native) {
    return {
      done: Promise.reject(
        new Error("This needs the latest MovieCap app build."),
      ),
      cancel: () => {},
    };
  }
  const jobId = `${tag}-${Date.now()}`;
  let sessionId: number | null = null;
  let cancelled = false;
  let length = 1;

  const subscription = native.addListener("onProgress", (event) => {
    if (event.jobId !== jobId) return;
    sessionId = event.sessionId;
    onProgress(Math.min(0.99, event.timeMs / 1000 / length));
  });

  const output = new File(
    createProjectDirectory(projectId),
    `original.${tag[0]}${Date.now()}.mp4`,
  );

  // Uses the phone's video chip like an export: a preview that lost it
  // waits until this is done (see usePlayerRepair).
  const ended = exportStarted();
  const done = (async () => {
    try {
      const main = await native.probe(toFsPath(mainUri));
      length = Math.max(1, total(main));
      const bitrate = Math.min(
        12_000_000,
        Math.max(2_000_000, main.videoBitrate > 0 ? main.videoBitrate : 6_000_000),
      );
      const outputPath = toFsPath(output.uri);
      // Fastest first: the video chip reads and writes; then only writes;
      // then the software encoder (works on every phone).
      const hw =
        HW_DECODE && (await Promise.all(sources.map(isH264))).every(Boolean);
      const tries: [Encoder, boolean][] = [
        ...(hw ? [["h264_mediacodec", true] as [Encoder, boolean]] : []),
        ["h264_mediacodec", false],
        ["mpeg4", false],
      ];
      for (let i = 0; ; i++) {
        const [encoder, hwDecode] = tries[i];
        try {
          await native.execute(
            jobId,
            build(main, encoder, bitrate, outputPath, hwDecode),
          );
          break;
        } catch (error) {
          if (cancelled) throw new JoinCancelledError();
          if (i === tries.length - 1) throw error;
          console.warn(
            `Saving with ${encoder}${hwDecode ? " + hardware reading" : ""} failed, trying the next way:`,
            error,
          );
          onProgress(0);
        }
      }
      if (cancelled) throw new JoinCancelledError();
      if (!output.exists || (output.size ?? 0) < 1024) {
        throw new Error("The new video is empty.");
      }
      const made = await native.probe(outputPath);
      onProgress(1);
      return {
        uri: output.uri,
        duration:
          Number.isFinite(made.duration) && made.duration > 0
            ? made.duration
            : length,
      };
    } catch (error) {
      try {
        if (output.exists) output.delete();
      } catch {
        // tidied later
      }
      throw cancelled ? new JoinCancelledError() : error;
    } finally {
      ended();
      subscription.remove();
    }
  })();

  return {
    done,
    cancel: () => {
      cancelled = true;
      native.cancel(sessionId);
    },
  };
}

/** ➕ Join to end of main video: the main video + `clip` after it. */
export function joinClipToMain(
  projectId: string,
  mainUri: string,
  clip: { uri: string; offset: number; length: number; hasAudio: boolean },
  onProgress: (fraction: number) => void,
) {
  return rewriteMain(
    projectId,
    mainUri,
    "join",
    (main) => main.duration + clip.length,
    (main, encoder, bitrate, outputPath, hwDecode) =>
      buildJoinArgs({
        mainPath: toFsPath(mainUri),
        width: main.width,
        height: main.height,
        frameRate: main.frameRate,
        mainDuration: main.duration,
        mainHasAudio: main.hasAudio,
        clipPath: toFsPath(clip.uri),
        clipOffset: clip.offset,
        clipLength: clip.length,
        clipHasAudio: clip.hasAudio,
        outputPath,
        encoder,
        bitrate,
        mainHwDecode: hwDecode,
        clipHwDecode: hwDecode,
      }),
    [mainUri, clip.uri],
    onProgress,
  );
}

/** ✋ Move a part: the main video with its stretches in a new order. */
export function reorderMain(
  projectId: string,
  mainUri: string,
  pieces: { start: number; end: number }[],
  onProgress: (fraction: number) => void,
) {
  return rewriteMain(
    projectId,
    mainUri,
    "move",
    () => pieces.reduce((n, p) => n + (p.end - p.start), 0),
    (main, encoder, bitrate, outputPath, hwDecode) =>
      buildMoveArgs({
        mainPath: toFsPath(mainUri),
        width: main.width,
        height: main.height,
        frameRate: main.frameRate,
        hasAudio: main.hasAudio,
        pieces,
        outputPath,
        encoder,
        bitrate,
        hwDecode,
      }),
    [mainUri],
    onProgress,
  );
}
