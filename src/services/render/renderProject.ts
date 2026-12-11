import {
  mirroredRanges,
  partVolumeRanges,
  removedRanges,
} from "@/services/timeline/parts";
import { Directory, File, Paths } from "expo-file-system";

import MoviecapFfmpeg, {
  keepExportAlive,
  isRenderingAvailable,
  updateExportProgress,
} from "../../../modules/moviecap-ffmpeg";
import { addProjectExport, getProjectExports } from "@/services/database";
import {
  buildConcatList,
  buildCopyJoinArgs,
  buildFinalArgs,
  buildPieceArgs,
  outputFps,
  planPieces,
  soundRanges,
  type FinalArgsInput,
  type SourceInfo,
  type VideoEncoder,
} from "@/services/render/renderPieces";
import {
  activeDub,
  buildTimeline,
  cropTimeline,
} from "@/services/timeline/editTimeline";
import { backgroundUri } from "@/services/backgroundAsset";
import {
  beginRenderJob,
  endRenderJob,
  exportStarted,
  isFileInUse,
  isRenderJobRunning,
} from "@/services/render/activeRenders";
import { buildBackgroundLoopList } from "@/services/timeline/background";
import {
  clipTime,
  partsInRange,
  sourceToOutput,
} from "@/services/timeline/stretch";
import { createProjectDirectory } from "@/services/videoStorage";
import type { EditConfig, LogoBorder, LogoCrop, LogoShape } from "@/types/edit";

export { isRenderingAvailable };

export interface RenderHandle {
  /** Resolves with the rendered file URI; rejects on failure or cancel. */
  done: Promise<string>;
  cancel: () => void;
}

export class RenderCancelledError extends Error {
  constructor() {
    super("Rendering was cancelled.");
    this.name = "RenderCancelledError";
  }
}

/** FFmpeg needs a plain filesystem path, not a file:// URI. */
function toFsPath(uri: string): string {
  return decodeURI(uri.replace(/^file:\/\//, ""));
}

function isCancelError(error: unknown): boolean {
  return (
    error instanceof RenderCancelledError ||
    (typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: string }).code === "ERR_FFMPEG_CANCELLED")
  );
}

function even(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded - (rounded % 2);
}

/**
 * Remove what an earlier render left behind when the app was killed
 * mid-render (Android does that when memory runs out): temporary piece
 * folders in the cache, and edit-*.mp4 files in the project folder that were
 * never recorded as a clip. Recorded clips and the original are never
 * touched.
 */
async function cleanUpRenderLeftovers(projectId: string): Promise<void> {
  try {
    for (const item of new Directory(Paths.cache).list()) {
      // Never the folder of a render still running (e.g. the preview).
      if (
        item instanceof Directory &&
        item.name.startsWith("render-job-") &&
        !isRenderJobRunning(item.name.slice("render-".length))
      )
        item.delete();
    }

    // Compare by FILE NAME (unique per render), not full URI, so a different
    // URI spelling can never make a real clip look like an orphan.
    const recorded = new Set(
      (await getProjectExports(projectId)).map((e) =>
        decodeURI(e.uri).split("/").pop(),
      ),
    );
    for (const item of createProjectDirectory(projectId).list()) {
      if (
        item instanceof File &&
        /^edit-\d+\.mp4$/.test(item.name) &&
        !recorded.has(item.name) &&
        !isFileInUse(item.uri)
      ) {
        item.delete();
      }
    }
  } catch (error) {
    // Cleanup must never block a new export.
    console.warn("Could not clean up old render files:", error);
  }
}

/** Share of the progress bar used by the pieces; the rest is the final encode. */
const PIECES_SHARE = 0.65;

/** A subtitle image with SOURCE times (see SubtitleImageMaker). */
export interface SubtitleImageInput {
  start: number;
  end: number;
  uri: string;
}

/** A text/image layer picture with SOURCE times (see LayerImageMaker). */
export interface LayerImageInput extends SubtitleImageInput {
  x: number;
  y: number;
  width: number;
  opacity?: number;
  /** Image logos: own height / width, ▢ / ◯ shape and border. */
  aspect?: number;
  shape?: LogoShape;
  border?: LogoBorder | null;
  crop?: LogoCrop;
  /** Made only for this export (deleted after it); images are NOT. */
  temporary?: boolean;
}

interface RenderJob {
  /** The project rendered (its folder is kept while this runs). */
  projectId?: string;
  /** Only the sound (.m4a): no pieces, no picture work. */
  audioOnly?: boolean;
  /** Burmese subtitles to burn in (drawn on top of everything). */
  subtitles?: SubtitleImageInput[];
  /** Text / image layers (above the blur, below the subtitles). */
  layers?: LayerImageInput[];
  config: EditConfig;
  range: { start: number; end: number };
  output: File;
  onProgress: (fraction: number) => void;
  /** Render smaller than the source (for quick previews). */
  maxWidth?: number;
  /**
   * Render with the SHORT side at most this big (for quick previews; a
   * landscape video stays wide enough to look clear).
   */
  maxShortSide?: number;
  /** At least this video bitrate (a small preview must not turn mushy). */
  minVideoBitrate?: number;
  /** Fewer frames per second than the source (for quick previews). */
  maxFps?: number;
  /**
   * Keep finished pieces here and reuse them next time (Edit-page preview):
   * after a small change only the pieces that changed are made again.
   */
  pieceCache?: Directory;
  /** Pieces made at the same time (Edit-page preview; exports use 1). */
  parallelPieces?: number;
  /**
   * Join the pieces without encoding them again (Edit-page preview only;
   * falls back to the normal final encode if it fails).
   */
  joinWithoutEncoding?: boolean;
  /**
   * ✂ Edit-page preview of a video cut to its voice: the picture with the
   * cuts, slowed parts and freezes in it (OUTPUT timeline), and only the
   * original sound at full volume. The Burmese voice and both volumes stay
   * live in the editor.
   */
  smoothPreview?: boolean;
  /**
   * Draw the background (cut, smaller main video over it). Only the real
   * export: the editor shows the background live.
   */
  withBackground?: boolean;
  /**
   * Split parts: ⇋ mirror the flipped ones and leave out removed pieces.
   * Only real exports (the editor shows both live).
   */
  withParts?: boolean;
  beforeStart?: () => Promise<void>;
  /** Called after the file is written; failures delete the output. */
  afterSuccess?: (outputDuration: number) => Promise<void>;
}

/**
 * Shared renderer used by Export and Preview. Piece by piece (see
 * renderPieces.ts): each timeline item is a small FFmpeg run, the pieces are
 * joined with ONE final encode and the original audio is added. Memory stays
 * small for any video length. The source video is only ever read.
 *
 * Encoder: hardware H.264 first; if the device's encoder fails, ALL pieces
 * are rendered again with the software mpeg4 encoder.
 */
function startRender(job: RenderJob): RenderHandle {
  const { config, range, output, onProgress } = job;
  const native = MoviecapFfmpeg;
  if (!native) {
    return {
      done: Promise.reject(
        new Error(
          "This app version can't render effects yet. Install the latest build.",
        ),
      ),
      cancel: () => {},
    };
  }

  const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const timeline = cropTimeline(buildTimeline(config), range.start, range.end);
  // FFmpeg runs of this job still going (several while pieces are made in
  // parallel). Ids arrive with a run's first progress.
  const sessionIds = new Set<number>();
  let cancelled = false;

  // Progress inside the current FFmpeg run (frames rendered so far).
  let progressBase = 0;
  let progressSpan = 0;
  let runFrames = 1;
  let fps = 30;
  // While pieces are made: frames finished, and frames inside each run.
  let piecePhase = false;
  let pieceFramesDone = 0;
  let pieceFramesTotal = 1;
  const liveFrames = new Map<number, number>();

  const subscription = native.addListener("onProgress", (event) => {
    if (event.jobId !== jobId) return;
    sessionIds.add(event.sessionId);
    const framesInRun = (event.timeMs / 1000) * fps;
    if (piecePhase) {
      liveFrames.set(event.sessionId, framesInRun);
      let live = 0;
      for (const f of liveFrames.values()) live += f;
      onProgress(
        Math.min(
          0.999,
          Math.min(1, (pieceFramesDone + live) / pieceFramesTotal) *
            PIECES_SHARE,
        ),
      );
      return;
    }
    const inRun = Math.min(1, framesInRun / Math.max(1, runFrames));
    onProgress(Math.min(0.999, progressBase + progressSpan * inRun));
  });

  const run = async (args: string[]) => {
    if (cancelled) throw new RenderCancelledError();
    const result = await native.execute(jobId, args);
    sessionIds.delete(result.sessionId);
    liveFrames.delete(result.sessionId);
    if (cancelled) throw new RenderCancelledError();
  };

  const done = (async () => {
    const workDir = new Directory(Paths.cache, `render-${jobId}`);
    // Everything this job reads and writes: deletes elsewhere wait for it
    // (see activeRenders.ts), so changes made during the export are safe.
    beginRenderJob(jobId, job.projectId ?? null, {
      config,
      subtitles: job.subtitles,
      layers: job.layers,
      output: output.uri,
      workDir: workDir.uri,
    });

    try {
      if (timeline.items.length === 0)
        throw new Error("The selected range is empty.");
      await job.beforeStart?.();

      const inputPath = toFsPath(config.sourceUri);
      const probe = await native.probe(inputPath);
      const shortSide = Math.min(probe.width, probe.height);
      const scale = Math.min(
        1,
        job.maxWidth && probe.width > job.maxWidth
          ? job.maxWidth / probe.width
          : 1,
        job.maxShortSide && shortSide > job.maxShortSide
          ? job.maxShortSide / shortSide
          : 1,
      );
      const source: SourceInfo = {
        width: even(probe.width * scale),
        height: even(probe.height * scale),
        frameRate:
          job.maxFps && probe.frameRate > job.maxFps
            ? job.maxFps
            : probe.frameRate,
        hasAudio: probe.hasAudio,
        videoBitrate: Math.max(
          probe.videoBitrate * scale * scale,
          job.minVideoBitrate ?? 0,
        ),
      };
      fps = outputFps(source);

      const pieces = planPieces(timeline, fps);
      const totalFrames = pieces.reduce((sum, p) => sum + p.frames, 0);
      if (pieces.length === 0 || totalFrames === 0)
        throw new Error("The selected range is empty.");

      workDir.create({ intermediates: true, idempotent: true });
      // The voice can be made again while this runs ("Apply changes"
      // deletes the old track file): the export uses its own copy.
      const startVoice = activeDub(config)?.voice ?? null;
      let voicePath: string | null = null;
      if (startVoice && !job.smoothPreview) {
        const copy = new File(workDir, "voice.m4a");
        await new File(startVoice.trackUri).copy(copy);
        voicePath = toFsPath(copy.uri);
      }
      // Where each piece was written (a reused cached piece keeps its place).
      const piecePaths = new Map<number, string>();
      const piecePath = (i: number) =>
        piecePaths.get(i) ??
        toFsPath(
          new File(workDir, `piece-${String(i).padStart(4, "0")}.mp4`).uri,
        );
      const cache = job.pieceCache ?? null;
      if (cache) {
        cache.create({ intermediates: true, idempotent: true });
        newestCacheJob.set(cache.uri, jobId);
      }
      // Cached pieces this render uses (the others are removed at the end).
      const usedCacheFiles = new Set<string>();

      const renderAll = async (encoder: VideoEncoder) => {
        if (job.audioOnly) return; // no picture needed
        const argsFor = (
          piece: (typeof pieces)[number],
          outputPath: string,
          previousPiecePath?: string,
        ) =>
          buildPieceArgs({
            piece,
            source,
            inputPath,
            outputPath,
            encoder,
            previousPiecePath,
          });
        // Cache name of each piece: what it is made from (its FFmpeg
        // command, with the piece before it for a transition).
        const keys = new Map<number, string>();
        if (cache) {
          for (const piece of pieces) {
            const fromPiece = piece.transitionIn?.fromPiece;
            keys.set(
              piece.index,
              pieceCacheKey(
                argsFor(
                  piece,
                  "OUT",
                  fromPiece !== undefined
                    ? `PIECE:${keys.get(fromPiece) ?? "?"}`
                    : undefined,
                ),
              ),
            );
          }
        }

        const makePiece = async (piece: (typeof pieces)[number]) => {
          const fromPiece = piece.transitionIn?.fromPiece;
          const previous = () =>
            fromPiece !== undefined ? piecePath(fromPiece) : undefined;
          const key = keys.get(piece.index);
          if (cache && key) {
            const cached = new File(cache, `${key}.mp4`);
            usedCacheFiles.add(`${key}.mp4`);
            if (!(cached.exists && cached.size > 0)) {
              // Written under this render's own name first: a piece cut off
              // half-way is never reused, and an older preview that is still
              // stopping never writes into the same file.
              const partial = new File(cache, `${key}.${jobId}.part.mp4`);
              await run(argsFor(piece, toFsPath(partial.uri), previous()));
              if (cached.exists && cached.size > 0) partial.delete();
              else {
                if (cached.exists) cached.delete();
                // move() is ASYNC: wait, or the next piece can't find it.
                await partial.move(cached);
              }
            }
            piecePaths.set(piece.index, toFsPath(cached.uri));
          } else {
            await run(argsFor(piece, piecePath(piece.index), previous()));
          }
          pieceFramesDone += piece.frames;
          onProgress((pieceFramesDone / totalFrames) * PIECES_SHARE);
        };

        piecePhase = true;
        pieceFramesDone = 0;
        pieceFramesTotal = totalFrames;
        liveFrames.clear();
        // A few workers take the pieces in order. A transition piece waits
        // for the piece it fades from (always an earlier one).
        const finished = new Map<number, Promise<void>>();
        let next = 0;
        let failed = false;
        const worker = async () => {
          while (!failed && !cancelled && next < pieces.length) {
            const piece = pieces[next++];
            const work = (async () => {
              const fromPiece = piece.transitionIn?.fromPiece;
              if (fromPiece !== undefined) await finished.get(fromPiece);
              await makePiece(piece);
            })();
            finished.set(piece.index, work);
            try {
              await work;
            } catch (error) {
              failed = true;
              throw error;
            }
          }
        };
        const workers = Math.max(1, Math.min(job.parallelPieces ?? 1, 4));
        // Wait for EVERY run to stop before failing (the software retry
        // must not overlap runs still writing).
        const results = await Promise.allSettled(
          Array.from({ length: workers }, worker),
        );
        piecePhase = false;
        const failure = results.find((r) => r.status === "rejected");
        if (failure) throw (failure as PromiseRejectedResult).reason;
        if (cancelled) throw new RenderCancelledError();
      };

      if (job.audioOnly) {
        // The whole bar is the sound mix.
        progressBase = 0;
        progressSpan = 1;
      }
      let encoder: VideoEncoder = "h264_mediacodec";
      try {
        await renderAll(encoder);
      } catch (error) {
        if (cancelled || isCancelError(error)) throw new RenderCancelledError();
        console.warn(
          "Hardware encoder failed, rendering again with software:",
          error,
        );
        onProgress(0);
        encoder = "mpeg4";
        await renderAll(encoder);
      }

      // Join + one final encode + original audio for the range.
      const listFile = new File(workDir, "pieces.txt");
      listFile.create({ overwrite: true });
      // write() is async in this expo-file-system version: wait for it, or
      // FFmpeg reads an empty list ("No files to concat").
      await listFile.write(
        buildConcatList(pieces.map((p) => piecePath(p.index))),
      );

      progressBase = job.audioOnly ? 0 : PIECES_SHARE;
      progressSpan = job.audioOnly ? 1 : 1 - PIECES_SHARE;
      runFrames = totalFrames;
      // Slowed parts (from the Burmese voice) inside this range: the output
      // is longer; subtitles and the voice follow the OUTPUT timeline.
      // AI Dub switched off: no voice, no slowed parts.
      const dubVoice = activeDub(config)?.voice ?? null;
      const slowParts = dubVoice ? (dubVoice.slowParts ?? []) : [];
      const toOutput = (t: number) => sourceToOutput(t, slowParts);
      const outputStart = toOutput(range.start);
      // How much of your own clip (music, video on top) plays between two
      // source times. ✂ Cut to voice: it plays on without jumps, for as long
      // as that stretch lasts in the finished video.
      const playedSince = (from: number, to: number) =>
        clipTime(slowParts, from, to);
      const rangeSlowParts = partsInRange(
        slowParts,
        range.start,
        range.start + timeline.outputDuration,
      );
      // Pieces left out (part handles, 🗑 Delete part), as OUTPUT times.
      const removed = job.withParts
        ? removedRanges(config)
            .filter((r) => r.end > range.start && r.start < range.end)
            .map((r) => ({
              start: toOutput(Math.max(r.start, range.start)) - outputStart,
              end: toOutput(Math.min(r.end, range.end)) - outputStart,
            }))
        : [];
      const removedLength = removed.reduce((n, r) => n + r.end - r.start, 0);
      // 🔊 Parts with their own original sound, as OUTPUT times.
      const partVolumes =
        job.withParts || job.smoothPreview
          ? (job.smoothPreview
              ? (smoothPreviewSound(config) ?? [])
              : partVolumeRanges(
                  config,
                  // Voice or own audio: the original only where Sound is on.
                  Boolean(dubVoice) || (config.custom.audios ?? []).length > 0,
                )
            )
              .filter((r) => r.end > range.start && r.start < range.end)
              .map((r) => ({
                start: toOutput(Math.max(r.start, range.start)) - outputStart,
                end: toOutput(Math.min(r.end, range.end)) - outputStart,
                volume: r.volume,
              }))
          : [];
      const finalDuration = Math.max(
        0.1,
        toOutput(range.start + timeline.outputDuration) -
          outputStart -
          removedLength,
      );
      // Progress of the final step counts to the REAL output length (slowed
      // parts and commentary freezes make it longer; speed shorter), so the
      // bar doesn't sit at 100% while the rest is still being made.
      runFrames = Math.max(
        1,
        Math.round((finalDuration / (config.speed ?? 1)) * fps),
      );

      // Background inside the exported range (its video looped as needed).
      const bgSettings =
        job.withBackground && config.background?.enabled
          ? config.background
          : null;
      let background: FinalArgsInput["background"] = null;
      if (bgSettings) {
        const bg = bgSettings.source;
        let bgSource: NonNullable<FinalArgsInput["background"]>["source"] =
          null;
        const from = bg ? Math.max(bg.start, range.start) : 0;
        const to = bg ? Math.min(bg.end, range.end) : 0;
        if (bg && to - from > 0.05) {
          const at = toOutput(from) - outputStart;
          const length = toOutput(to) - toOutput(from);
          const path = toFsPath(await backgroundUri(bg));
          if (bg.kind === "image") {
            bgSource = { path, list: false, at, length };
          } else {
            const list = new File(workDir, "background.txt");
            list.create({ overwrite: true });
            await list.write(
              buildBackgroundLoopList(path, bg, length, from - bg.start),
            );
            bgSource = { path: toFsPath(list.uri), list: true, at, length };
          }
        }
        background = {
          cut: bgSettings.cut * scale,
          videoBox: bgSettings.videoBox,
          backgroundBox: bgSettings.backgroundBox,
          source: bgSource,
        };
      }

      const finalArgs = (finalEncoder: VideoEncoder) =>
        buildFinalArgs({
          audioOnly: job.audioOnly,
          listPath: toFsPath(listFile.uri),
          inputPath,
          outputPath: toFsPath(output.uri),
          rangeStart: range.start,
          duration: timeline.outputDuration,
          hasAudio:
            source.hasAudio &&
            (!job.smoothPreview || smoothPreviewSound(config) !== null),
          source,
          encoder: finalEncoder,
          mirrors: job.withParts ? mirroredRanges(config) : [],
          removed,
          partVolumes,
          blurs: config.custom.blurs,
          dub:
            dubVoice && !job.smoothPreview
              ? {
                  path: voicePath ?? toFsPath(dubVoice.trackUri),
                  originalVolume: config.audio.originalVolume,
                  voiceVolume: config.audio.dubVolume,
                }
              : null,
          subtitleBottomY: config.subtitles.bottomY,
          subtitleZoom: config.subtitles.scale,
          slowParts: rangeSlowParts,
          voiceStart: outputStart,
          // Your own audio inside the exported range (cut to fit it).
          audios: (config.custom.audios ?? [])
            .filter((a) => a.end > range.start && a.start < range.end)
            .map((a) => {
              const from = Math.max(a.start, range.start);
              const to = Math.min(a.end, range.end);
              return {
                path: toFsPath(a.uri),
                offset: a.offset + playedSince(a.start, from),
                length: playedSince(from, to),
                at: toOutput(from) - outputStart,
                volume: a.volume,
              };
            }),
          originalVolume: job.smoothPreview ? 1 : config.audio.originalVolume,
          frame: config.frame ?? null,
          background,
          speed: config.speed ?? 1,
          // Videos on top inside the exported range (cut to fit it).
          videos: (config.custom.videos ?? [])
            .filter((v) => v.end > range.start && v.start < range.end)
            .map((v) => {
              const from = Math.max(v.start, range.start);
              const to = Math.min(v.end, range.end);
              return {
                path: toFsPath(v.uri),
                offset: v.offset + playedSince(v.start, from),
                length: playedSince(from, to),
                at: toOutput(from) - outputStart,
                x: v.x,
                y: v.y,
                width: v.width,
                volume: v.volume,
                hasAudio: v.hasAudio,
                aspect: v.aspect,
                shape: v.shape,
                border: v.border,
                crop: v.crop,
              };
            }),
          layers: (job.layers ?? [])
            .filter((l) => l.end > range.start && l.start < range.end)
            .map((l) => ({
              path: toFsPath(l.uri),
              x: l.x,
              y: l.y,
              width: l.width,
              opacity: l.opacity,
              aspect: l.aspect,
              shape: l.shape,
              border: l.border,
              crop: l.crop,
              start: Math.max(
                0,
                toOutput(Math.max(l.start, range.start)) - outputStart,
              ),
              end: toOutput(Math.min(range.end, l.end)) - outputStart,
            })),
          subtitles: (job.subtitles ?? [])
            .filter((s) => s.end > range.start && s.start < range.end)
            .map((s) => ({
              path: toFsPath(s.uri),
              start: Math.max(
                0,
                toOutput(Math.max(s.start, range.start)) - outputStart,
              ),
              end: toOutput(Math.min(range.end, s.end)) - outputStart,
            })),
        });
      // Preview: the pieces already ARE the picture; just join them and add
      // the sound. Only when nothing changes the length (commentary pauses
      // need the full final step).
      let joined = false;
      if (
        job.joinWithoutEncoding &&
        !job.audioOnly &&
        rangeSlowParts.length === 0 &&
        Math.abs(finalDuration - timeline.outputDuration) < 0.05
      ) {
        try {
          await run(
            buildCopyJoinArgs({
              listPath: toFsPath(listFile.uri),
              inputPath,
              outputPath: toFsPath(output.uri),
              rangeStart: range.start,
              duration: timeline.outputDuration,
              hasAudio: source.hasAudio,
            }),
          );
          joined = output.exists && output.size > 0;
        } catch (error) {
          if (cancelled || isCancelError(error))
            throw new RenderCancelledError();
          console.warn("Quick join failed, encoding instead:", error);
        }
      }
      if (!joined)
        try {
          if (job.audioOnly) {
            await run(finalArgs("mpeg4"));
          } else {
            await run(finalArgs(encoder));
          }
        } catch (error) {
          if (
            cancelled ||
            isCancelError(error) ||
            encoder === "mpeg4" ||
            job.audioOnly
          )
            throw error;
          console.warn(
            "Hardware encoder failed on the final step, using software:",
            error,
          );
          await run(finalArgs("mpeg4"));
        }

      if (!output.exists || output.size === 0) {
        throw new Error("Rendering finished but no video was written.");
      }

      // Keep only the pieces of this edit (older edits' pieces go). Only the
      // newest preview tidies: a newer one may be using other pieces.
      if (cache && newestCacheJob.get(cache.uri) === jobId) {
        try {
          for (const item of cache.list()) {
            if (item instanceof File && !usedCacheFiles.has(item.name))
              item.delete();
          }
        } catch (cleanupError) {
          console.warn("Could not tidy the preview pieces:", cleanupError);
        }
      }

      await job.afterSuccess?.(finalDuration);
      onProgress(1);
      return output.uri;
    } catch (error) {
      // Never leave a half-written file behind.
      try {
        if (output.exists) output.delete();
      } catch (cleanupError) {
        console.warn("Could not remove partial render:", cleanupError);
      }
      throw isCancelError(error) || cancelled
        ? new RenderCancelledError()
        : error;
    } finally {
      subscription.remove();
      try {
        if (workDir.exists) workDir.delete();
      } catch (cleanupError) {
        console.warn("Could not remove render pieces:", cleanupError);
      }
      endRenderJob(jobId);
    }
  })();

  return {
    done,
    cancel: () => {
      cancelled = true;
      // Only OUR runs. Never cancel(null): that stops ALL FFmpeg work on the
      // phone (an export, the voice, the recap). A run without an id yet
      // stops at the next step (checked after every run).
      for (const id of sessionIds) native.cancel(id);
    },
  };
}

/**
 * Export: render the project's saved edit for `range` (the trim selection)
 * to a NEW mp4 in the project folder and record it as a clip.
 */
export function renderProjectEdit(
  projectId: string,
  config: EditConfig,
  onProgress: (fraction: number) => void,
  range: { start: number; end: number } = {
    start: 0,
    end: config.sourceDuration,
  },
  subtitles?: SubtitleImageInput[],
  layers?: LayerImageInput[],
): RenderHandle {
  const output = new File(
    createProjectDirectory(projectId),
    `edit-${Date.now()}.mp4`,
  );
  const handle = startRender({
    projectId,
    config,
    range,
    subtitles,
    layers,
    output,
    // Also shown in the notification ("… 45%").
    onProgress: (fraction) => {
      updateExportProgress(fraction);
      onProgress(fraction);
    },
    withBackground: true,
    withParts: true,
    beforeStart: () => cleanUpRenderLeftovers(projectId),
    afterSuccess: (duration) =>
      addProjectExport(
        projectId,
        output.uri,
        duration,
        `Edited · ${new Date().toLocaleDateString(undefined, { month: "short", day: "numeric" })}`,
      ),
  });
  // Keep going when the app is left or the screen turns off (new app builds).
  keepExportAlive(true);
  const ended = exportStarted();
  handle.done.then(
    () => {
      ended();
      keepExportAlive(false);
    },
    () => {
      ended();
      keepExportAlive(false);
    },
  );
  return handle;
}

/**
 * Export only the SOUND of the edit for `range` (Burmese voice, music,
 * movie sound, same timing as the video export) as an .m4a in the
 * project's "audio" folder. Not added to the clips list (it has no
 * picture); share it or save it to Files.
 */
export function renderProjectAudio(
  projectId: string,
  config: EditConfig,
  onProgress: (fraction: number) => void,
  range: { start: number; end: number } = {
    start: 0,
    end: config.sourceDuration,
  },
): RenderHandle {
  const folder = new Directory(createProjectDirectory(projectId), "audio");
  folder.create({ intermediates: true, idempotent: true });
  const output = new File(folder, `audio-${Date.now()}.m4a`);
  const handle = startRender({
    projectId,
    audioOnly: true,
    withParts: true,
    config,
    range,
    output,
    onProgress: (fraction) => {
      updateExportProgress(fraction);
      onProgress(fraction);
    },
  });
  keepExportAlive(true);
  const ended = exportStarted();
  handle.done.then(
    () => {
      ended();
      keepExportAlive(false);
    },
    () => {
      ended();
      keepExportAlive(false);
    },
  );
  return handle;
}

/**
 * Edit-page preview only (the export is always full size): short side 360 px
 * (640×360 landscape, 360×640 portrait), never below 600 kb/s.
 */
const EDITED_PREVIEW_SHORT_SIDE = 360;
const EDITED_PREVIEW_MIN_BITRATE = 600_000;
const EDITED_PREVIEW_MAX_FPS = 24;
/** Finished previews kept per project (small files). */
const KEPT_PREVIEWS = 4;
/** Stretches of original sound a preview reads at most (each opens the file). */
const MAX_PREVIEW_SOUNDS = 60;
/** Preview pieces made at the same time (small pieces: start-up dominates). */
const EDITED_PREVIEW_PARALLEL = 3;

/** The newest render using each piece cache (only it may tidy the cache). */
const newestCacheJob = new Map<string, string>();

/** Name for a cached preview piece: a hash of the command that makes it. */
function pieceCacheKey(args: string[]): string {
  const text = args.join("");
  // Two different 32-bit hashes together: no clashes in practice.
  let a = 5381;
  let b = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = ((a << 5) + a + c) | 0;
    b = Math.imul(b ^ c, 0x01000193);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}`;
}

/**
 * The original sound in a smooth preview (see RenderJob.smoothPreview).
 * Usually all of it ([]): the editor mutes it live, so 🔊 Sound and the volume
 * never need a new preview. A long video has too many short stretches for
 * that: only where the sound is on now, or null (no sound at all).
 */
export function smoothPreviewSound(
  config: EditConfig,
): { start: number; end: number; volume: number | null }[] | null {
  const stretches = soundRanges(
    activeDub(config)?.voice?.slowParts ?? [],
    config.sourceDuration,
    [],
  ).filter((r) => r.silent === 0);
  if (stretches.length <= MAX_PREVIEW_SOUNDS) return [];
  if (config.audio.originalVolume <= 0) return null;
  const ranges = partVolumeRanges(config, true);
  return ranges.length > 0 && ranges.every((r) => r.volume === 0)
    ? null
    : ranges;
}

/** Short stable hash of what affects the picture (not timestamps). */
function editFingerprint(config: EditConfig): string {
  const slowParts = activeDub(config)?.voice?.slowParts ?? [];
  const relevant = JSON.stringify({
    // Raise it when the same edit is drawn differently (old previews are
    // made again). 2: freezes show the picture from a moment later.
    look: 2,
    source: config.sourceUri,
    duration: Math.round(config.sourceDuration * 1000),
    segments: config.defaultEdit?.segments ?? [],
    transitions: [
      ...(config.defaultEdit?.transitions ?? []),
      ...config.custom.transitions,
    ],
    freezes: [...(config.defaultEdit?.freezes ?? []), ...config.custom.freezes],
    blurs: config.custom.blurs,
    // ✂ Smooth preview: its cuts, slowed parts and freezes.
    ...(slowParts.length
      ? { slowParts, sound: smoothPreviewSound(config) }
      : {}),
  });
  let hash = 5381;
  for (let i = 0; i < relevant.length; i++) {
    hash = ((hash << 5) + hash + relevant.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/**
 * The whole edited video, rendered small (short side 360 px, max 24 fps) for the Edit page
 * player, so effects are seen exactly as exported without exporting.
 * Effects never change timing, so it lines up 1:1 with the original. With a
 * voice in `config` (✂ Cut to voice) it has the OUTPUT timeline instead.
 * Cached per project + edit: reopening an unchanged edit is instant.
 * Nothing is saved to the project's clips.
 */
export function renderEditedPreview(
  projectId: string,
  config: EditConfig,
  onProgress: (fraction: number) => void,
  /** The preview shown now (never deleted here). */
  shownUri: string | null = null,
): RenderHandle {
  const folder = new Directory(Paths.cache, "edited-previews", projectId);
  const name = `edited-${editFingerprint(config)}`;
  const output = new File(folder, `${name}.mp4`);
  // Render to ".part" and rename only when complete, so a render killed
  // half-way is never mistaken for a finished preview next time.
  const partial = new File(folder, `${name}.part.mp4`);

  try {
    if (output.exists && output.size > 0) {
      onProgress(1);
      return { done: Promise.resolve(output.uri), cancel: () => {} };
    }
    // Keep the newest few previews (going back to another choice is then
    // instant). The newest is never removed here: the player may still be
    // reading it (a deleted file made the player fail).
    folder.create({ intermediates: true, idempotent: true });
    const old = folder
      .list()
      .filter((item): item is File => item instanceof File)
      // Not a file an older preview is still writing (it is cancelled or
      // finishes on its own; its own clean-up removes it).
      .filter((item) => !isFileInUse(item.uri));
    old
      .filter((item) => item.name.endsWith(".part.mp4"))
      .forEach((item) => item.delete());
    old
      .filter((item) => !item.name.endsWith(".part.mp4"))
      .sort((a, b) => (b.modificationTime ?? 0) - (a.modificationTime ?? 0))
      .slice(KEPT_PREVIEWS)
      .filter((item) => item.uri !== shownUri)
      .forEach((item) => item.delete());
  } catch (error) {
    console.warn("Could not prepare the preview folder:", error);
  }

  return startRender({
    projectId,
    config,
    range: { start: 0, end: config.sourceDuration },
    output: partial,
    onProgress,
    maxShortSide: EDITED_PREVIEW_SHORT_SIDE,
    minVideoBitrate: EDITED_PREVIEW_MIN_BITRATE,
    maxFps: EDITED_PREVIEW_MAX_FPS,
    parallelPieces: EDITED_PREVIEW_PARALLEL,
    joinWithoutEncoding: true,
    smoothPreview: Boolean(activeDub(config)?.voice),
    pieceCache: new Directory(folder, "pieces"),
    // move() updates `partial` to point at the final name, which startRender
    // then returns.
    afterSuccess: () => partial.move(output),
  });
}
