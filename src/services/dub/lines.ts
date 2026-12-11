/**
 * Editing Burmese lines and working out which voice pieces must be redone.
 * Pure (no React Native imports) so it runs in `npm test`.
 */

import type { DubSegment, DubTrack, DubVoiceLine } from "../../types/edit.ts";
import {
  endHoldSeconds,
  MAX_VOICE_SPEEDUP,
  MIN_VIDEO_SPEED,
} from "../timeline/stretch.ts";
import { voiceForLine } from "./geminiTts.ts";

/** Shortest line allowed (seconds). */
export const MIN_LINE_SECONDS = 0.3;

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Change one line's text and/or times. Times stay inside the video and the
 * line stays at least MIN_LINE_SECONDS long; lines are kept in time order.
 */
/** The 2nd subtitle after an edit (emptied = removed). */
function secondOf(
  s: DubSegment,
  patch: { second?: string },
): { second?: string } {
  if (patch.second === undefined) return { second: s.second };
  return { second: patch.second.trim() || undefined };
}

export function updateSegment(
  segments: DubSegment[],
  id: string,
  patch: Partial<
    Pick<
      DubSegment,
      | "text"
      | "second"
      | "start"
      | "end"
      | "speaker"
      | "speakerFixed"
      | "freeze"
    >
  >,
  duration: number,
): DubSegment[] {
  return segments
    .map((s) => {
      if (s.id !== id) return s;
      if ((patch.freeze ?? s.freeze ?? 0) > 0) {
        // A commentary: one frame long; only where and how long it freezes.
        const start = round(
          Math.max(0, Math.min(patch.start ?? s.start, duration - 0.05)),
        );
        return {
          ...s,
          text: patch.text !== undefined ? patch.text.trim() : s.text,
          ...secondOf(s, patch),
          start,
          end: round(start + 0.04),
          freeze: round(
            Math.min(8, Math.max(2, patch.freeze ?? s.freeze ?? 4)),
          ),
        };
      }
      let start = Math.max(
        0,
        Math.min(patch.start ?? s.start, duration - MIN_LINE_SECONDS),
      );
      let end = Math.min(duration, patch.end ?? s.end);
      if (end - start < MIN_LINE_SECONDS) {
        if (patch.start !== undefined && patch.end === undefined)
          start = end - MIN_LINE_SECONDS;
        else end = start + MIN_LINE_SECONDS;
      }
      return {
        ...s,
        text: patch.text !== undefined ? patch.text.trim() : s.text,
        ...secondOf(s, patch),
        speaker: patch.speaker ?? s.speaker,
        speakerFixed: patch.speakerFixed ?? s.speakerFixed,
        start: round(Math.max(0, start)),
        end: round(Math.min(duration, end)),
      };
    })
    .sort((a, b) => a.start - b.start);
}

export function removeSegment(
  segments: DubSegment[],
  id: string,
): DubSegment[] {
  return segments.filter((s) => s.id !== id);
}

/**
 * A new commentary at `at`: the video freezes there for `length` s while
 * the narrator says `text`. A line playing over that moment now ends there.
 */
export function addCommentary(
  segments: DubSegment[],
  at: number,
  text: string,
  length: number,
  id: string,
): DubSegment[] {
  const start = round(at);
  const cut = segments.map((s) =>
    !s.freeze && s.start < start && s.end > start
      ? { ...s, end: Math.max(round(s.start + MIN_LINE_SECONDS), start) }
      : s,
  );
  return [
    ...cut,
    {
      id,
      start,
      end: round(start + 0.04),
      original: "commentary",
      text: text.trim(),
      freeze: round(Math.min(8, Math.max(2, length))),
    },
  ].sort((a, b) => a.start - b.start);
}

/** Speaking speed used to guess a voice's length (characters per second). */
const CHARS_PER_SECOND = { burmese: 13, other: 15 };
const MYANMAR = /[က-႟ꩠ-ꩿ]/;

/** About how many seconds the voice of `text` lasts (a guess for hints). */
export function speakSeconds(text: string): number {
  const t = text.trim().replace(/\s+/g, " ");
  if (!t) return 0;
  const rate = MYANMAR.test(t)
    ? CHARS_PER_SECOND.burmese
    : CHARS_PER_SECOND.other;
  return Math.round((t.length / rate + 0.3) * 10) / 10;
}

/**
 * A spoken line far longer than its words need: Gemini most likely said it
 * twice (or added words). It is then asked once more.
 */
export function soundsRepeated(text: string, seconds: number): boolean {
  const expected = speakSeconds(text);
  if (expected <= 0) return false;
  return seconds > Math.max(expected * 1.5, expected + 2);
}

/**
 * Letters that belong in a line: Burmese, English/numbers/punctuation,
 * invisible joiners, typographic quotes/dashes and emoji.
 */
const ALLOWED_LETTER = /[ -~ က-႟ꧠ-꧿ꩠ-ꩿ​-‍‐-‧‰-›☀-➿️\s]/;

/**
 * Letters from another script that slipped into a Burmese line (Gemini
 * sometimes mixes in an Arabic or Chinese letter, e.g. "ခြေထرفကောင်"),
 * each listed once. Empty when the line is clean.
 */
export function strangeLetters(text: string): string[] {
  const found = new Set<string>();
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x1f000 && code <= 0x1faff) continue; // emoji
    if (!ALLOWED_LETTER.test(ch)) found.add(ch);
  }
  return [...found];
}

/** Length chosen by "Auto" for a typed line: its voice plus a little. */
export function autoLineSeconds(text: string): number {
  const s = speakSeconds(text);
  return Math.min(10, Math.max(2, Math.ceil((s + 0.4) * 2) / 2));
}

export type TypedFit =
  /** The voice fits in the line's time. */
  | { kind: "fits"; voice: number }
  /** Fits because that part of the video plays a little slower. */
  | { kind: "slows"; voice: number }
  /** At the end of the video: the last picture stays `hold` s. */
  | { kind: "holds"; voice: number; hold: number }
  /** Too long before the next line: later voices start late. */
  | { kind: "pushes"; voice: number; nextAt: number };

/**
 * Where a typed line goes and whether its voice fits (same rules as the
 * voice step: slow the video, then speed the voice up a little, then hold
 * the end of the video, or else the next line waits).
 */
export function typedLinePlan(
  segments: DubSegment[],
  at: number,
  text: string,
  length: number,
  duration: number,
): { start: number; end: number; fit: TypedFit } {
  const start = round(Math.max(0, Math.min(at, duration - MIN_LINE_SECONDS)));
  // A line starting right here counts as the next one (no gap left).
  const next = segments.find((s) => s.start > start - 0.001);
  const limit = Math.min(duration, next?.start ?? duration);
  const end = round(
    Math.max(start + MIN_LINE_SECONDS, Math.min(start + length, limit)),
  );
  const voice = speakSeconds(text);
  // The voice may use the time until the next line (as in planVoice).
  const slot = limit - start - 0.15;
  let fit: TypedFit;
  if (voice <= slot) fit = { kind: "fits", voice };
  else if (voice / MAX_VOICE_SPEEDUP <= slot / MIN_VIDEO_SPEED)
    fit = { kind: "slows", voice };
  else if (!next)
    fit = { kind: "holds", voice, hold: endHoldSeconds(voice, limit - start) };
  else fit = { kind: "pushes", voice, nextAt: next.start };
  return { start, end, fit };
}

/**
 * Where "✏️ Add Subtitle here" starts at the playhead `at`: never exactly on
 * another line's start (both would show at once): then after that line.
 */
export function typedStartAt(segments: DubSegment[], at: number): number {
  const hit = segments.find((s) => !s.freeze && Math.abs(s.start - at) < 0.05);
  return hit ? hit.end : at;
}

/**
 * ✏️ A typed subtitle from `start` to `end`. A line playing at that moment
 * now ends there (like a commentary); a line starting inside the new one
 * starts after it (if it stays long enough), so two never show at once.
 */
export function addTypedLine(
  segments: DubSegment[],
  start: number,
  end: number,
  text: string,
  id: string,
): DubSegment[] {
  const cut = segments.map((s) => {
    if (s.freeze) return s;
    if (s.start < start && s.end > start)
      return { ...s, end: Math.max(round(s.start + MIN_LINE_SECONDS), start) };
    if (
      s.start >= start - 0.001 &&
      s.start < end &&
      s.end - end >= MIN_LINE_SECONDS
    )
      return { ...s, start: round(end) };
    return s;
  });
  return [
    ...cut,
    {
      id,
      start: round(start),
      end: round(end),
      original: "",
      text: text.trim(),
      typed: true,
    },
  ].sort((a, b) => a.start - b.start);
}

/** New AI lines plus the lines the user typed (kept when translating again). */
export function keepTypedLines(
  fresh: DubSegment[],
  old: DubSegment[] | undefined,
): DubSegment[] {
  const typed = (old ?? []).filter((s) => s.typed);
  if (typed.length === 0) return fresh;
  return [...fresh, ...typed].sort((a, b) => a.start - b.start);
}

/** Delete a line but keep it in the track's "deleted" list (restorable). */
export function deleteLine<
  T extends { segments: DubSegment[]; deleted?: DubSegment[] },
>(track: T, id: string): T {
  const line = track.segments.find((s) => s.id === id);
  if (!line) return track;
  return {
    ...track,
    segments: removeSegment(track.segments, id),
    deleted: [...(track.deleted ?? []).filter((s) => s.id !== id), line],
  };
}

/** Put a deleted line back (in time order). */
export function restoreLine<
  T extends { segments: DubSegment[]; deleted?: DubSegment[] },
>(track: T, id: string): T {
  const line = track.deleted?.find((s) => s.id === id);
  if (!line) return track;
  return {
    ...track,
    segments: [...track.segments.filter((s) => s.id !== id), line].sort(
      (a, b) => a.start - b.start,
    ),
    deleted: (track.deleted ?? []).filter((s) => s.id !== id),
  };
}

/** What has to happen to the voice after the lines were edited. */
export interface VoiceChanges {
  /** New words (or no voice piece yet): need Gemini again. */
  respeak: string[];
  /** Same words, only moved: re-placed on the phone, no Gemini. */
  moved: string[];
  /** Voice pieces of deleted lines. */
  removed: string[];
}

/**
 * `voice`: the voice setting now (e.g. "Auto" or "Charon") and the name of
 * the voice the pieces were made with (for pieces that don't record it). A
 * line whose voice no longer matches (speaker changed in Auto, or a new
 * voice picked) is spoken again.
 */
export function voiceChanges(
  segments: DubSegment[],
  lines: Record<string, DubVoiceLine> | undefined,
  voice?: { setting: string; madeWith: string },
  /** Kept pieces of deleted lines: a restored line reuses its piece. */
  spare?: Record<string, DubVoiceLine>,
): VoiceChanges {
  const respeak: string[] = [];
  const moved: string[] = [];
  for (const s of segments) {
    const kept = lines?.[s.id];
    const fromSpare = !kept && spare?.[s.id];
    const line = kept ?? spare?.[s.id];
    if (fromSpare && line && line.text === s.text) {
      const wrong =
        !!voice &&
        (line.voice ?? voice.madeWith) !== voiceForLine(voice.setting, s);
      // Restored with its old voice: only placed again (no Gemini).
      (wrong ? respeak : moved).push(s.id);
      continue;
    }
    const wrongVoice =
      !!voice &&
      !!line &&
      (line.voice ?? voice.madeWith) !== voiceForLine(voice.setting, s);
    if (!line || line.text !== s.text || wrongVoice) respeak.push(s.id);
    else if (
      line.start !== s.start ||
      line.end !== s.end ||
      (line.freeze ?? 0) !== (s.freeze ?? 0)
    )
      moved.push(s.id);
  }
  const ids = new Set(segments.map((s) => s.id));
  const removed = Object.keys(lines ?? {}).filter((id) => !ids.has(id));
  return { respeak, moved, removed };
}

export function hasVoiceChanges(changes: VoiceChanges): boolean {
  return (
    changes.respeak.length + changes.moved.length + changes.removed.length > 0
  );
}

/** The line shown as a subtitle at this time (or null). */
export function lineAt(
  segments: DubSegment[],
  time: number,
): DubSegment | null {
  return segments.find((s) => time >= s.start && time < s.end) ?? null;
}

/**
 * The Burmese lines as plain text (for CapCut, captions...): in time order,
 * one line each, only those inside `range` (the exported part).
 */
export function subtitlesAsText(
  segments: DubSegment[],
  range?: { start: number; end: number },
): string {
  return [...segments]
    .filter((s) => !range || (s.end > range.start && s.start < range.end))
    .sort((a, b) => a.start - b.start)
    .map((s) => s.text.replace(/\s+/g, " ").trim())
    .filter((t) => t.length > 0)
    .join("\n");
}

/**
 * 🗣 Speak the story in its other language: each line's 2nd subtitle
 * becomes the spoken text (on top) and the old text the 2nd subtitle. Lines
 * without a 2nd language (typed ones) stay as they are. Nothing is sent to
 * Gemini here; the voice is made again afterwards.
 */
export function swapLanguages(dub: DubTrack): DubTrack {
  return {
    ...dub,
    storyLanguage: dub.storyLanguage === "english" ? undefined : "english",
    segments: dub.segments.map((s) =>
      s.second ? { ...s, text: s.second, second: s.text } : s,
    ),
  };
}

/** The story has its lines in both languages (it can switch voice). */
export function hasBothLanguages(dub: DubTrack | null | undefined): boolean {
  return dub?.segments.some((s) => Boolean(s.second)) ?? false;
}
