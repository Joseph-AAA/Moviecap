/**
 * Gemini speech (TTS) with the user's own key: Burmese text -> audio.
 * Pure request/response helpers; the network loop is in voice.ts.
 *
 * Burmese is listed for gemini-3.8-flash-tts (Nov 2026 docs). The docs
 * show the newer Interactions API; generateContent is tried first and the
 * Interactions shape is the fallback.
 */

import type { Speaker } from "../../types/edit.ts";
import { classifyGeminiError, GEMINI_ENDPOINT, GeminiError } from "./gemini.ts";

export const TTS_MODELS = [
  "gemini-3.8-flash-tts",
  "gemini-3.1-flash-tts-preview",
] as const;
export const INTERACTIONS_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/interactions";

/** Voices offered in the app (Gemini voices speak every supported language). */
export const DUB_VOICES = [
  { name: "Kore", label: "Kore", gender: "female" },
  { name: "Aoede", label: "Aoede", gender: "female" },
  { name: "Leda", label: "Leda", gender: "female" },
  { name: "Charon", label: "Charon", gender: "male" },
  { name: "Puck", label: "Puck", gender: "male" },
  { name: "Orus", label: "Orus", gender: "male" },
] as const;
/** Voice mode: each line gets the voice for its speaker (man/woman/child). */
export const AUTO_VOICE = "Auto";
/** Auto voices. Gemini has no child voice: Leda is the youngest-sounding. */
export const SPEAKER_VOICES: Record<Speaker, string> = {
  man: "Charon",
  woman: "Aoede",
  child: "Leda",
};
export const SPEAKER_LABELS: Record<Speaker, { icon: string; label: string }> =
  {
    man: { icon: "👨", label: "Male" },
    woman: { icon: "👩", label: "Female" },
    child: { icon: "🧒", label: "Kids" },
  };
export const DEFAULT_VOICE = AUTO_VOICE;

/**
 * The Gemini voice that speaks a line: by its speaker with "Auto" or when
 * the user picked Male / Female / Kids for it; otherwise the chosen voice.
 */
export function voiceForLine(
  setting: string,
  line: { speaker?: Speaker; speakerFixed?: boolean },
): string {
  return setting === AUTO_VOICE || line.speakerFixed
    ? SPEAKER_VOICES[line.speaker ?? "man"]
    : setting;
}

/** Which of Male / Female / Kids a voice name is (null: another voice). */
export function speakerOfVoice(voice: string): Speaker | null {
  const found = (Object.keys(SPEAKER_VOICES) as Speaker[]).find(
    (sp) => SPEAKER_VOICES[sp] === voice,
  );
  return found ?? null;
}
/** Volumes when a voice is first applied: Burmese 40%, original muted. */
export const DEFAULT_VOICE_VOLUME = 0.4;
export const DEFAULT_ORIGINAL_VOLUME = 0;

export type TtsApi = "generateContent" | "interactions";

/** The text to speak (exactly the Burmese line). */
export function ttsText(burmese: string): string {
  // Only the Burmese: an English style hint in front was spoken aloud.
  return burmese.trim();
}

export function buildTtsRequest(
  api: TtsApi,
  model: string,
  voice: string,
  burmese: string,
): { url: string; body: Record<string, unknown> } {
  if (api === "generateContent") {
    return {
      url: `${GEMINI_ENDPOINT}/${model}:generateContent`,
      body: {
        contents: [{ role: "user", parts: [{ text: ttsText(burmese) }] }],
        generationConfig: {
          responseModalities: ["AUDIO"],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: voice } },
          },
        },
      },
    };
  }
  return {
    url: INTERACTIONS_ENDPOINT,
    body: {
      model,
      input: [
        {
          type: "user_input",
          content: [{ type: "text", text: ttsText(burmese) }],
        },
      ],
      response_format: { type: "audio" },
      generation_config: { speech_config: [{ voice }] },
    },
  };
}

/** Find the audio in either API's answer: base64 data + its MIME type. */
export function parseTtsResponse(response: unknown): {
  data: string;
  mimeType: string;
} {
  const r = response as {
    candidates?: {
      content?: {
        parts?: {
          inlineData?: { data?: string; mimeType?: string };
          inline_data?: { data?: string; mime_type?: string };
        }[];
      };
      finishReason?: string;
    }[];
    steps?: {
      content?: {
        type?: string;
        data?: string;
        mime_type?: string;
        mimeType?: string;
      }[];
    }[];
    promptFeedback?: { blockReason?: string };
  };
  if (r?.promptFeedback?.blockReason)
    throw new GeminiError("Gemini refused this line.", "blocked");

  for (const part of r?.candidates?.[0]?.content?.parts ?? []) {
    const inline =
      part.inlineData ??
      (part.inline_data && {
        data: part.inline_data.data,
        mimeType: part.inline_data.mime_type,
      });
    if (inline?.data)
      return {
        data: inline.data,
        mimeType: inline.mimeType ?? "audio/L16;rate=24000",
      };
  }
  for (const step of r?.steps ?? []) {
    for (const c of step.content ?? []) {
      if (c.type === "audio" && c.data)
        return {
          data: c.data,
          mimeType: c.mime_type ?? c.mimeType ?? "audio/wav",
        };
    }
  }
  const reason = r?.candidates?.[0]?.finishReason;
  throw new GeminiError(
    reason && reason !== "STOP"
      ? `Gemini made no voice for a line (${reason}).`
      : "Gemini made no voice for a line.",
    "bad",
  );
}

/** Seconds to wait before retrying a "too many requests" answer (from Google's retryDelay). */
export function retryDelaySeconds(body: string, fallback = 20): number {
  const match = /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(body);
  return match ? Math.min(90, Math.ceil(Number(match[1]))) : fallback;
}

/** True for a daily limit (waiting a minute won't help). */
export function isDailyLimit(body: string): boolean {
  return /per.?day|PerDay|RequestsPerDay/i.test(body);
}

export { classifyGeminiError };
