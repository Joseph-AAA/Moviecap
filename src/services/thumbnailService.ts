import { Directory, File } from "expo-file-system";
import * as ImageManipulator from "expo-image-manipulator";
import { createVideoPlayer, type VideoPlayer } from "expo-video";
import { Platform } from "react-native";

import { looksBlank, thumbnailTimes } from "@/services/thumbnailPick";

/** Never wait longer than this: a missing thumbnail must not block saving. */
const READY_TIMEOUT_MS = 15000;

function waitForVideoReady(player: VideoPlayer): Promise<void> {
  if (player.status === "readyToPlay") {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      subscription.remove();
      reject(new Error("The video took too long to load for a thumbnail."));
    }, READY_TIMEOUT_MS);
    const subscription = player.addListener(
      "statusChange",
      ({ status, error }) => {
        if (status === "readyToPlay") {
          clearTimeout(timer);
          subscription.remove();
          resolve();
        } else if (status === "error") {
          clearTimeout(timer);
          subscription.remove();
          reject(error ?? new Error("Video failed to load."));
        }
      },
    );
  });
}

/** Delete a temporary picture; a failure here never matters. */
function removeQuietly(file: File | null) {
  try {
    file?.delete();
  } catch {
    // only a temporary copy
  }
}

export async function createProjectThumbnail(
  videoUri: string,
  projectDirectory: Directory,
): Promise<string | null> {
  let player: VideoPlayer | null = null;

  try {
    const videoFile = new File(videoUri);

    if (!videoFile.exists) {
      throw new Error("Original video file does not exist.");
    }

    // Android plays it through a content:// address; iOS has none (it was
    // empty there, so the player never loaded and saving hung).
    const source =
      Platform.OS === "android" && videoFile.contentUri
        ? videoFile.contentUri
        : videoFile.uri;

    player = createVideoPlayer(source);

    await waitForVideoReady(player);

    // Try a few moments: if a picture comes out empty (all black), try a
    // later one; if all are empty, keep the best (largest) one.
    let best: File | null = null;
    for (const time of thumbnailTimes(player.duration)) {
      const thumbnails = await player.generateThumbnailsAsync([time], {
        maxWidth: 400,
      });
      const thumbnail = thumbnails[0];
      if (!thumbnail) continue;

      // Convert the native thumbnail reference into a JPEG file.
      const imageContext =
        ImageManipulator.ImageManipulator.manipulate(thumbnail);
      const renderedImage = await imageContext.renderAsync();
      const savedImage = await renderedImage.saveAsync({
        format: ImageManipulator.SaveFormat.JPEG,
        compress: 0.85,
      });
      const candidate = new File(savedImage.uri);
      console.log("Thumbnail at", time, "s:", candidate.size, "bytes");

      if (!best || candidate.size > best.size) {
        removeQuietly(best);
        best = candidate;
      } else {
        removeQuietly(candidate);
      }
      if (!looksBlank(best.size)) break;
    }

    if (!best) {
      throw new Error("No thumbnail was generated.");
    }
    const temporaryFile = best;

    // Copy the JPEG into permanent project storage.
    const permanentFile = new File(projectDirectory, "thumbnail.jpg");

    await temporaryFile.copy(permanentFile);
    removeQuietly(temporaryFile);

    if (!permanentFile.exists) {
      throw new Error("Permanent thumbnail file was not created.");
    }

    console.log("Thumbnail saved:", permanentFile.uri);
    console.log("Thumbnail size:", permanentFile.size);

    return permanentFile.uri;
  } catch (error) {
    console.warn("Thumbnail generation failed:", error);
    return null;
  } finally {
    player?.release();
  }
}
