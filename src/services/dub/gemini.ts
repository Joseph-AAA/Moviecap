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

/** What AI Dub writes: the actors' lines translated, or a recap narration. */
export type DubStyle = "dialogue" | "recap";

export interface RecapOptions {
  /** "short": a summary with fewer lines; "detailed": follows the scenes closely. */
  length: "short" | "detailed";
  /** Extra wishes for the tone, e.g. "funny", "dramatic suspense". */
  tone?: string;
  /** Language of the story, voice and subtitles (missing = Burmese). */
  language?: StoryLanguage;
}

/** The language a suggested story is told in. */
export type StoryLanguage = "burmese" | "english";

/** The JSON shape of a recap; the narration is under `burmese` or `english`. */
export function recapSchema(language: StoryLanguage = "burmese") {
  const key = language;
  const other: StoryLanguage = language === "english" ? "burmese" : "english";
  return {
    type: "object",
    properties: {
      language: {
        type: "string",
        description: "Language spoken in the video, in English (e.g. Chinese).",
      },
      segments: {
        type: "array",
        items: {
          type: "object",
          properties: {
            start: {
              type: "number",
              description:
                "Start (seconds) of the scene this narration line talks about.",
            },
            end: {
              type: "number",
              description: "End (seconds) of that scene.",
            },
            scene: {
              type: "string",
              description: "In English, a few words: what is on screen then.",
            },
            [key]: {
              type: "string",
              description:
                language === "english"
                  ? "The narration line in natural spoken English."
                  : "The narration line in natural spoken Burmese (Myanmar Unicode).",
            },
            [other]: {
              type: "string",
              description:
                other === "english"
                  ? "The same narration line translated into natural English (a second subtitle)."
                  : "The same narration line translated into natural spoken Burmese (Myanmar Unicode; a second subtitle).",
            },
            freeze: {
              type: "number",
              description:
                "0 for a normal line. For a commentary moment: how many seconds (3-6) the video freezes while this line is said; start = the exact moment.",
            },
          },
          required: ["start", "end", "scene", key, other],
        },
      },
      skip: {
        type: "array",
        description:
          "Stretches where the picture shows ONLY a logo, channel name, title card, advert or end screen. Empty if there are none.",
        items: {
          type: "object",
          properties: {
            start: { type: "number", description: "Start in seconds." },
            end: { type: "number", description: "End in seconds." },
          },
          required: ["start", "end"],
        },
      },
    },
    required: ["language", "segments", "skip"],
  };
}

/**
 * The words for a recap narration: Gemini watches AND listens to the video
 * and writes a story-style narration (Burmese, or English if chosen), timed
 * to the scenes.
 */
export function recapPrompt(options: RecapOptions, duration: number): string {
  const minutes = Math.max(0.2, duration / 60);
  const en = options.language === "english";
  // Burmese is spoken at about 12-13 letters a second, English at about 15.
  // Detailed: the narrator talks almost all the time (~90%), like recap
  // channels; short: a calmer summary with pauses.
  const lines =
    options.length === "short"
      ? Math.max(3, Math.round(minutes * 10))
      : Math.max(5, Math.round(minutes * 18));
  const key = en ? "english" : "burmese";
  const other = en ? "burmese" : "english";
  return [
    en
      ? "You are the narrator of a popular English movie-recap channel."
      : "You are the narrator of a popular Burmese movie-recap channel.",
    "Watch AND listen to this whole video and write a recap narration in natural,",
    en
      ? "everyday spoken English, told like a story in"
      : "everyday spoken Burmese (Myanmar Unicode, never Zawgyi), told like a story in",
    "the third person: who the characters are, what happens, why it matters, with",
    "short explanations and a little commentary that keep viewers curious.",
    en
      ? "Do NOT repeat or translate the dialogue line by line, even if the video is in English; tell the story in your own words."
      : "Do NOT translate the dialogue line by line; tell the story in your own words.",
    "Each narration line belongs to the scene it talks about: give the start and end",
    "time (seconds) of that scene, so the narration matches what is on screen.",
    `Write about ${lines} lines in time order, from the beginning to the end of the video,`,
    "without overlapping times and without gaps: each line's time runs until the next",
    "line starts, so the narration covers the whole video.",
    options.length === "short"
      ? en
        ? "Keep a calm pace: each line fills about two thirds of its time (English is spoken at about 15 letters a second)."
        : "Keep a calm pace: each line fills about two thirds of its time (Burmese is spoken at about 12 letters a second)."
      : en
        ? "Talk almost continuously like a recap narrator: each line fills nearly all of its time (English is spoken at about 15 letters a second, so a 4-second scene gets about 55 letters)."
        : "Talk almost continuously like a recap narrator: each line fills nearly all of its time (Burmese is spoken at about 12 letters a second, so a 4-second scene gets about 45 letters).",
    en
      ? "Never more than about 80 letters in one line; split longer thoughts into more lines."
      : "Never more than about 55 Myanmar letters in one line; split longer thoughts into more lines.",
    "End with one closing line (e.g. what happens next or a question to the viewer).",
    `Also add about ${Math.max(1, Math.round(minutes * 1.5))} COMMENTARY moments at the most important`,
    "points (a reveal, a key look or object): the video freezes there while the narrator",
    "adds a short comment, explanation or question to the viewer. For those lines set",
    '"freeze" to 3-6 (seconds) and "start" to the exact moment; for all other lines "freeze" is 0.',
    "A commentary is EXTRA: it takes no time of the video. After the freeze the video goes on",
    "from the same moment, so also write a normal line (freeze 0) with the same start that",
    "tells the scene that follows, until the next line.",
    "Keep the names of people and places in the story.",
    "The video may carry the name, logo, watermark, website or social account of the channel",
    "that uploaded it, or ask to like, subscribe or follow. That is NOT part of the story:",
    "never mention, read out or describe any of it, and write no lines about it.",
    'In "skip", list the start and end (seconds) of every stretch where the picture shows ONLY',
    "such a logo, channel name, title card, advert or end screen and nothing of the story,",
    "and write no lines for those stretches. A small logo in a corner of a normal scene does",
    'not count. If there are none, "skip" is [].',
    options.tone?.trim()
      ? `Tone wished by the creator: ${options.tone.trim()}.`
      : "",
    "For each line also give, in English, a few words about what is on screen.",
    en
      ? 'Also give each line translated into natural, everyday spoken Burmese (Myanmar Unicode, never Zawgyi) in "burmese", for a second subtitle; it is not spoken.'
      : 'Also give each line translated into natural English in "english", for a second subtitle; it is not spoken.',
    "Answer only with JSON in this shape:",
    `{"language": "Chinese", "segments": [{"start": 0.0, "end": 4.0, "scene": "...", "${key}": "...", "${other}": "..."}], "skip": []}`,
  ]
    .filter(Boolean)
    .join(" ");
}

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
  /** Recap narration instead of translating the dialogue. */
  recap?: { prompt: string; language?: StoryLanguage },
): Record<string, unknown> {
  const schema = recap ? recapSchema(recap.language) : RESULT_SCHEMA;
  const prompt = recap ? recap.prompt : TRANSCRIBE_PROMPT;
  const generationConfig: Record<string, unknown> = {
    temperature: recap ? 0.6 : 0.2,
  };
  if (style === "responseJsonSchema") {
    generationConfig.responseMimeType = "application/json";
    generationConfig.responseJsonSchema = schema;
  } else if (style === "responseFormat") {
    generationConfig.responseFormat = {
      text: { mimeType: "APPLICATION_JSON", schema },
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
          { text: prompt },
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

/** Shorter "only a logo" stretches aren't worth a cut. */
const MIN_SKIP = 0.5;
/** More than this much of the video can't be only logos: not believed. */
const MAX_SKIP_SHARE = 0.4;

/** The stretches that show only a logo / channel name, clean and in order. */
export function parseSkip(
  value: unknown,
  duration: number,
): { start: number; end: number }[] {
  if (!Array.isArray(value)) return [];
  const ranges = value
    .map((item) => {
      const r = (item ?? {}) as Record<string, unknown>;
      return {
        start: round(Math.max(0, parseTime(r.start))),
        end: round(Math.min(duration, parseTime(r.end))),
      };
    })
    .filter((r) => r.end - r.start >= MIN_SKIP)
    .sort((a, b) => a.start - b.start);
  const merged: { start: number; end: number }[] = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end + MIN_SKIP)
      last.end = Math.max(last.end, r.end);
    else merged.push(r);
  }
  const total = merged.reduce((n, r) => n + r.end - r.start, 0);
  return total > duration * MAX_SKIP_SHARE ? [] : merged;
}

/** A commentary with more silent video (s) after it becomes a normal line. */
const MAX_SILENT_AFTER_FREEZE = 2;
/** Such a line lasts this long at most (s). */
const MAX_SCENE_LINE = 8;

/**
 * Read Gemini's answer into clean, ordered, non-overlapping lines inside
 * the audio's length. Throws GeminiError when the answer is unusable.
 */
export function parseTranscribeResponse(
  response: unknown,
  duration: number,
  makeId: (index: number) => string = (i) => `line-${i + 1}`,
  /** A story: which language is spoken (the other one is the 2nd subtitle). */
  storyLanguage?: StoryLanguage,
): {
  language: string;
  segments: DubSegment[];
  skip: { start: number; end: number }[];
} {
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

  let data: { language?: unknown; segments?: unknown; skip?: unknown };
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
      const say = (v: unknown) => (typeof v === "string" ? v.trim() : "");
      const [main, other] =
        storyLanguage === "english"
          ? [say(s.english) || say(s.burmese), say(s.burmese)]
          : [say(s.burmese) || say(s.english), say(s.english)];
      return {
        start: parseTime(s.start),
        end: parseTime(s.end),
        // Recap narration: "scene" (what is on screen) in place of the words heard.
        original:
          typeof s.original === "string"
            ? s.original.trim()
            : typeof s.scene === "string"
              ? s.scene.trim()
              : "",
        // The line to show and speak (an English story has it in "english").
        burmese: main,
        // The same line in the other language (a story's 2nd subtitle).
        second: storyLanguage && other && other !== main ? other : "",
        speaker: parseSpeaker(s.speaker),
        freeze:
          typeof s.freeze === "number" && s.freeze > 0
            ? Math.min(8, Math.max(2, s.freeze))
            : 0,
        speakerId:
          typeof s.speakerId === "string" && s.speakerId.trim()
            ? s.speakerId.trim()
            : undefined,
      };
    })
    .filter((s) => Number.isFinite(s.start) && s.burmese.length > 0)
    // (At the same moment: first the freeze, then the scene goes on.)
    .sort((a, b) => a.start - b.start || b.freeze - a.freeze);
  const skip = parseSkip(data.skip, duration);
  const voiced = smoothSpeakers(cleaned);

  const segments: DubSegment[] = [];
  voiced.forEach((s, i) => {
    let start = Math.max(0, Math.min(s.start, duration));
    // At the moment of a freeze: after it (not two voices at once).
    const before = segments[segments.length - 1];
    if (before?.freeze) start = Math.max(start, before.end);
    const next = voiced[i + 1];
    let end = Number.isFinite(s.end) && s.end > start ? s.end : start + 2;
    if (next) end = Math.min(end, Math.max(start + 0.3, next.start));
    end = Math.min(end, duration);
    // Until when nobody else speaks (or a logo scene begins).
    const free = Math.min(
      next?.start ?? duration,
      duration,
      ...skip.filter((r) => r.end > start).map((r) => r.start),
    );
    if (s.freeze > 0 && free - start > MAX_SILENT_AFTER_FREEZE) {
      // Gemini made the only line of a whole scene a commentary: after the
      // freeze that scene had no voice and no subtitle. A normal line then.
      end = Math.min(free, start + MAX_SCENE_LINE);
    } else if (s.freeze > 0) {
      // A commentary: the video freezes at `start` while it is said.
      segments.push({
        id: makeId(segments.length),
        start: round(start),
        end: round(start + 0.04),
        original: s.original,
        text: s.burmese,
        ...(s.second ? { second: s.second } : {}),
        freeze: round(s.freeze),
      });
      return;
    }
    if (end - start < 0.3) return; // nothing left (e.g. past the end of the audio)
    segments.push({
      id: makeId(segments.length),
      start: round(start),
      end: round(end),
      original: s.original,
      text: s.burmese,
      ...(s.second ? { second: s.second } : {}),
      ...(s.speaker ? { speaker: s.speaker } : {}),
    });
  });

  return {
    language:
      typeof data.language === "string" && data.language.trim()
        ? data.language.trim()
        : "Unknown",
    segments,
    skip,
  };
}
