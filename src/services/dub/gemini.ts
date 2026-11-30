/**
 * Google Gemini (free AI Studio key): listen to a video's audio and return
 * timed lines, each with the original words and a Burmese translation.
 *
 * Pure (no React Native imports) so it can be tested with `npm test`.
 * The network call itself lives in transcribe.ts.
 *
 * The Gemini docs (Nov 2026) disagree on a few REST field names, so the
 * request comes in variants that transcribe.ts tries in order.
 */

import type { DubSegment, Speaker } from "../../types/edit.ts";

/** Gemini's speaker label -> man / woman / child (unknown -> undefined). */
export function parseSpeaker(value: unknown): Speaker | undefined {
  if (typeof value !== "string") return undefined;
  const v = value.trim().toLowerCase();
  if (/child|kid|boy|girl/.test(v)) return "child";
  if (/woman|female|lady|^f$/.test(v)) return "woman";
  if (/^man$|male|^m$|guy/.test(v)) return "man";
  return undefined;
}

/**
 * One person keeps one voice: lines with the same speaker id all get the
 * type most of that person's lines got (fixes a few lines mislabelled,
 * e.g. a woman heard as a man once). A tie keeps each line's own label.
 */
export function smoothSpeakers<
  T extends { speakerId?: string; speaker?: Speaker },
>(lines: T[]): T[] {
  const votes = new Map<string, Map<Speaker, number>>();
  for (const l of lines) {
    if (!l.speakerId || !l.speaker) continue;
    const count = votes.get(l.speakerId) ?? new Map<Speaker, number>();
    count.set(l.speaker, (count.get(l.speaker) ?? 0) + 1);
    votes.set(l.speakerId, count);
  }
  const winner = new Map<string, Speaker>();
  for (const [id, count] of votes) {
    const sorted = [...count.entries()].sort((a, b) => b[1] - a[1]);
    if (sorted.length === 1 || sorted[0][1] > sorted[1][1])
      winner.set(id, sorted[0][0]);
  }
  return lines.map((l) => {
    const w = l.speakerId ? winner.get(l.speakerId) : undefined;
    return w ? { ...l, speaker: w } : l;
  });
}

export const GEMINI_ENDPOINT =
  "https://generativelanguage.googleapis.com/v1beta/models";

/** Tried in order; the next one is used if a model is unavailable. */
export const GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-flash-latest",
] as const;

/** How the JSON shape is requested (docs show more than one spelling). */
export type SchemaStyle = "responseJsonSchema" | "responseFormat" | "plainJson";
export const SCHEMA_STYLES: SchemaStyle[] = [
  "responseJsonSchema",
  "responseFormat",
  "plainJson",
];

/** Audio sent inline must keep the whole request under 20 MB (base64 +33%). */
export const MAX_AUDIO_BYTES = 14 * 1024 * 1024;

const RESULT_SCHEMA = {
  type: "object",
  properties: {
    language: {
      type: "string",
      description:
        "Language spoken in the audio, in English (e.g. English, Thai).",
    },
    segments: {
      type: "array",
      items: {
        type: "object",
        properties: {
          start: {
            type: "number",
            description:
              "Start time in seconds from the beginning of the audio.",
          },
          end: {
            type: "number",
            description: "End time in seconds from the beginning of the audio.",
          },
          original: {
            type: "string",
            description: "Exactly what is said, in the spoken language.",
          },
          burmese: {
            type: "string",
            description:
              "Natural spoken Burmese translation (Myanmar Unicode).",
          },
          speakerId: {
            type: "string",
            description:
              "Which person speaks: S1, S2, S3... The same person always keeps the same id.",
          },
          speaker: {
            type: "string",
            enum: ["adult_male", "adult_female", "child"],
            description:
              "The speaking voice, judged ONLY by how it sounds (pitch and tone): " +
              "adult_male (low, deep man's voice), adult_female (higher woman's voice), " +
              "child (young boy or girl).",
          },
        },
        required: [
          "start",
          "end",
          "original",
          "burmese",
          "speakerId",
          "speaker",
        ],
      },
    },
  },
  required: ["language", "segments"],
};

export const TRANSCRIBE_PROMPT = [
  "You are a professional subtitle translator for Burmese movie-recap videos.",
  "Listen to the whole audio and write subtitles for everything that is spoken.",
  "Split the speech into short lines of one sentence or phrase each (usually 2 to 7 seconds).",
  "For every line give: start and end time in SECONDS from the beginning of the audio",
  "(decimals allowed, e.g. 12.4), the original words exactly as spoken, and a translation",
  "into natural, everyday spoken Burmese written in Myanmar Unicode (never Zawgyi).",
  "The Burmese will be read aloud as a voice-over, so keep each line short enough to say",
  "within its time. Keep each Burmese line short (at most about 40 Myanmar letters, so it",
  "fits two subtitle lines); split longer sentences into separate lines with their own times.",
  "Keep names of people and places. Do not translate music or noises.",
  "For every line also say WHO speaks it. First tell the different people apart by their",
  "voices and give each one an id (S1, S2, S3...); the same person always keeps the same id.",
  'Then say what kind of voice that person has: "adult_female" for any grown woman or',
  'young woman (a higher, female voice), "adult_male" for any grown man (a lower, male voice),',
  '"child" only for a voice that sounds like a young child. Judge ONLY by the sound of the',
  "voice (pitch and tone), never by the words, the story or who is talked about.",
  "Listen carefully: do not label a woman's voice as male. A narrator is judged by their voice too.",
  "Lines must be in time order and must not overlap.",
  "If nobody speaks, return an empty segments list.",
  "Answer only with JSON in this shape:",
  '{"language": "English", "segments": [{"start": 0.0, "end": 2.5, "original": "...", "burmese": "...", "speakerId": "S1", "speaker": "adult_female"}]}',
].join(" ");

/** The JSON body for generateContent. */
export function buildTranscribeRequest(
  audioBase64: string,
  mimeType: string,
  style: SchemaStyle,
): Record<string, unknown> {
  const generationConfig: Record<string, unknown> = { temperature: 0.2 };
  if (style === "responseJsonSchema") {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseJsonSchema = RESULT_SCHEMA;
  } else if (style === "responseFormat") {
    generationConfig.responseFormat = {
      text: { mimeType: "APPLICATION_JSON", schema: RESULT_SCHEMA },
    };
  } else {
    generationConfig.responseMimeType = "application/json";
  }
  return {
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType, data: audioBase64 } },
          { text: TRANSCRIBE_PROMPT },
        ],
      },
    ],
    generationConfig,
  };
}

export type GeminiErrorKind =
  | "key"
  | "quota"
  | "model"
  | "schema"
  | "blocked"
  | "tooLong"
  | "network"
  | "bad"
  | "other";

export class GeminiError extends Error {
  /** What went wrong, so the caller knows whether to try something else. */
  readonly kind: GeminiErrorKind;
  readonly status: number;

  constructor(message: string, kind: GeminiErrorKind, status = 0) {
    super(message);
    this.name = "GeminiError";
    this.kind = kind;
    this.status = status;
  }
}

/** Turn an HTTP error from Gemini into a clear message and kind. */
export function classifyGeminiError(status: number, body: string): GeminiError {
  let message = body;
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } };
    message = parsed.error?.message ?? body;
  } catch {
    // not JSON
  }
  const text = message.toLowerCase();

  if (
    status === 401 ||
    status === 403 ||
    text.includes("api key not valid") ||
    text.includes("api_key_invalid")
  ) {
    return new GeminiError(
      "Your Gemini key was not accepted. Check it in AI DUB → Gemini key.",
      "key",
      status,
    );
  }
  if (
    status === 402 ||
    text.includes("prepay") ||
    text.includes("insufficient credit") ||
    text.includes("credits are depleted")
  ) {
    return new GeminiError(
      "Your Gemini credit is used up. Add more in Google AI Studio → Billing (e.g. MYR 20), then try again.",
      "quota",
      status,
    );
  }
  if (
    status === 429 ||
    text.includes("quota") ||
    text.includes("resource_exhausted")
  ) {
    return new GeminiError(
      "Gemini's limit is reached for now. Please wait a little and try again " +
        "(a daily limit resets at midnight US time, about 3-4 pm in Malaysia).",
      "quota",
      status,
    );
  }
  if (
    status === 404 ||
    (text.includes("model") &&
      (text.includes("not found") || text.includes("not supported")))
  ) {
    return new GeminiError(message, "model", status);
  }
  if (
    status === 400 &&
    (text.includes("unknown name") ||
      text.includes("invalid json payload") ||
      text.includes("schema") ||
      text.includes("responseformat") ||
      text.includes("response_format"))
  ) {
    return new GeminiError(message, "schema", status);
  }
  if (
    status === 413 ||
    text.includes("request payload size") ||
    text.includes("too large")
  ) {
    return new GeminiError(
      "This video's sound is too long to send at once.",
      "tooLong",
      status,
    );
  }
  return new GeminiError(
    `Gemini error (${status}): ${message.slice(0, 200)}`,
    "other",
    status,
  );
}

/** "1:02.5", "01:02", "62.5", 62.5 -> seconds (NaN if unreadable). */
export function parseTime(value: unknown): number {
  if (typeof value === "number") return value;
  if (typeof value !== "string") return NaN;
  const parts = value.trim().split(":").map(Number);
  if (parts.some((p) => !Number.isFinite(p))) return NaN;
  return parts.reduce((total, p) => total * 60 + p, 0);
}

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Read Gemini's answer into clean, ordered, non-overlapping lines inside
 * the audio's length. Throws GeminiError when the answer is unusable.
 */
export function parseTranscribeResponse(
  response: unknown,
  duration: number,
  makeId: (index: number) => string = (i) => `line-${i + 1}`,
): { language: string; segments: DubSegment[] } {
  const r = response as {
    candidates?: {
      content?: { parts?: { text?: string; thought?: boolean }[] };
      finishReason?: string;
    }[];
    promptFeedback?: { blockReason?: string };
  };
  if (r?.promptFeedback?.blockReason) {
    throw new GeminiError("Gemini refused this audio.", "blocked");
  }
  const candidate = r?.candidates?.[0];
  if (candidate?.finishReason === "MAX_TOKENS") {
    throw new GeminiError(
      "The video is too long for one answer. Try a shorter video.",
      "tooLong",
    );
  }
  const text = (candidate?.content?.parts ?? [])
    .filter((p) => !p.thought && typeof p.text === "string")
    .map((p) => p.text)
    .join("");
  if (!text.trim()) {
    throw new GeminiError(
      candidate?.finishReason && candidate.finishReason !== "STOP"
        ? `Gemini stopped without an answer (${candidate.finishReason}).`
        : "Gemini sent an empty answer.",
      candidate?.finishReason === "SAFETY" ? "blocked" : "bad",
    );
  }

  let data: { language?: unknown; segments?: unknown };
  try {
    // Plain-JSON mode sometimes wraps the JSON in ``` fences.
    data = JSON.parse(
      text.replace(/^\s*```(?:json)?\s*/i, "").replace(/\s*```\s*$/, ""),
    );
  } catch {
    throw new GeminiError(
      "Gemini's answer was not readable. Please try again.",
      "bad",
    );
  }

  const raw = Array.isArray(data.segments)
    ? data.segments
    : Array.isArray(data)
      ? (data as unknown[])
      : [];
  const cleaned = raw
    .map((item) => {
      const s = item as Record<string, unknown>;
      return {
        start: parseTime(s.start),
        end: parseTime(s.end),
        original: typeof s.original === "string" ? s.original.trim() : "",
        burmese: typeof s.burmese === "string" ? s.burmese.trim() : "",
        speaker: parseSpeaker(s.speaker),
        speakerId:
          typeof s.speakerId === "string" && s.speakerId.trim()
            ? s.speakerId.trim()
            : undefined,
      };
    })
    .filter((s) => Number.isFinite(s.start) && s.burmese.length > 0)
    .sort((a, b) => a.start - b.start);
  const voiced = smoothSpeakers(cleaned);

  const segments: DubSegment[] = [];
  voiced.forEach((s, i) => {
    const start = Math.max(0, Math.min(s.start, duration));
    const next = voiced[i + 1];
    let end = Number.isFinite(s.end) && s.end > start ? s.end : start + 2;
    if (next) end = Math.min(end, Math.max(start + 0.3, next.start));
    end = Math.min(end, duration);
    if (end - start < 0.3) return; // nothing left (e.g. past the end of the audio)
    segments.push({
      id: makeId(segments.length),
      start: round(start),
      end: round(end),
      original: s.original,
      text: s.burmese,
      ...(s.speaker ? { speaker: s.speaker } : {}),
    });
  });

  return {
    language:
      typeof data.language === "string" && data.language.trim()
        ? data.language.trim()
        : "Unknown",
    segments,
  };
}
