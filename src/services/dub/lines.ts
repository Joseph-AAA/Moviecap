/**
 * Editing Burmese lines and working out which voice pieces must be redone.
 * Pure (no React Native imports) so it runs in `npm test`.
 */

import type { DubSegment, DubVoiceLine } from "../../types/edit.ts";
import { voiceForLine } from "./geminiTts.ts";

/** Shortest line allowed (seconds). */
export const MIN_LINE_SECONDS = 0.3;

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * Change one line's text and/or times. Times stay inside the video and the
 * line stays at least MIN_LINE_SECONDS long; lines are kept in time order.
 */
export function updateSegment(
  segments: DubSegment[],
  id: string,
  patch: Partial<
    Pick<DubSegment, "text" | "start" | "end" | "speaker" | "speakerFixed">
  >,
  duration: number,
): DubSegment[] {
  return segments
    .map((s) => {
      if (s.id !== id) return s;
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
): VoiceChanges {
  const respeak: string[] = [];
  const moved: string[] = [];
  for (const s of segments) {
    const line = lines?.[s.id];
    const wrongVoice =
      !!voice &&
      !!line &&
      (line.voice ?? voice.madeWith) !== voiceForLine(voice.setting, s);
    if (!line || line.text !== s.text || wrongVoice) respeak.push(s.id);
    else if (line.start !== s.start || line.end !== s.end) moved.push(s.id);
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
