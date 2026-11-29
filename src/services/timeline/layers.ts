/**
 * Layers on the video: text (and later images, videos, audio), plus the
 * LAYERS timeline that shows every layer (blurs too) as a coloured bar.
 * Pure (type-only imports) so it runs in `npm test`.
 */

import type {
  AudioLayer,
  EditConfig,
  ImageLayer,
  TextLayer,
  VideoLayer,
} from "../../types/edit.ts";

export const MIN_LAYER_SECONDS = 0.5;
/** Text box width limits (fractions of the picture width). */
export const MIN_TEXT_WIDTH = 0.12;
/** Font size limits (fractions of the picture width). */
export const MIN_TEXT_SIZE = 0.025;
export const MAX_TEXT_SIZE = 0.2;

/** Colours offered for text and its background box. */
export const TEXT_COLORS = [
  "#FFFFFF",
  "#FFD60A",
  "#FF3B30",
  "#34C759",
  "#0A84FF",
  "#FF9F0A",
  "#BF5AF2",
  "#000000",
];

/** Bar colour of each layer kind on the LAYERS timeline. */
export const LAYER_COLORS = {
  blur: "#F87171",
  text: "#60A5FA",
  image: "#4ADE80",
  audio: "#FB923C",
  video: "#C084FC",
} as const;

/** Image width limits (fractions of the picture width). */
export const MIN_IMAGE_WIDTH = 0.05;

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
const round = (v: number, digits = 4) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

export const textName = (t: Pick<TextLayer, "number">) => `Text ${t.number}`;

export const textsOf = (config: EditConfig): TextLayer[] =>
  config.custom.texts ?? [];

/** Keep a text inside the picture, its time inside the video. */
export function clampText(t: TextLayer, duration: number): TextLayer {
  const width = round(clamp(t.width, MIN_TEXT_WIDTH, 1));
  const start = clamp(t.start, 0, Math.max(0, duration - MIN_LAYER_SECONDS));
  return {
    ...t,
    width,
    size: round(clamp(t.size, MIN_TEXT_SIZE, MAX_TEXT_SIZE)),
    x: round(clamp(t.x, 0, 1 - width)),
    // The height depends on the text; keep at least the top line on the picture.
    y: round(clamp(t.y, 0, 0.97)),
    start: round(start, 3),
    end: round(clamp(t.end, start + MIN_LAYER_SECONDS, duration), 3),
    background: {
      ...t.background,
      opacity: round(clamp(t.background.opacity, 0, 1), 2),
    },
  };
}

/**
 * "Add text": centred near the top, 3 seconds from the playhead (or to the
 * end), bold white Noto Sans Myanmar with a soft dark box.
 */
export function addText(
  config: EditConfig,
  at: number,
  now: Date = new Date(),
): { config: EditConfig; id: string } {
  const texts = textsOf(config);
  const number = Math.max(0, ...texts.map((t) => t.number)) + 1;
  const id = `text-${now.getTime().toString(36)}-${number}`;
  const duration = config.sourceDuration;
  const start = clamp(at, 0, Math.max(0, duration - MIN_LAYER_SECONDS));
  const layer = clampText(
    {
      id,
      number,
      start,
      end: Math.min(duration, start + 3),
      x: 0.15,
      y: 0.12,
      width: 0.7,
      size: 0.08,
      text: "Text",
      font: "noto",
      weight: "bold",
      color: "#FFFFFF",
      background: { on: true, color: "#000000", opacity: 0.55 },
    },
    duration,
  );
  return {
    id,
    config: {
      ...config,
      custom: { ...config.custom, texts: [...texts, layer] },
      updatedAt: now.toISOString(),
    },
  };
}

export function updateText(
  config: EditConfig,
  id: string,
  patch: Partial<Omit<TextLayer, "id" | "number">>,
  now: Date = new Date(),
): EditConfig {
  return {
    ...config,
    custom: {
      ...config.custom,
      texts: textsOf(config).map((t) =>
        t.id === id ? clampText({ ...t, ...patch }, config.sourceDuration) : t,
      ),
    },
    updatedAt: now.toISOString(),
  };
}

export function deleteText(
  config: EditConfig,
  id: string,
  now: Date = new Date(),
): EditConfig {
  return {
    ...config,
    custom: {
      ...config.custom,
      texts: textsOf(config).filter((t) => t.id !== id),
    },
    updatedAt: now.toISOString(),
  };
}

/** One bar on the LAYERS timeline. */
export interface LayerBar {
  id: string;
  kind: keyof typeof LAYER_COLORS;
  label: string;
  start: number;
  end: number;
}

/**
 * Lane packing: each bar goes into the first row where it doesn't overlap
 * another bar in time. Returns id -> row (0 = top) and the row count.
 */
export function packLanes(bars: Pick<LayerBar, "id" | "start" | "end">[]): {
  lanes: Record<string, number>;
  rows: number;
} {
  const laneEnds: number[] = [];
  const lanes: Record<string, number> = {};
  for (const bar of [...bars].sort((a, b) => a.start - b.start)) {
    let lane = laneEnds.findIndex((end) => end <= bar.start + 1e-6);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(bar.end);
    } else {
      laneEnds[lane] = bar.end;
    }
    lanes[bar.id] = lane;
  }
  return { lanes, rows: laneEnds.length };
}

// ---------------------------------------------------------------------------
// Images

export const imageName = (i: Pick<ImageLayer, "number">) => `Image ${i.number}`;

export const imagesOf = (config: EditConfig): ImageLayer[] =>
  config.custom.images ?? [];

export function clampImage(i: ImageLayer, duration: number): ImageLayer {
  const width = round(clamp(i.width, MIN_IMAGE_WIDTH, 1));
  const start = clamp(i.start, 0, Math.max(0, duration - MIN_LAYER_SECONDS));
  return {
    ...i,
    width,
    x: round(clamp(i.x, 0, 1 - width)),
    y: round(clamp(i.y, 0, 0.97)),
    start: round(start, 3),
    end: round(clamp(i.end, start + MIN_LAYER_SECONDS, duration), 3),
    opacity: round(clamp(i.opacity, 0.05, 1), 2),
  };
}

/**
 * "Add image": in the top-right corner, a quarter of the picture wide,
 * from the playhead to the end of the video (handy for a logo).
 */
export function addImage(
  config: EditConfig,
  at: number,
  file: { uri: string; width: number; height: number },
  now: Date = new Date(),
): { config: EditConfig; id: string } {
  const images = imagesOf(config);
  const number = Math.max(0, ...images.map((i) => i.number)) + 1;
  const id = `image-${now.getTime().toString(36)}-${number}`;
  const duration = config.sourceDuration;
  const layer = clampImage(
    {
      id,
      number,
      start: at,
      end: duration,
      x: 0.7,
      y: 0.08,
      width: 0.25,
      aspect: file.width > 0 ? file.height / file.width : 1,
      uri: file.uri,
      opacity: 1,
    },
    duration,
  );
  return {
    id,
    config: {
      ...config,
      custom: { ...config.custom, images: [...images, layer] },
      updatedAt: now.toISOString(),
    },
  };
}

export function updateImage(
  config: EditConfig,
  id: string,
  patch: Partial<Omit<ImageLayer, "id" | "number">>,
  now: Date = new Date(),
): EditConfig {
  return {
    ...config,
    custom: {
      ...config.custom,
      images: imagesOf(config).map((i) =>
        i.id === id ? clampImage({ ...i, ...patch }, config.sourceDuration) : i,
      ),
    },
    updatedAt: now.toISOString(),
  };
}

export function deleteImage(
  config: EditConfig,
  id: string,
  now: Date = new Date(),
): EditConfig {
  return {
    ...config,
    custom: {
      ...config.custom,
      images: imagesOf(config).filter((i) => i.id !== id),
    },
    updatedAt: now.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Audio

export const audioName = (a: Pick<AudioLayer, "number">) => `Audio ${a.number}`;

export const audiosOf = (config: EditConfig): AudioLayer[] =>
  config.custom.audios ?? [];

/** Never longer than what is left of the file after `offset`. */
export function clampAudio(a: AudioLayer, duration: number): AudioLayer {
  const offset = clamp(
    a.offset,
    0,
    Math.max(0, a.fileDuration - MIN_LAYER_SECONDS),
  );
  const start = clamp(a.start, 0, Math.max(0, duration - MIN_LAYER_SECONDS));
  const longest = a.fileDuration - offset;
  return {
    ...a,
    offset: round(offset, 3),
    start: round(start, 3),
    end: round(
      clamp(
        a.end,
        start + MIN_LAYER_SECONDS,
        Math.min(duration, start + longest),
      ),
      3,
    ),
    volume: round(clamp(a.volume, 0, 1), 2),
  };
}

/** "Add audio": from the playhead, as long as the file (or to the end). */
export function addAudio(
  config: EditConfig,
  at: number,
  file: { uri: string; duration: number; name: string },
  now: Date = new Date(),
): { config: EditConfig; id: string } {
  const audios = audiosOf(config);
  const number = Math.max(0, ...audios.map((a) => a.number)) + 1;
  const id = `audio-${now.getTime().toString(36)}-${number}`;
  const layer = clampAudio(
    {
      id,
      number,
      name: file.name,
      uri: file.uri,
      fileDuration: Math.max(MIN_LAYER_SECONDS, file.duration),
      offset: 0,
      start: at,
      end: at + file.duration,
      volume: 0.8,
    },
    config.sourceDuration,
  );
  return {
    id,
    config: {
      ...config,
      custom: { ...config.custom, audios: [...audios, layer] },
      updatedAt: now.toISOString(),
    },
  };
}

export function updateAudio(
  config: EditConfig,
  id: string,
  patch: Partial<Omit<AudioLayer, "id" | "number">>,
  now: Date = new Date(),
): EditConfig {
  return {
    ...config,
    custom: {
      ...config.custom,
      audios: audiosOf(config).map((a) =>
        a.id === id ? clampAudio({ ...a, ...patch }, config.sourceDuration) : a,
      ),
    },
    updatedAt: now.toISOString(),
  };
}

export function deleteAudio(
  config: EditConfig,
  id: string,
  now: Date = new Date(),
): EditConfig {
  return {
    ...config,
    custom: {
      ...config.custom,
      audios: audiosOf(config).filter((a) => a.id !== id),
    },
    updatedAt: now.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Video on video

export const videoName = (v: Pick<VideoLayer, "number">) => `Video ${v.number}`;

export const videosOf = (config: EditConfig): VideoLayer[] =>
  config.custom.videos ?? [];

export function clampVideo(v: VideoLayer, duration: number): VideoLayer {
  const width = round(clamp(v.width, MIN_IMAGE_WIDTH, 1));
  const offset = clamp(
    v.offset,
    0,
    Math.max(0, v.fileDuration - MIN_LAYER_SECONDS),
  );
  const start = clamp(v.start, 0, Math.max(0, duration - MIN_LAYER_SECONDS));
  const longest = v.fileDuration - offset;
  return {
    ...v,
    width,
    x: round(clamp(v.x, 0, 1 - width)),
    y: round(clamp(v.y, 0, 0.97)),
    offset: round(offset, 3),
    start: round(start, 3),
    end: round(
      clamp(
        v.end,
        start + MIN_LAYER_SECONDS,
        Math.min(duration, start + longest),
      ),
      3,
    ),
    volume: round(clamp(v.volume, 0, 1), 2),
  };
}

/** "Add video": a small window at the top-left, from the playhead, muted. */
export function addVideo(
  config: EditConfig,
  at: number,
  file: {
    uri: string;
    duration: number;
    width: number;
    height: number;
    hasAudio: boolean;
    name: string;
  },
  now: Date = new Date(),
): { config: EditConfig; id: string } {
  const videos = videosOf(config);
  const number = Math.max(0, ...videos.map((v) => v.number)) + 1;
  const id = `video-${now.getTime().toString(36)}-${number}`;
  const layer = clampVideo(
    {
      id,
      number,
      name: file.name,
      uri: file.uri,
      fileDuration: Math.max(MIN_LAYER_SECONDS, file.duration),
      offset: 0,
      start: at,
      end: at + file.duration,
      x: 0.05,
      y: 0.08,
      width: 0.4,
      aspect: file.width > 0 ? file.height / file.width : 9 / 16,
      volume: 0,
      hasAudio: file.hasAudio,
    },
    config.sourceDuration,
  );
  return {
    id,
    config: {
      ...config,
      custom: { ...config.custom, videos: [...videos, layer] },
      updatedAt: now.toISOString(),
    },
  };
}

export function updateVideo(
  config: EditConfig,
  id: string,
  patch: Partial<Omit<VideoLayer, "id" | "number">>,
  now: Date = new Date(),
): EditConfig {
  return {
    ...config,
    custom: {
      ...config.custom,
      videos: videosOf(config).map((v) =>
        v.id === id ? clampVideo({ ...v, ...patch }, config.sourceDuration) : v,
      ),
    },
    updatedAt: now.toISOString(),
  };
}

export function deleteVideo(
  config: EditConfig,
  id: string,
  now: Date = new Date(),
): EditConfig {
  return {
    ...config,
    custom: {
      ...config.custom,
      videos: videosOf(config).filter((v) => v.id !== id),
    },
    updatedAt: now.toISOString(),
  };
}
