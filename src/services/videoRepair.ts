import { File, FileMode } from "expo-file-system";

import MoviecapFfmpeg from "../../modules/moviecap-ffmpeg";
import { isFragmentedLayout, topLevelBoxes } from "@/services/mp4Boxes";

const toFsPath = (uri: string) => decodeURI(uri.replace(/^file:\/\//, ""));

/** True when the file has the streaming (fragmented) MP4 layout. */
export async function isFragmentedMp4(uri: string): Promise<boolean> {
  const file = new File(uri);
  if (!file.exists) return false;
  const handle = file.open(FileMode.ReadOnly);
  try {
    const size = handle.size ?? file.size ?? 0;
    const types = await topLevelBoxes(async (offset, length) => {
      handle.offset = offset;
      return handle.readBytes(length);
    }, size);
    return isFragmentedLayout(types);
  } catch {
    return false;
  } finally {
    handle.close();
  }
}

/**
 * Rewrites a fragmented MP4 in place as a normal MP4 (same video and sound,
 * no re-encoding: a few seconds even for a long video), so the phone's
 * player knows its length and can seek. Normal videos are left alone.
 * Returns null when nothing was rewritten, else the new length in
 * seconds (0 if unknown). Never throws: if FFmpeg fails the file stays as it
 * was.
 */
export async function repairVideoIfNeeded(
  uri: string,
): Promise<{ duration: number } | null> {
  if (!MoviecapFfmpeg) return null;
  if (!(await isFragmentedMp4(uri))) return null;

  const original = new File(uri);
  const fixed = new File(`${uri.replace(/\.[^./]+$/, "")}-fixed.mp4`);
  try {
    if (fixed.exists) fixed.delete();
    await MoviecapFfmpeg.execute(`repair-${Date.now()}`, [
      "-y",
      "-i",
      toFsPath(original.uri),
      "-map",
      "0:v:0?",
      "-map",
      "0:a:0?",
      "-c",
      "copy",
      "-movflags",
      "+faststart",
      toFsPath(fixed.uri),
    ]);
    if (!fixed.exists || (fixed.size ?? 0) < 1024) {
      throw new Error("The rewritten video is empty.");
    }
    if (await isFragmentedMp4(fixed.uri)) {
      throw new Error("The rewritten video is still fragmented.");
    }
    original.delete();
    await fixed.move(new File(uri));
    console.log("Video rewritten as a normal MP4:", uri);
    let duration = 0;
    try {
      duration = (await MoviecapFfmpeg.probe(toFsPath(uri))).duration;
    } catch {
      // the player reads it anyway
    }
    return { duration: Number.isFinite(duration) ? duration : 0 };
  } catch (error) {
    console.warn("Could not rewrite the fragmented video:", error);
    try {
      if (fixed.exists) fixed.delete();
    } catch {
      // tidied later
    }
    return null;
  }
}
