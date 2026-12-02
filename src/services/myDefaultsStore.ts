import { Directory, File, Paths } from "expo-file-system";

import {
  APPLY_MY_DEFAULTS_SETTING,
  MY_DEFAULTS_SETTING,
} from "@/constants/settings";
import { getAppSetting, saveAppSetting } from "@/services/database";
import { createProjectDirectory } from "@/services/videoStorage";
import {
  applyMyDefaults,
  EMPTY_DEFAULTS,
  onePerKind,
  saveableBackground,
  timingOf,
  type MyDefaults,
} from "@/services/timeline/myDefaults";
import type {
  AudioLayer,
  BackgroundSettings,
  EditConfig,
  FrameSettings,
  ImageLayer,
  TextLayer,
  VideoLayer,
} from "@/types/edit";

/**
 * Saving "my defaults" and adding them to new videos. Files (pictures,
 * video logos, music) are copied into an app folder of their own, so they
 * keep working when the project they came from is deleted.
 */
const folder = () => {
  const dir = new Directory(Paths.document, "my-defaults");
  dir.create({ intermediates: true, idempotent: true });
  return dir;
};

export async function loadMyDefaults(): Promise<MyDefaults> {
  let saved: MyDefaults;
  try {
    const raw = await getAppSetting(MY_DEFAULTS_SETTING);
    saved = raw ? { ...EMPTY_DEFAULTS, ...JSON.parse(raw) } : EMPTY_DEFAULTS;
  } catch {
    return EMPTY_DEFAULTS;
  }
  // Older saves could hold several of a kind: keep only the newest each.
  const { defaults, dropped } = onePerKind(saved);
  const changed =
    defaults.texts.length !== saved.texts.length ||
    defaults.images.length !== saved.images.length ||
    defaults.videos.length !== saved.videos.length ||
    defaults.audios.length !== saved.audios.length;
  if (changed) {
    await store(defaults).catch(() => {});
    dropped.forEach(deleteFile);
  }
  return defaults;
}

/** Saves, keeping one item of each kind (the newest); old files deleted. */
async function store(defaults: MyDefaults): Promise<void> {
  const { defaults: one, dropped } = onePerKind(defaults);
  await saveAppSetting(MY_DEFAULTS_SETTING, JSON.stringify(one));
  dropped.forEach(deleteFile);
}

const newKey = (kind: string) => `${kind}-${Date.now().toString(36)}`;

/** Keep the app's own copy of a layer's file; returns its URI. */
async function keepCopy(uri: string, key: string): Promise<string> {
  const ext = uri.match(/\.[a-zA-Z0-9]+$/)?.[0] ?? "";
  const copy = new File(folder(), `${key}${ext}`);
  await new File(uri).copy(copy);
  return copy.uri;
}

function deleteFile(uri: string | undefined) {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // ignore
  }
}

export async function saveTextDefault(t: TextLayer, duration: number) {
  const d = await loadMyDefaults();
  const { id: _id, number: _n, start, end, ...rest } = t;
  await store({
    ...d,
    texts: [
      ...d.texts,
      { ...rest, key: newKey("text"), timing: timingOf(start, end, duration) },
    ],
  });
}

export async function saveImageDefault(i: ImageLayer, duration: number) {
  const d = await loadMyDefaults();
  const key = newKey("image");
  const { id: _id, number: _n, start, end, ...rest } = i;
  const uri = await keepCopy(i.uri, key);
  await store({
    ...d,
    images: [
      ...d.images,
      { ...rest, uri, key, timing: timingOf(start, end, duration) },
    ],
  });
}

export async function saveVideoDefault(v: VideoLayer, duration: number) {
  const d = await loadMyDefaults();
  const key = newKey("video");
  const { id: _id, number: _n, start, end, ...rest } = v;
  const uri = await keepCopy(v.uri, key);
  await store({
    ...d,
    videos: [
      ...d.videos,
      { ...rest, uri, key, timing: timingOf(start, end, duration) },
    ],
  });
}

export async function saveAudioDefault(a: AudioLayer, duration: number) {
  const d = await loadMyDefaults();
  const key = newKey("audio");
  const { id: _id, number: _n, start, end, ...rest } = a;
  const uri = await keepCopy(a.uri, key);
  await store({
    ...d,
    audios: [
      ...d.audios,
      { ...rest, uri, key, timing: timingOf(start, end, duration) },
    ],
  });
}

export async function saveFrameDefault(frame: FrameSettings | null) {
  const d = await loadMyDefaults();
  await store({ ...d, frame });
}

/** Save the background for new videos (null: none saved); old file deleted. */
export async function saveBackgroundDefault(bg: BackgroundSettings | null) {
  const d = await loadMyDefaults();
  const oldUri = d.background?.source?.uri;
  let background = null;
  if (bg) {
    const source = bg.source;
    if (source && source.kind !== "default") {
      const key = newKey("background");
      background = saveableBackground(bg, key, await keepCopy(source.uri, key));
    } else {
      background = saveableBackground(bg);
    }
  }
  await store({ ...d, background });
  if (oldUri && oldUri !== background?.source?.uri) deleteFile(oldUri);
}

/** Remove one saved item (and its file). */
export async function removeMyDefault(
  kind: "texts" | "images" | "videos" | "audios",
  key: string,
) {
  const d = await loadMyDefaults();
  const item = (d[kind] as { key: string; uri?: string }[]).find(
    (x) => x.key === key,
  );
  deleteFile(item?.uri);
  await store({
    ...d,
    [kind]: (d[kind] as { key: string }[]).filter((x) => x.key !== key),
  });
}

/** Is "add my defaults to new videos" on (default: on)? */
export async function isApplyMyDefaultsOn(): Promise<boolean> {
  return (await getAppSetting(APPLY_MY_DEFAULTS_SETTING)) !== "off";
}

/**
 * A new video: copy the saved files into its project. Returns a function
 * that adds the saved items to an edit (null when nothing is saved).
 */
export async function prepareMyDefaults(
  projectId: string,
): Promise<((config: EditConfig) => EditConfig) | null> {
  const d = await loadMyDefaults();
  const hasAny =
    d.texts.length + d.images.length + d.videos.length + d.audios.length > 0 ||
    d.frame !== null ||
    Boolean(d.background);
  if (!hasAny) return null;

  const layers = new Directory(createProjectDirectory(projectId), "layers");
  layers.create({ intermediates: true, idempotent: true });
  const copies: Record<string, string> = {};
  const bgSource = d.background?.source;
  const bgFile =
    bgSource?.key && bgSource.uri
      ? [{ key: bgSource.key, uri: bgSource.uri }]
      : [];
  for (const item of [...d.images, ...d.videos, ...d.audios, ...bgFile]) {
    try {
      const source = new File(item.uri);
      if (!source.exists) continue;
      const ext = item.uri.match(/\.[a-zA-Z0-9]+$/)?.[0] ?? "";
      const copy = new File(layers, `${item.key}-${Date.now()}${ext}`);
      await source.copy(copy);
      copies[item.key] = copy.uri;
    } catch {
      // that item is left out
    }
  }
  return (config) => applyMyDefaults(config, d, (key) => copies[key] ?? null);
}
