/**
 * ➕ Join to end of main video: how the edit changes once the new main file
 * (main video + the clip after it) is written. Everything already made keeps
 * its time (the video only gets longer at the end):
 * - the main video becomes the new file and length;
 * - the video layer that was joined is removed (it is part of the video now);
 * - the clip becomes its own split part at the end (it can be moved later);
 * - text and logos that lasted until the old end now last until the new end;
 *   blur regions, music, subtitles and the voice stay where they are.
 * Pure (no React Native imports) so it runs in `npm test`.
 */
import type { EditConfig, VideoPart } from "../../types/edit.ts";

const round = (v: number) => Math.round(v * 1000) / 1000;
/** "Until the end" (a layer ending this close to the old end). */
const END_SLACK = 0.05;

export function joinClipAtEnd(
  config: EditConfig,
  join: {
    /** The new main video file and its length (seconds). */
    uri: string;
    duration: number;
    /** The video layer that was joined (removed). */
    layerId: string;
    /** Id for the new split part. */
    partId: string;
  },
): EditConfig {
  const oldEnd = config.sourceDuration;
  const newEnd = round(Math.max(oldEnd, join.duration));
  const untilEnd = <T extends { end: number }>(items: T[] | undefined) =>
    items?.map((item) =>
      item.end >= oldEnd - END_SLACK ? { ...item, end: newEnd } : item,
    );

  const before: VideoPart[] =
    config.parts && config.parts.length > 0
      ? config.parts
      : [{ id: `${join.partId}-main`, start: 0, end: oldEnd }];
  const parts: VideoPart[] = [
    ...before,
    { id: join.partId, start: round(oldEnd), end: newEnd },
  ];

  return {
    ...config,
    sourceUri: join.uri,
    sourceDuration: newEnd,
    parts,
    custom: {
      ...config.custom,
      texts: untilEnd(config.custom.texts),
      images: untilEnd(config.custom.images),
      videos: untilEnd(
        config.custom.videos?.filter((v) => v.id !== join.layerId),
      ),
    },
  };
}
