import { Directory, File, Paths } from "expo-file-system";

import MoviecapFfmpeg from "../../../modules/moviecap-ffmpeg";
import {
  buildTranscribeRequest,
  classifyGeminiError,
  GEMINI_ENDPOINT,
  GEMINI_MODELS,
  GeminiError,
  MAX_AUDIO_BYTES,
  parseTranscribeResponse,
  recapPrompt,
  SCHEMA_STYLES,
  type RecapOptions,
  type StoryLanguage,
  type SchemaStyle,
} from "@/services/dub/gemini";
import type { DubTrack } from "@/types/edit";

export { GeminiError };

export type TranscribeStage = "audio" | "sending" | "listening";

export interface TranscribeHandle {
  done: Promise<DubTrack>;
  cancel: () => void;
}

export class TranscribeCancelledError extends Error {
  constructor() {
    super("Cancelled.");
    this.name = "TranscribeCancelledError";
  }
}

/** FFmpeg needs a plain filesystem path, not a file:// URI. */
const toFsPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ""));

/**
 * AI Dub step 1: take the video's sound (mono, small), send it to Gemini
 * with the user's key, and get back timed lines with Burmese text.
 * Nothing leaves the phone until this is called.
 */
export function transcribeToBurmese(
  videoUri: string,
  duration: number,
  apiKey: string,
  onStage: (stage: TranscribeStage) => void,
  /** Recap narration (Gemini watches and listens) instead of translating. */
  recap?: RecapOptions,
): TranscribeHandle {
  const abort = new AbortController();
  let cancelled = false;
  const check = () => {
    if (cancelled) throw new TranscribeCancelledError();
  };

  const done = (async (): Promise<DubTrack> => {
    const native = MoviecapFfmpeg;
    if (!native)
      throw new Error("AI Dub works in the MovieCap phone app (latest build).");

    const workDir = new Directory(Paths.cache, `dub-${Date.now()}`);
    try {
      // 1. Translate: sound only (mono, 16 kHz, 32 kbps AAC). Recap: also
      //    small pictures (240 px high, 1 frame a second: what Gemini looks
      //    at anyway), so the narration matches what is on screen.
      onStage("audio");
      workDir.create({ intermediates: true, idempotent: true });
      const audio = new File(workDir, recap ? "small.mp4" : "audio.m4a");
      const sound = ["-ac", "1", "-ar", "16000", "-c:a", "aac", "-b:a", "32k"];
      try {
        await native.execute(
          `dub-${Date.now()}`,
          recap
            ? [
                "-y",
                "-i",
                toFsPath(videoUri),
                "-map",
                "0:v:0",
                "-map",
                "0:a:0?",
                "-vf",
                "fps=1,scale=-2:240",
                "-c:v",
                "mpeg4",
                "-q:v",
                "8",
                ...sound,
                toFsPath(audio.uri),
              ]
            : [
                "-y",
                "-i",
                toFsPath(videoUri),
                "-map",
                "0:a:0",
                "-vn",
                ...sound,
                toFsPath(audio.uri),
              ],
        );
      } catch {
        throw new Error(
          "Could not take the sound from this video. Does it have sound? (AI Dub needs the phone app, not the emulator.)",
        );
      }
      check();
      if (!audio.exists || audio.size === 0)
        throw new Error("This video has no sound to translate.");
      if (audio.size > MAX_AUDIO_BYTES) {
        throw new GeminiError(
          recap
            ? "This video is too long for a recap in one go (about 20 minutes is the limit for now)."
            : "This video is too long to translate in one go (about 55 minutes is the limit for now).",
          "tooLong",
        );
      }
      const audioBase64 = await audio.base64();
      check();

      // 2. Ask Gemini. Try the next request spelling / model if one is refused.
      onStage("sending");
      let lastError: unknown = null;
      for (const model of GEMINI_MODELS) {
        for (const style of SCHEMA_STYLES) {
          check();
          try {
            const result = await callGemini(
              model,
              style,
              apiKey,
              audioBase64,
              abort.signal,
              () => onStage("listening"),
              recap
                ? {
                    prompt: recapPrompt(recap, duration),
                    language: recap.language,
                    mimeType: "video/mp4",
                  }
                : undefined,
            );
            const { language, segments, skip } = parseTranscribeResponse(
              result,
              duration,
              (i) => `line-${Date.now()}-${i}`,
              recap ? (recap.language ?? "burmese") : undefined,
            );
            return {
              sourceLanguage: language,
              mode: recap ? ("recap" as const) : ("dialogue" as const),
              ...(recap?.language === "english"
                ? { storyLanguage: "english" as const }
                : {}),
              segments,
              ...(recap && skip.length > 0 ? { skip } : {}),
              model,
              generatedAt: new Date().toISOString(),
            };
          } catch (error) {
            if (cancelled) throw new TranscribeCancelledError();
            lastError = error;
            const kind = error instanceof GeminiError ? error.kind : "other";
            if (kind === "schema") continue; // try the next spelling
            if (kind === "model") break; // try the next model
            throw error; // key, quota, blocked, too long, network...
          }
        }
      }
      throw lastError ?? new Error("Gemini could not be reached.");
    } finally {
      try {
        if (workDir.exists) workDir.delete();
      } catch {
        // cache; ignore
      }
    }
  })();

  return {
    done,
    cancel: () => {
      cancelled = true;
      abort.abort();
    },
  };
}

async function callGemini(
  model: string,
  style: SchemaStyle,
  apiKey: string,
  audioBase64: string,
  signal: AbortSignal,
  onSent: () => void,
  recap?: { prompt: string; mimeType: string; language?: StoryLanguage },
): Promise<unknown> {
  let response: Response;
  try {
    const request = fetch(`${GEMINI_ENDPOINT}/${model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(
        buildTranscribeRequest(
          audioBase64,
          recap?.mimeType ?? "audio/m4a",
          style,
          recap
            ? { prompt: recap.prompt, language: recap.language }
            : undefined,
        ),
      ),
      signal,
    });
    // The upload is quick; most of the wait is Gemini listening.
    setTimeout(onSent, 1500);
    response = await request;
  } catch (error) {
    if (signal.aborted) throw new TranscribeCancelledError();
    throw new GeminiError(
      `Could not reach Gemini. Check the internet connection. (${String(error)})`,
      "network",
    );
  }
  const body = await response.text();
  if (!response.ok) throw classifyGeminiError(response.status, body);
  try {
    return JSON.parse(body);
  } catch {
    throw new GeminiError(
      "Gemini's answer was not readable. Please try again.",
      "bad",
    );
  }
}
