import { requireOptionalNativeModule } from "expo";
import { Directory, File } from "expo-file-system";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

import MoviecapFfmpeg from "../../modules/moviecap-ffmpeg";
import { createProjectDirectory } from "@/services/videoStorage";

/** Images bigger than this (px wide) are made smaller: plenty for a video. */
const MAX_IMAGE_WIDTH = 1600;

/**
 * Pick a picture from the gallery and keep the app's own copy in the
 * project folder (PNG, turned the right way up, see-through parts kept).
 * Returns null when the user cancels.
 */
export async function pickLayerImage(
  projectId: string,
): Promise<{ uri: string; width: number; height: number } | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error("Please allow MovieCap to access your photos.");
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["images"],
    allowsEditing: false,
    quality: 1,
  });
  if (result.canceled || result.assets.length === 0) return null;
  const asset = result.assets[0];

  const context = ImageManipulator.ImageManipulator.manipulate(asset.uri);
  if (asset.width > MAX_IMAGE_WIDTH) context.resize({ width: MAX_IMAGE_WIDTH });
  const rendered = await context.renderAsync();
  const saved = await rendered.saveAsync({
    format: ImageManipulator.SaveFormat.PNG,
  });

  const folder = new Directory(createProjectDirectory(projectId), "layers");
  folder.create({ intermediates: true, idempotent: true });
  const temporary = new File(saved.uri);
  const copy = new File(folder, `image-${Date.now()}.png`);
  await temporary.copy(copy);
  try {
    temporary.delete();
  } catch {
    // tidied at the next app start
  }
  return { uri: copy.uri, width: saved.width, height: saved.height };
}

/** Remove an image's copy when its layer is deleted (errors ignored). */
export function deleteLayerFile(uri: string): void {
  try {
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Audio

/** The music-file picker is in app builds made after it was added. */
export const canPickAudioFile =
  requireOptionalNativeModule("ExpoDocumentPicker") !== null;

const toFsPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ""));

/** Last "time=HH:MM:SS.xx" FFmpeg printed = how long the output is. */
function durationFromLog(log: string): number {
  const all = [...log.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  const last = all[all.length - 1];
  if (!last) return 0;
  return Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
}

/**
 * Turn any sound (a video's sound track or a music file) into the app's own
 * .m4a in the project folder. Returns its URI and length.
 */
async function saveAudioCopy(
  projectId: string,
  sourceUri: string,
  knownDuration: number,
): Promise<{ uri: string; duration: number }> {
  if (!MoviecapFfmpeg) {
    throw new Error(
      "Adding audio needs the MovieCap phone app (latest build).",
    );
  }
  const folder = new Directory(createProjectDirectory(projectId), "layers");
  folder.create({ intermediates: true, idempotent: true });
  const output = new File(folder, `audio-${Date.now()}.m4a`);
  let log = "";
  try {
    const result = await MoviecapFfmpeg.execute(`audio-${Date.now()}`, [
      "-y",
      "-i",
      toFsPath(sourceUri),
      "-map",
      "0:a:0",
      "-vn",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-ar",
      "44100",
      toFsPath(output.uri),
    ]);
    log = result.logTail;
  } catch {
    throw new Error("Could not read the sound. Does this file have sound?");
  }
  if (!output.exists || output.size === 0) {
    throw new Error("This file has no sound.");
  }
  const duration = knownDuration > 0 ? knownDuration : durationFromLog(log);
  if (duration <= 0) {
    deleteLayerFile(output.uri);
    throw new Error("Could not tell how long this sound is.");
  }
  return { uri: output.uri, duration };
}

/** Use the sound of a video from the gallery. Null when cancelled. */
export async function pickAudioFromVideo(
  projectId: string,
): Promise<{ uri: string; duration: number; name: string } | null> {
  const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!permission.granted) {
    throw new Error("Please allow MovieCap to access your videos.");
  }
  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ["videos"],
    allowsEditing: false,
    quality: 1,
  });
  if (result.canceled || result.assets.length === 0) return null;
  const asset = result.assets[0];
  const saved = await saveAudioCopy(
    projectId,
    asset.uri,
    (asset.duration ?? 0) / 1000,
  );
  // The picker's copy of the video is no longer needed (only its sound).
  if (/\/cache\/ImagePicker\//.test(asset.uri)) deleteLayerFile(asset.uri);
  return {
    ...saved,
    name: asset.fileName?.replace(/\.[^.]+$/, "") || "Video sound",
  };
}

/** Pick a music / voice file (mp3, m4a, wav...). Null when cancelled. */
export async function pickAudioFile(
  projectId: string,
): Promise<{ uri: string; duration: number; name: string } | null> {
  if (!canPickAudioFile) {
    throw new Error("Picking music files needs the next app build.");
  }
  // Loaded only when the native picker is in this app build.
  const DocumentPicker =
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    require("expo-document-picker") as typeof import("expo-document-picker");
  const result = await DocumentPicker.getDocumentAsync({
    type: "audio/*",
    copyToCacheDirectory: true,
  });
  if (result.canceled || result.assets.length === 0) return null;
  const asset = result.assets[0];
  const saved = await saveAudioCopy(projectId, asset.uri, 0);
  deleteLayerFile(asset.uri); // the picker's cache copy
  return { ...saved, name: asset.name.replace(/\.[^.]+$/, "") || "Music" };
}
