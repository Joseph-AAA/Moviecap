/**
 * Where the app's own default background video is on the phone. It is
 * bundled with the app; expo-asset copies it to a real file (cache) that
 * the video player and FFmpeg can read.
 */
import { Asset } from "expo-asset";

import type { BackgroundSource } from "@/types/edit";

const DEFAULT_BACKGROUND = require("../../assets/background/background.mp4");

/** file:// URI of the default background video. */
export async function defaultBackgroundUri(): Promise<string> {
  const asset = await Asset.fromModule(DEFAULT_BACKGROUND).downloadAsync();
  const uri = asset.localUri ?? asset.uri;
  if (!uri) throw new Error("The default background video is missing.");
  return uri;
}

/** file:// URI of a background (the default one is looked up). */
export async function backgroundUri(source: BackgroundSource): Promise<string> {
  return source.kind === "default" ? defaultBackgroundUri() : source.uri;
}
