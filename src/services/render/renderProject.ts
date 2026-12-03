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
  buildFinalArgs,
  buildPieceArgs,
  outputFps,
  planPieces,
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
import { buildBackgroundLoopList } from "@/services/timeline/background";
import { partsInRange, sourceToOutput } from "@/services/timeline/stretch";
import { createProjectDirectory } from "@/services/videoStorage";
import type { EditConfig } from "@/types/edit";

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
      if (item instanceof Directory && item.name.startsWith("render-job-"))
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
        !recorded.has(item.name)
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
  /** Made only for this export (deleted after it); images are NOT. */
  temporary?: boolean;
}

interface RenderJob {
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

  const jobId = `job-${Date.now()}`;
  const timeline = cropTimeline(buildTimeline(config), range.start, range.end);
  let sessionId: number | null = null;
  let cancelled = false;

  // Progress inside the current FFmpeg run (frames rendered so far).
  let progressBase = 0;
  let progressSpan = 0;
  let runFrames = 1;
  let fps = 30;

  const subscription = native.addListener("onProgress", (event) => {
    if (event.jobId !== jobId) return;
    sessionId = event.sessionId;
    const inRun = Math.min(
      1,
      ((event.timeMs / 1000) * fps) / Math.max(1, runFrames),
    );
    onProgress(Math.min(0.999, progressBase + progressSpan * inRun));
  });

  const run = async (args: string[]) => {
    if (cancelled) throw new RenderCancelledError();
    // A new FFmpeg run: its session id arrives with its first progress.
    sessionId = null;
    await native.execute(jobId, args);
    if (cancelled) throw new RenderCancelledError();
  };

  const done = (async () => {
    const workDir = new Directory(Paths.cache, `render-${jobId}`);

    try {
      if (timeline.items.length === 0)
        throw new Error("The selected range is empty.");
      await job.beforeStart?.();

      const inputPath = toFsPath(config.sourceUri);
      const probe = await native.probe(inputPath);
      const scale =
        job.maxWidth && probe.width > job.maxWidth
          ? job.maxWidth / probe.width
          : 1;
      const source: SourceInfo = {
        width: even(probe.width * scale),
        height: even(probe.height * scale),
        frameRate: probe.frameRate,
        hasAudio: probe.hasAudio,
        videoBitrate: probe.videoBitrate * scale * scale,
      };
      fps = outputFps(source);

      const pieces = planPieces(timeline, fps);
      const totalFrames = pieces.reduce((sum, p) => sum + p.frames, 0);
      if (pieces.length === 0 || totalFrames === 0)
        throw new Error("The selected range is empty.");

      workDir.create({ intermediates: true, idempotent: true });
      const piecePath = (i: number) =>
        toFsPath(
          new File(workDir, `piece-${String(i).padStart(4, "0")}.mp4`).uri,
        );

      const renderAll = async (encoder: VideoEncoder) => {
        if (job.audioOnly) return; // no picture needed
        let framesDone = 0;
        for (const piece of pieces) {
          progressBase = (framesDone / totalFrames) * PIECES_SHARE;
          progressSpan = (piece.frames / totalFrames) * PIECES_SHARE;
          runFrames = piece.frames;
          await run(
            buildPieceArgs({
              piece,
              source,
              inputPath,
              outputPath: piecePath(piece.index),
              encoder,
              previousPiecePath: piece.transitionIn
                ? piecePath(piece.transitionIn.fromPiece)
                : undefined,
            }),
          );
          framesDone += piece.frames;
          onProgress((framesDone / totalFrames) * PIECES_SHARE);
        }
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
      const partVolumes = job.withParts
        ? partVolumeRanges(
            config,
            // Voice or own audio: the original only where Sound is on.
            Boolean(dubVoice) || (config.custom.audios ?? []).length > 0,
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
          hasAudio: source.hasAudio,
          source,
          encoder: finalEncoder,
          mirrors: job.withParts ? mirroredRanges(config) : [],
          removed,
          partVolumes,
          blurs: config.custom.blurs,
          dub: dubVoice
            ? {
                path: toFsPath(dubVoice.trackUri),
                originalVolume: config.audio.originalVolume,
                voiceVolume: config.audio.dubVolume,
              }
            : null,
          subtitleBottomY: config.subtitles.bottomY,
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
                offset: a.offset + (from - a.start),
                length: to - from,
                at: toOutput(from) - outputStart,
                volume: a.volume,
              };
            }),
          originalVolume: config.audio.originalVolume,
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
                offset: v.offset + (from - v.start),
                length: to - from,
                at: toOutput(from) - outputStart,
                x: v.x,
                y: v.y,
                width: v.width,
                volume: v.volume,
                hasAudio: v.hasAudio,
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
    }
  })();

  return {
    done,
    cancel: () => {
      cancelled = true;
      // Only OUR run. Never cancel(null): that stops ALL FFmpeg work on the
      // phone (an export, the voice, the recap). Without an id yet, the
      // run stops at the next step (checked after every run).
      if (sessionId !== null) native.cancel(sessionId);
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
  handle.done.then(
    () => keepExportAlive(false),
    () => keepExportAlive(false),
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
  handle.done.then(
    () => keepExportAlive(false),
    () => keepExportAlive(false),
  );
  return handle;
}

const EDITED_PREVIEW_MAX_WIDTH = 480;

/** Short stable hash of what affects the picture (not timestamps). */
function editFingerprint(config: EditConfig): string {
  const relevant = JSON.stringify({
    source: config.sourceUri,
    duration: Math.round(config.sourceDuration * 1000),
    segments: config.defaultEdit?.segments ?? [],
    transitions: [
      ...(config.defaultEdit?.transitions ?? []),
      ...config.custom.transitions,
    ],
    freezes: [...(config.defaultEdit?.freezes ?? []), ...config.custom.freezes],
    blurs: config.custom.blurs,
  });
  let hash = 5381;
  for (let i = 0; i < relevant.length; i++) {
    hash = ((hash << 5) + hash + relevant.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

/**
 * The whole edited video, rendered small (480 px wide) for the Edit page
 * player, so effects are seen exactly as exported without exporting.
 * Effects never change timing, so it lines up 1:1 with the original.
 * Cached per project + edit: reopening an unchanged edit is instant.
 * Nothing is saved to the project's clips.
 */
export function renderEditedPreview(
  projectId: string,
  config: EditConfig,
  onProgress: (fraction: number) => void,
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
    // Only one preview per project: remove previews of older edits.
    if (folder.exists) folder.delete();
    folder.create({ intermediates: true, idempotent: true });
  } catch (error) {
    console.warn("Could not prepare the preview folder:", error);
  }

  return startRender({
    config,
    range: { start: 0, end: config.sourceDuration },
    output: partial,
    onProgress,
    maxWidth: EDITED_PREVIEW_MAX_WIDTH,
    // move() updates `partial` to point at the final name, which startRender
    // then returns.
    afterSuccess: () => partial.move(output),
  });
}
