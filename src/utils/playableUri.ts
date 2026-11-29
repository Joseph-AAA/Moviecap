import { File } from "expo-file-system";
import { Platform } from "react-native";

/**
 * The address a video player needs for a local file: Android plays it
 * through a content:// address, iOS through the plain file:// address
 * (contentUri is Android-only and empty on iOS).
 */
export function playableUri(uri: string): string {
  if (Platform.OS !== "android") return uri;
  try {
    return new File(uri).contentUri || uri;
  } catch {
    return uri;
  }
}
