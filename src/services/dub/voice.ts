import { Directory, File, Paths } from "expo-file-system";

import MoviecapFfmpeg from "../../../modules/moviecap-ffmpeg";
import {
  base64ToBytes,
  fitSpeed,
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
  type TtsApi,
} from "@/services/dub/geminiTts";
import { createProjectDirectory } from "@/services/videoStorage";
import type { DubSegment, DubVoice } from "@/types/edit";

export class VoiceCancelledError extends Error {
  constructor() {
    super("Cancelled.");
    this.name = "VoiceCancelledError";
  }
}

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

/** One Burmese line -> 16-bit mono PCM (silence trimmed). */
async function speakLine(
  text: string,
  voice: string,
  apiKey: string,
  signal: AbortSignal,
): Promise<Pcm> {
  const routes = workingRoute
    ? [workingRoute]
    : TTS_MODELS.flatMap((model) =>
        (["generateContent", "interactions"] as TtsApi[]).map((api) => ({
          model,
          api,
        })),
      );
  let lastError: unknown = null;

  for (const route of routes) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const { url, body } = buildTtsRequest(
        route.api,
        route.model,
        voice,
        text,
      );
      let response: Response;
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
          signal,
        });
      } catch (error) {
        if (signal.aborted) throw new VoiceCancelledError();
        throw new GeminiError(
          `Could not reach Gemini. Check the internet connection. (${String(error)})`,
          "network",
        );
      }
      const answer = await response.text();

      if (response.status === 429 && !isDailyLimit(answer) && attempt < 3) {
        // Too many requests per minute on the free plan: wait and retry.
        await sleep(retryDelaySeconds(answer) * 1000, signal);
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

/** Speed a line up with FFmpeg (pitch kept) so it fits its time. */
async function speedUp(
  pcm: Pcm,
  speed: number,
  workDir: Directory,
  name: string,
): Promise<Pcm> {
  const native = MoviecapFfmpeg;
  if (!native || speed <= 1) return pcm;
  const input = new File(workDir, `${name}-in.wav`);
  const output = new File(workDir, `${name}-fast.wav`);
  await input.write(wavBytes(pcm.samples, pcm.sampleRate));
  await native.execute(`voice-${name}`, [
    "-y",
    "-i",
    toFsPath(input.uri),
    "-filter:a",
    `atempo=${speed}`,
    "-ac",
    "1",
    "-ar",
    String(pcm.sampleRate),
    "-c:a",
    "pcm_s16le",
    toFsPath(output.uri),
  ]);
  const fast = parseWav(await output.bytes());
  return fast ?? pcm;
}

export interface VoiceHandle {
  done: Promise<DubVoice>;
  cancel: () => void;
}

/**
 * AI Dub step 3: speak every Burmese line with one Gemini voice and place
 * each at its time, making one voice track for the whole video (.m4a in
 * the project folder). The video itself is never changed.
 */
export function makeBurmeseVoice(
  projectId: string,
  segments: DubSegment[],
  voice: string,
  apiKey: string,
  duration: number,
  onProgress: (done: number, total: number) => void,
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

    const workDir = new Directory(Paths.cache, `voice-${Date.now()}`);
    workDir.create({ intermediates: true, idempotent: true });
    try {
      const placed: { start: number; samples: Int16Array }[] = [];
      let sampleRate = 24000;
      let finished = 0;
      let failed = 0;
      let firstError: unknown = null;
      onProgress(0, segments.length);

      // Two lines at a time: quicker, but gentle on the free per-minute limit.
      let next = 0;
      const worker = async () => {
        while (next < segments.length) {
          const index = next++;
          const segment = segments[index];
          try {
            let pcm = await speakLine(
              segment.text,
              voice,
              apiKey,
              abort.signal,
            );
            sampleRate = pcm.sampleRate;
            const available =
              (segments[index + 1]?.start ?? duration) - segment.start;
            const speed = fitSpeed(
              pcm.samples.length / pcm.sampleRate,
              available,
            );
            if (speed > 1)
              pcm = await speedUp(pcm, speed, workDir, `l${index}`);
            placed.push({ start: segment.start, samples: pcm.samples });
          } catch (error) {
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
          }
          finished++;
          onProgress(finished, segments.length);
        }
      };
      await Promise.all([worker(), worker()]);
      if (abort.signal.aborted) throw new VoiceCancelledError();
      if (placed.length === 0)
        throw firstError ?? new Error("No line could be spoken.");

      // One track for the whole video, then a small .m4a for playback/export.
      const track = placeLines(placed, sampleRate, duration);
      const wav = new File(workDir, "voice.wav");
      await wav.write(wavBytes(track, sampleRate));
      const folder = new Directory(createProjectDirectory(projectId), "dub");
      folder.create({ intermediates: true, idempotent: true });
      const output = new File(folder, `voice-${Date.now()}.m4a`);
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

      // Only one voice track per project: remove older ones.
      for (const item of folder.list()) {
        if (
          item instanceof File &&
          item.uri !== output.uri &&
          item.name.startsWith("voice-")
        ) {
          try {
            item.delete();
          } catch {
            // ignore
          }
        }
      }

      if (failed > 0)
        console.warn(`${failed} line(s) got no voice:`, firstError);
      return {
        name: voice,
        trackUri: output.uri,
        lineCount: placed.length,
        generatedAt: new Date().toISOString(),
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
