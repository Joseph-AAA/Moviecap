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
    Pick<
      DubSegment,
      "text" | "start" | "end" | "speaker" | "speakerFixed" | "freeze"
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
