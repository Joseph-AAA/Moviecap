import { Directory, File, Paths } from "expo-file-system";

import { deleteWhenFree } from "@/services/render/activeRenders";
import MoviecapFfmpeg from "../../../modules/moviecap-ffmpeg";
import {
  base64ToBytes,
  parseWav,
  pcmFromBytes,
  placeLines,
  rateFromMime,
  trimSilence,
  wavBytes,
  type Pcm,
} from "@/services/dub/audio";
import { classifyGeminiError, GeminiError } from "@/services/dub/gemini";
import {
  buildTtsRequest,
  isDailyLimit,
  parseTtsResponse,
  retryDelaySeconds,
  TTS_MODELS,
  voiceForLine,
  type TtsApi,
} from "@/services/dub/geminiTts";
import { createProjectDirectory } from "@/services/videoStorage";
import { soundsRepeated, voiceChanges } from "@/services/dub/lines";
import { planCutVoice } from "@/services/timeline/cutPlan";
import { planVoice, shownTimes } from "@/services/timeline/stretch";
import {
  groupLines,
  groupText,
  RequestPacer,
  splitAtPauses,
} from "@/services/dub/voiceBatch";
import type {
  CutSettings,
  DubSegment,
  DubVoice,
  DubVoiceLine,
} from "@/types/edit";

export class VoiceCancelledError extends Error {
  constructor() {
    super("Cancelled.");
    this.name = "VoiceCancelledError";
  }
}

/** How long a piece of voice lasts (s). */
const seconds = (pcm: Pcm) => pcm.samples.length / pcm.sampleRate;
const toFsPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ""));
const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new VoiceCancelledError());
    });
  });

/** The first model/API combination that worked, reused for later lines. */
let workingRoute: { model: string; api: TtsApi } | null = null;

/** Requests start at a steady pace under Google's per-minute limit. */
const pacer = new RequestPacer(3000);

/**
 * Voice models whose DAILY limit was reached today: the next model (with
 * its own daily limit) is used instead. Forgotten the next day.
 */
let exhausted = { day: "", models: new Set<string>() };
function exhaustedModels(): Set<string> {
  const day = new Date().toISOString().slice(0, 10);
  if (exhausted.day !== day) exhausted = { day, models: new Set() };
  return exhausted.models;
}

/** Model/API routes to try, the one that worked first; skips used-up models. */
function ttsRoutes(): { model: string; api: TtsApi }[] {
  const usedUp = exhaustedModels();
  const all = TTS_MODELS.filter((m) => !usedUp.has(m)).flatMap((model) =>
    (["generateContent", "interactions"] as TtsApi[]).map((api) => ({
      model,
      api,
    })),
  );
  if (workingRoute && !usedUp.has(workingRoute.model)) {
    const first = workingRoute;
    return [
      first,
      ...all.filter((r) => r.model !== first.model || r.api !== first.api),
    ];
  }
  return all;
}

/** A line that gets no answer within this time is asked again (then skipped). */
const LINE_TIMEOUT_MS = 45000;
const MAX_TIMEOUTS = 2;

/** Thrown for a line Gemini never answered: that line is skipped, not all. */
class LineTimeoutError extends GeminiError {
  constructor() {
    super("Gemini did not answer for this line in time.", "other");
  }
}

/** One Burmese line -> 16-bit mono PCM (silence trimmed). */
async function speakLine(
  text: string,
  voice: string,
  apiKey: string,
  signal: AbortSignal,
  /** What the line is waiting for (shown to the user), or null when done. */
  onWait?: (status: string | null) => void,
): Promise<Pcm> {
  const routes = ttsRoutes();
  if (routes.length === 0) {
    throw new GeminiError(
      "Today's Burmese voice limit at Google is reached (all voice models). " +
        "It resets at midnight US time (about 3-4 pm in Malaysia). Finished lines are kept.",
      "quota",
    );
  }
  let lastError: unknown = null;
  let timeouts = 0;
  let networkRetries = 0;

  for (const route of routes) {
    if (exhaustedModels().has(route.model)) continue;
    for (let attempt = 0; attempt < 4; attempt++) {
      const { url, body } = buildTtsRequest(
        route.api,
        route.model,
        voice,
        text,
      );
      // Steady pace: wait for this request's turn (no burst, no blocking).
      const turn = pacer.reserve(Date.now());
      if (turn > 0) await sleep(turn, signal);
      // This try gets its own time limit (a request with no answer would
      // otherwise wait forever and the voice would stop at e.g. 31 / 32).
      const attemptAbort = new AbortController();
      const forwardCancel = () => attemptAbort.abort();
      signal.addEventListener("abort", forwardCancel);
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        attemptAbort.abort();
      }, LINE_TIMEOUT_MS);
      let response: Response;
      let answer: string;
      try {
        response = await fetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-goog-api-key": apiKey,
            ...(route.api === "interactions"
              ? { "Api-Revision": "2026-05-20" }
              : {}),
          },
          body: JSON.stringify(body),
          signal: attemptAbort.signal,
        });
        answer = await response.text();
      } catch (error) {
        if (signal.aborted) throw new VoiceCancelledError();
        if (timedOut) {
          timeouts++;
          if (timeouts >= MAX_TIMEOUTS) throw new LineTimeoutError();
          onWait?.("No answer from Gemini for a line, trying again…");
          attempt--; // a slow answer is not a "too many requests" try
          continue;
        }
        // A short internet drop: wait a moment and try once more.
        if (networkRetries < 1) {
          networkRetries++;
          onWait?.("Internet problem, trying again…");
          await sleep(3000, signal);
          attempt--;
          continue;
        }
        throw new GeminiError(
          `Could not reach Gemini. Check the internet connection. (${String(error)})`,
          "network",
        );
      } finally {
        clearTimeout(timer);
        signal.removeEventListener("abort", forwardCancel);
      }

      if (response.status === 429 && isDailyLimit(answer)) {
        // Today's limit for THIS model: continue with the next model.
        exhaustedModels().add(route.model);
        if (workingRoute?.model === route.model) workingRoute = null;
        lastError = new GeminiError(
          "Today's Burmese voice limit at Google is reached. It resets at " +
            "midnight US time (about 3-4 pm in Malaysia). Finished lines are kept.",
          "quota",
          429,
        );
        onWait?.("Today's limit reached on one voice model, using the other…");
        break;
      }
      if (response.status === 429 && attempt < 3) {
        // Too many requests per minute: go slower from now on, wait, retry.
        pacer.slowDown();
        const seconds = retryDelaySeconds(answer);
        onWait?.(`Waiting for Gemini's limit… about ${Math.ceil(seconds)} s`);
        await sleep(seconds * 1000, signal);
        continue;
      }
      if (!response.ok) {
        const error = classifyGeminiError(response.status, answer);
        lastError = error;
        if (
          error.kind === "model" ||
          error.kind === "schema" ||
          (response.status === 400 && !workingRoute)
        )
          break;
        throw error;
      }

      const { data, mimeType } = parseTtsResponse(JSON.parse(answer));
      const bytes = base64ToBytes(data);
      const pcm = parseWav(bytes) ?? {
        sampleRate: rateFromMime(mimeType),
        samples: pcmFromBytes(bytes),
      };
      workingRoute = route;
      onWait?.(null);
      return {
        sampleRate: pcm.sampleRate,
        samples: trimSilence(pcm.samples, pcm.sampleRate),
      };
    }
  }
  throw (
    lastError ?? new GeminiError("Gemini could not make the voice.", "other")
  );
}

/**
 * Several lines (same voice) in ONE request, cut back into one piece per
 * line at the pauses. Null when the audio can't be cut cleanly: then the
 * lines are spoken one by one.
 */
async function speakGroup(
  texts: string[],
  voice: string,
  apiKey: string,
  signal: AbortSignal,
  onWait?: (status: string | null) => void,
): Promise<Pcm[] | null> {
  const pcm = await speakLine(groupText(texts), voice, apiKey, signal, onWait);
  const ranges = splitAtPauses(
    pcm.samples,
    pcm.sampleRate,
    texts.length,
    texts.map((t) => t.length),
  );
  if (!ranges) return null;
  return ranges.map(([a, b]) => ({
    sampleRate: pcm.sampleRate,
    samples: trimSilence(pcm.samples.subarray(a, b), pcm.sampleRate),
  }));
}

/** All pieces are placed at this rate (Gemini speaks 24 kHz). */
const TRACK_RATE = 24000;

/**
 * Make a piece ready to place: speed it up (pitch kept) when it must fit a
 * shorter slot, and bring it to the track's sample rate.
 */
async function preparePiece(
  pcm: Pcm,
  speed: number,
  workDir: Directory,
  name: string,
): Promise<Pcm> {
  const native = MoviecapFfmpeg;
  if (!native || (speed <= 1 && pcm.sampleRate === TRACK_RATE)) return pcm;
  const input = new File(workDir, `${name}-in.wav`);
  const output = new File(workDir, `${name}-out.wav`);
  await input.write(wavBytes(pcm.samples, pcm.sampleRate));
  await native.execute(`voice-${name}-${Date.now()}`, [
    "-y",
    "-i",
    toFsPath(input.uri),
    ...(speed > 1 ? ["-filter:a", `atempo=${speed}`] : []),
    "-ac",
    "1",
    "-ar",
    String(TRACK_RATE),
    "-c:a",
    "pcm_s16le",
    toFsPath(output.uri),
  ]);
  return parseWav(await output.bytes()) ?? pcm;
}

/** Read a saved piece (.wav). */
async function readPiece(uri: string): Promise<Pcm | null> {
  const file = new File(uri);
  if (!file.exists) return null;
  return parseWav(await file.bytes());
}

/**
 * Voices made before line editing have no pieces: cut each line out of
 * the old track (from its start until the next line starts).
 */
async function cutFromTrack(
  trackUri: string,
  start: number,
  until: number,
  workDir: Directory,
  name: string,
): Promise<Pcm | null> {
  const native = MoviecapFfmpeg;
  if (!native) return null;
  const output = new File(workDir, `${name}-cut.wav`);
  await native.execute(`voice-cut-${name}-${Date.now()}`, [
    "-y",
    "-ss",
    String(start),
    "-t",
    String(Math.max(0.3, until - start)),
    "-i",
    toFsPath(trackUri),
    "-ac",
    "1",
    "-ar",
    String(TRACK_RATE),
    "-c:a",
    "pcm_s16le",
    toFsPath(output.uri),
  ]);
  const pcm = parseWav(await output.bytes());
  return pcm
    ? {
        sampleRate: pcm.sampleRate,
        samples: trimSilence(pcm.samples, pcm.sampleRate),
      }
    : null;
}

export interface VoiceHandle {
  done: Promise<DubVoice>;
  cancel: () => void;
}

/**
 * AI Dub voice. `voice` is a Gemini voice name or "Auto" (each line by its
 * speaker: man / woman / child). With no `existing` voice every line is
 * spoken. With an existing voice, ONLY lines whose words or voice changed
 * are spoken again; moved lines are just re-placed and the rest are reused,
 * so Gemini is asked only for what changed. Each line's piece is kept in the
 * project folder; the whole-video track (.m4a) is rebuilt from the pieces.
 */
export function makeBurmeseVoice(
  projectId: string,
  segments: DubSegment[],
  voice: string,
  apiKey: string,
  duration: number,
  onProgress: (done: number, total: number) => void,
  existing?: DubVoice | null,
  /** Deleted lines whose pieces are kept for restoring. */
  keepSpareIds: string[] = [],
  /** What it is waiting for right now (null: nothing). */
  onStatus?: (status: string | null) => void,
  /** ✂ Cut to voice (null: the whole video stays). */
  cut: CutSettings | null = null,
  /** Scenes with only a logo (never shown when the video is cut). */
  skip: { start: number; end: number }[] = [],
): VoiceHandle {
  const abort = new AbortController();

  const done = (async (): Promise<DubVoice> => {
    const native = MoviecapFfmpeg;
    if (!native)
      throw new Error(
        "The Burmese voice needs the MovieCap phone app (latest build).",
      );
    if (segments.length === 0)
      throw new Error("There are no Burmese lines to speak.");

    const reuse = existing ?? null;
    // Pieces of deleted lines count too: a restored line reuses its piece.
    const oldLines = { ...(reuse?.spare ?? {}), ...(reuse?.lines ?? {}) };
    const respeak = new Set(
      reuse
        ? voiceChanges(
            segments,
            reuse.lines,
            { setting: voice, madeWith: reuse.name },
            reuse.spare,
          ).respeak
        : segments.map((s) => s.id),
    );

    const projectDir = createProjectDirectory(projectId);
    const dubDir = new Directory(projectDir, "dub");
    const piecesDir = new Directory(dubDir, "lines");
    piecesDir.create({ intermediates: true, idempotent: true });
    const workDir = new Directory(Paths.cache, `voice-${Date.now()}`);
    workDir.create({ intermediates: true, idempotent: true });

    // Lines already made in an earlier run that did not finish (stopped,
    // cancelled, app closed): reused, so making the voice continues where
    // it stopped instead of from line 1 (and no line is paid for twice).
    const progressFile = new File(dubDir, "voice-progress.json");
    let progress: Record<string, DubVoiceLine> = {};
    try {
      if (progressFile.exists) progress = JSON.parse(await progressFile.text());
    } catch {
      progress = {};
    }
    let saving = Promise.resolve();
    const saveProgress = () => {
      const snapshot = JSON.stringify(progress);
      saving = saving.then(() => progressFile.write(snapshot)).catch(() => {});
      return saving;
    };

    try {
      const pieces: Record<string, DubVoiceLine> = {};
      const needed = segments.filter((s) => respeak.has(s.id));
      for (const segment of needed) {
        const made = progress[segment.id];
        if (
          made &&
          made.text === segment.text &&
          made.voice === voiceForLine(voice, segment) &&
          new File(made.uri).exists
        ) {
          pieces[segment.id] = {
            ...made,
            start: segment.start,
            end: segment.end,
          };
        }
      }
      const toSpeak = needed.filter((s) => !pieces[s.id]);
      let finished = needed.length - toSpeak.length;
      let failed = 0;
      let firstError: unknown = null;
      onProgress(finished, needed.length);

      // 1. Speak only the lines that need it: several lines per request
      //    (same voice), two requests at a time, at a steady pace.
      const groups = groupLines(
        toSpeak.map((segment) => ({
          segment,
          text: segment.text,
          voice: voiceForLine(voice, segment),
        })),
      );
      const savePiece = async (
        segment: DubSegment,
        lineVoice: string,
        pcm: Pcm,
      ) => {
        const file = new File(piecesDir, `${segment.id}-${Date.now()}.wav`);
        await file.write(wavBytes(pcm.samples, pcm.sampleRate));
        pieces[segment.id] = {
          uri: file.uri,
          text: segment.text,
          voice: lineVoice,
          start: segment.start,
          end: segment.end,
          freeze: segment.freeze,
        };
        // Saved at once: kept even if the rest stops.
        progress[segment.id] = pieces[segment.id];
        void saveProgress();
        finished++;
        onProgress(finished, needed.length);
      };
      const lineFailed = (error: unknown) => {
        if (abort.signal.aborted) throw new VoiceCancelledError();
        const kind = error instanceof GeminiError ? error.kind : "other";
        // Stop everything for problems every line would have.
        if (
          kind === "key" ||
          kind === "quota" ||
          kind === "network" ||
          kind === "model"
        )
          throw error;
        failed++;
        firstError ??= error;
        onStatus?.(null);
        finished++;
        onProgress(finished, needed.length);
      };
      // One line on its own (also the fallback when a group can't be cut).
      const speakOne = async (item: (typeof groups)[number][number]) => {
        try {
          const say = () =>
            speakLine(item.text, item.voice, apiKey, abort.signal, onStatus);
          let pcm = await say();
          // Far too long for its words: Gemini likely said it twice. Asked
          // once more; the shorter answer is kept.
          if (soundsRepeated(item.text, seconds(pcm))) {
            console.log(
              `Voice line ${item.segment.id} is ${seconds(pcm).toFixed(1)} s, too long: asked again`,
            );
            const again = await say();
            if (seconds(again) < seconds(pcm)) pcm = again;
          }
          await savePiece(item.segment, item.voice, pcm);
        } catch (error) {
          lineFailed(error);
        }
      };

      let next = 0;
      const worker = async () => {
        while (next < groups.length) {
          const group = groups[next++];
          if (group.length === 1) {
            await speakOne(group[0]);
            continue;
          }
          let cut: Pcm[] | null = null;
          try {
            cut = await speakGroup(
              group.map((g) => g.text),
              group[0].voice,
              apiKey,
              abort.signal,
              onStatus,
            );
          } catch (error) {
            if (abort.signal.aborted) throw new VoiceCancelledError();
            const kind = error instanceof GeminiError ? error.kind : "other";
            if (kind === "key" || kind === "quota" || kind === "model")
              throw error;
            cut = null; // e.g. no answer: try the lines one by one
          }
          console.log(
            `Voice group of ${group.length} lines: ${cut ? "cut OK" : "fallback, one by one"}`,
          );
          // A piece far too long for its words: a line said twice, or the
          // cut is wrong (its neighbour then misses words): one by one.
          if (
            cut?.some((pcm, i) => soundsRepeated(group[i].text, seconds(pcm)))
          ) {
            console.log("Voice group: a piece is too long, one by one");
            cut = null;
          }
          if (cut) {
            for (let i = 0; i < group.length; i++)
              await savePiece(group[i].segment, group[i].voice, cut[i]);
          } else {
            for (const item of group) await speakOne(item);
          }
        }
      };
      await Promise.all([worker(), worker()]);
      await saving;
      if (abort.signal.aborted) throw new VoiceCancelledError();
      onStatus?.("Putting the voice together…");

      // 2. Reuse every other line's piece (old voices: cut from the old track).
      const oldStarts = Object.values(oldLines)
        .map((l) => l.start)
        .sort((x, y) => x - y);
      for (const segment of segments) {
        if (pieces[segment.id] || respeak.has(segment.id)) continue;
        const old = oldLines[segment.id];
        if (!old) continue;
        if (old.uri && new File(old.uri).exists) {
          pieces[segment.id] = {
            ...old,
            voice: old.voice ?? reuse?.name,
            start: segment.start,
            end: segment.end,
            freeze: segment.freeze,
          };
          continue;
        }
        if (reuse?.trackUri) {
          const until = oldStarts.find((t) => t > old.start + 0.01) ?? duration;
          const pcm = await cutFromTrack(
            reuse.trackUri,
            old.start,
            until,
            workDir,
            segment.id,
          );
          if (pcm && pcm.samples.length > 0) {
            const file = new File(piecesDir, `${segment.id}-${Date.now()}.wav`);
            await file.write(wavBytes(pcm.samples, pcm.sampleRate));
            pieces[segment.id] = {
              uri: file.uri,
              text: segment.text,
              voice: old.voice ?? reuse.name,
              start: segment.start,
              end: segment.end,
              freeze: segment.freeze,
            };
          }
        }
      }
      if (Object.keys(pieces).length === 0)
        throw firstError ?? new Error("No line could be spoken.");

      // 3. Place the pieces so voices NEVER overlap: each line starts at its
      //    time or right after the previous line has finished, whichever is
      //    later (sped up a little first if it can't fit; catches up in pauses).
      const ordered: { segment: DubSegment; pcm: Pcm }[] = [];
      for (const segment of segments) {
        const piece = pieces[segment.id];
        if (!piece) continue;
        const pcm = await readPiece(piece.uri);
        if (pcm && pcm.samples.length > 0) ordered.push({ segment, pcm });
      }
      // Voice at normal speed: where a line is too long, that part of the
      // VIDEO is slowed instead (never below 60%; voice at most 1.15x).
      const spokenLines = ordered.map(({ segment, pcm }) => ({
        start: segment.start,
        end: segment.end,
        seconds: pcm.samples.length / pcm.sampleRate,
        freeze: segment.freeze,
      }));
      // ✂ Cut to voice: the video is also cut where nothing is said.
      const cutPlan = cut
        ? planCutVoice(spokenLines, duration, cut, skip)
        : null;
      const plan = cutPlan ?? planVoice(spokenLines, duration);
      const placed: { start: number; samples: Int16Array }[] = [];
      for (let i = 0; i < ordered.length; i++) {
        const ready = await preparePiece(
          ordered[i].pcm,
          plan.placements[i].speed,
          workDir,
          `p${i}`,
        );
        placed.push({ start: plan.placements[i].at, samples: ready.samples });
      }

      // 4. One track for the whole video (.m4a) for playback and export.
      // The track follows the OUTPUT timeline (longer by the slowed parts).
      const track = placeLines(placed, TRACK_RATE, plan.outputDuration);
      const wav = new File(workDir, "voice.wav");
      await wav.write(wavBytes(track, TRACK_RATE));
      const output = new File(dubDir, `voice-${Date.now()}.m4a`);
      await native.execute(`voice-track-${Date.now()}`, [
        "-y",
        "-i",
        toFsPath(wav.uri),
        "-c:a",
        "aac",
        "-b:a",
        "96k",
        "-ar",
        "44100",
        "-ac",
        "1",
        toFsPath(output.uri),
      ]);
      if (!output.exists || output.size === 0)
        throw new Error("Could not save the voice track.");

      // Deleted lines keep their pieces (restorable without Gemini).
      const inTrack = new Set(segments.map((s) => s.id));
      const spare: Record<string, DubVoiceLine> = {};
      for (const id of keepSpareIds) {
        const old = oldLines[id];
        if (!inTrack.has(id) && old?.uri && new File(old.uri).exists)
          spare[id] = { ...old, voice: old.voice ?? reuse?.name };
      }

      // Tidy up: older tracks, and pieces no longer used.
      const keep = new Set(
        [...Object.values(pieces), ...Object.values(spare)].map((p) => p.uri),
      );
      for (const item of dubDir.list()) {
        if (
          item instanceof File &&
          item.uri !== output.uri &&
          item.name.startsWith("voice-")
        ) {
          // An export still using the old track: deleted when it is done.
          deleteWhenFree(item.uri, () => {
            if (item.exists) item.delete();
          });
        }
      }
      for (const item of piecesDir.list()) {
        if (item instanceof File && !keep.has(item.uri)) {
          try {
            item.delete();
          } catch {
            // ignore
          }
        }
      }

      const shown =
        cutPlan?.spoken ??
        shownTimes(spokenLines, plan.placements, plan.slowParts);
      if (failed > 0)
        console.warn(`${failed} line(s) got no voice:`, firstError);
      return {
        name: voice,
        trackUri: output.uri,
        lineCount: placed.length,
        generatedAt: new Date().toISOString(),
        lines: pieces,
        slowParts: plan.slowParts,
        cut,
        // When each line is heard, so its subtitle shows at that moment.
        spoken: Object.fromEntries(
          ordered.map(({ segment }, i) => [segment.id, shown[i]]),
        ),
        spare,
      };
    } finally {
      try {
        if (workDir.exists) workDir.delete();
      } catch {
        // cache; ignore
      }
    }
  })();

  return { done, cancel: () => abort.abort() };
}

/**
 * Voices made before line editing existed have no pieces. Record what each
 * line said and where (no files yet), so later edits can be detected; the
 * pieces are cut from the old track the next time the voice is updated.
 */
export function withLineRecords(
  voice: DubVoice,
  segments: DubSegment[],
): DubVoice {
  if (voice.lines) return voice;
  const lines: Record<string, DubVoiceLine> = {};
  for (const s of segments)
    lines[s.id] = { uri: "", text: s.text, start: s.start, end: s.end };
  return { ...voice, lines };
}

/** "Try voice": speak one line and save it in the cache to play once. */
export async function tryVoice(
  text: string,
  voice: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<string> {
  const pcm = await speakLine(text, voice, apiKey, signal);
  const folder = new Directory(Paths.cache, "voice-try");
  folder.create({ intermediates: true, idempotent: true });
  const file = new File(folder, `${voice}-${Date.now()}.wav`);
  await file.write(wavBytes(pcm.samples, pcm.sampleRate));
  return file.uri;
}
