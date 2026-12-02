/**
 * "My defaults": text, images, video logos, music and the frame the user
 * saved once, added to every NEW video. Pure helpers (timing and turning
 * saved items back into layers) so they run in `npm test`; the files and
 * saving live in services/myDefaultsStore.ts.
 */

import type {
  AudioLayer,
  BackgroundSettings,
  BackgroundSource,
  EditConfig,
  FrameSettings,
  ImageLayer,
  TextLayer,
  VideoLayer,
} from "../../types/edit.ts";
import {
  audiosOf,
  clampAudio,
  clampImage,
  clampText,
  clampVideo,
  imagesOf,
  textsOf,
  videosOf,
} from "./layers.ts";

/**
 * When a saved item shows on a video of any length:
 * - "whole": from start to end (e.g. a logo);
 * - "start": `start` s from the beginning for `length` s (e.g. a title);
 * - "end": ends `fromEnd` s before the end, lasting `length` s (an outro).
 */
export type DefaultTiming =
  | { anchor: "whole" }
  | { anchor: "start"; start: number; length: number }
  | { anchor: "end"; fromEnd: number; length: number };

export interface MyDefaults {
  texts: (Omit<TextLayer, "id" | "number" | "start" | "end"> & {
    key: string;
    timing: DefaultTiming;
  })[];
  images: (Omit<ImageLayer, "id" | "number" | "start" | "end"> & {
    key: string;
    timing: DefaultTiming;
  })[];
  videos: (Omit<VideoLayer, "id" | "number" | "start" | "end"> & {
    key: string;
    timing: DefaultTiming;
  })[];
  audios: (Omit<AudioLayer, "id" | "number" | "start" | "end"> & {
    key: string;
    timing: DefaultTiming;
  })[];
  frame: FrameSettings | null;
  /**
   * Background for new videos (missing on older saves). Its own file (video
   * or image) is kept under `key`; on a new video it shows the whole time.
   */
  background?: SavedBackground | null;
}

export type SavedBackground = Omit<BackgroundSettings, "source"> & {
  source: (Omit<BackgroundSource, "start" | "end"> & { key?: string }) | null;
};

/** A background as saved for new videos (times dropped). */
export function saveableBackground(
  bg: BackgroundSettings,
  key?: string,
  uri?: string,
): SavedBackground {
  const { source, ...rest } = bg;
  if (!source) return { ...rest, source: null };
  const { start: _s, end: _e, ...src } = source;
  return {
    ...rest,
    source: src.kind === "default" ? src : { ...src, key, uri: uri ?? src.uri },
  };
}

export const EMPTY_DEFAULTS: MyDefaults = {
  texts: [],
  images: [],
  videos: [],
  audios: [],
  frame: null,
  background: null,
};

const EDGE = 0.5;
const round = (v: number) => Math.round(v * 1000) / 1000;

/** How an item's time on THIS video should carry over to other videos. */
export function timingOf(
  start: number,
  end: number,
  duration: number,
): DefaultTiming {
  if (start <= EDGE && end >= duration - EDGE) return { anchor: "whole" };
  const length = round(end - start);
  // Nearer the end than the start: keep it at the end (an outro).
  if (end >= duration - EDGE || start > duration - end)
    return {
      anchor: "end",
      fromEnd: round(Math.max(0, duration - end)),
      length,
    };
  return { anchor: "start", start: round(start), length };
}

/**
 * Only ONE saved item of each kind (text, image, video logo, music): the
 * newest one wins, like the frame. Older saves (from before this rule)
 * are dropped; `dropped` lists their files so they can be deleted.
 */
export function onePerKind(defaults: MyDefaults): {
  defaults: MyDefaults;
  dropped: string[];
} {
  const dropped: string[] = [];
  const last = <T extends object>(list: T[]): T[] => {
    for (const item of list.slice(0, -1)) {
      const uri = (item as { uri?: string }).uri;
      if (uri) dropped.push(uri);
    }
    return list.slice(-1);
  };
  return {
    defaults: {
      ...defaults,
      texts: last(defaults.texts),
      images: last(defaults.images),
      videos: last(defaults.videos),
      audios: last(defaults.audios),
    },
    dropped,
  };
}

/** Its times on a video of `duration` seconds. */
export function placeTiming(
  timing: DefaultTiming,
  duration: number,
): { start: number; end: number } {
  if (timing.anchor === "whole") return { start: 0, end: duration };
  if (timing.anchor === "start") {
    const start = Math.min(timing.start, Math.max(0, duration - 0.5));
    return { start, end: Math.min(duration, start + timing.length) };
  }
  const end = Math.max(0.5, duration - timing.fromEnd);
  return { start: Math.max(0, end - timing.length), end };
}

/**
 * Add the saved items to a new video's edit (each file already copied to
 * the project: `fileFor(key)` gives the project copy's URI, or null to
 * leave that item out).
 */
export function applyMyDefaults(
  config: EditConfig,
  defaults: MyDefaults,
  fileFor: (key: string) => string | null,
  now: Date = new Date(),
): EditConfig {
  const d = config.sourceDuration;
  const stamp = now.getTime().toString(36);
  let n = 0;
  const id = (kind: string) => `${kind}-${stamp}-d${++n}`;
  const nextNumber = (items: { number: number }[]) =>
    Math.max(0, ...items.map((i) => i.number)) + 1;

  const texts = [...textsOf(config)];
  for (const { key: _key, timing, ...t } of defaults.texts) {
    texts.push(
      clampText(
        {
          ...t,
          id: id("text"),
          number: nextNumber(texts),
          ...placeTiming(timing, d),
        },
        d,
      ),
    );
  }
  const images = [...imagesOf(config)];
  for (const { key, timing, ...i } of defaults.images) {
    const uri = fileFor(key);
    if (!uri) continue;
    images.push(
      clampImage(
        {
          ...i,
          uri,
          id: id("image"),
          number: nextNumber(images),
          ...placeTiming(timing, d),
        },
        d,
      ),
    );
  }
  const videos = [...videosOf(config)];
  for (const { key, timing, ...v } of defaults.videos) {
    const uri = fileFor(key);
    if (!uri) continue;
    videos.push(
      clampVideo(
        {
          ...v,
          uri,
          id: id("video"),
          number: nextNumber(videos),
          ...placeTiming(timing, d),
        },
        d,
      ),
    );
  }
  const audios = [...audiosOf(config)];
  for (const { key, timing, ...a } of defaults.audios) {
    const uri = fileFor(key);
    if (!uri) continue;
    audios.push(
      clampAudio(
        {
          ...a,
          uri,
          id: id("audio"),
          number: nextNumber(audios),
          ...placeTiming(timing, d),
        },
        d,
      ),
    );
  }
  // The saved background replaces the built-in one (its file must exist).
  let background = config.background;
  const saved = defaults.background;
  if (saved) {
    const { source, ...rest } = saved;
    const uri =
      source && source.kind !== "default"
        ? source.key
          ? fileFor(source.key)
          : null
        : "";
    if (!source) background = { ...rest, source: null };
    else if (uri !== null) {
      const { key: _key, ...src } = source;
      background = { ...rest, source: { ...src, uri, start: 0, end: d } };
    }
  }
  return {
    ...config,
    custom: { ...config.custom, texts, images, videos, audios },
    frame: defaults.frame ?? config.frame ?? null,
    background,
    updatedAt: now.toISOString(),
  };
}
