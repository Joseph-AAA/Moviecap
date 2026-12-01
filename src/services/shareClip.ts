import { Directory, File } from "expo-file-system";

/**
 * Get an exported video out of MovieCap: save it to the phone's Gallery or
 * open the share menu (TikTok, Facebook, Telegram...). Uses the video
 * library already in the app (react-native-video-trim), loaded only when
 * used so Expo Go (which lacks it) does not crash at start.
 */

type VideoTrim = typeof import("react-native-video-trim");

function videoTrim(): VideoTrim {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require("react-native-video-trim") as VideoTrim;
  } catch {
    throw new Error("Saving and sharing need the MovieCap app.");
  }
}

/** file:// URI -> plain path (what the library expects). */
const toPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ""));

/** Copy the video into the phone's Gallery. */
export async function saveClipToGallery(uri: string): Promise<boolean> {
  const result = await videoTrim().saveToPhoto(toPath(uri));
  return result.success;
}

/** Open the phone's share menu for the video. */
export async function shareClip(uri: string): Promise<boolean> {
  const result = await videoTrim().share(toPath(uri));
  return result.success;
}

/**
 * Save a file (e.g. an exported .m4a) into a folder the user picks
 * (Downloads, Music, Drive...). False when no folder was picked.
 */
export async function saveFileToFolder(
  uri: string,
  name: string,
  mimeType: string,
): Promise<boolean> {
  let folder: Directory;
  try {
    folder = await Directory.pickDirectoryAsync();
  } catch {
    return false; // picker closed
  }
  const target = folder.createFile(name, mimeType);
  await target.write(await new File(uri).bytes());
  return true;
}
