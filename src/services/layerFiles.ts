import { Directory, File } from "expo-file-system";
import * as ImageManipulator from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";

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
