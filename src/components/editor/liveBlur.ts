import { requireOptionalNativeModule } from "expo";
import type * as ExpoBlur from "expo-blur";

/**
 * expo-blur, only when this app build contains its native code. Builds made
 * before it was added fall back to a frosted box instead of crashing.
 */
export const liveBlur: typeof ExpoBlur | null = requireOptionalNativeModule(
  "ExpoBlur",
)
  ? // Loaded lazily: importing it in a build without the native view throws.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require("expo-blur") as typeof ExpoBlur)
  : null;

/**
 * Live preview strength per blur level (Android blur radius =
 * intensity / reductionFactor; intensity also sets the tint, so it stays
 * low). Light is the earlier "Max" (~15); Medium 2.5x, Strong 3.5x, Max 4x.
 * Matches the export levels in services/timeline/blur.ts.
 */
export function liveBlurSettings(level: number): {
  intensity: number;
  reductionFactor: number;
} {
  if (level >= 10) return { intensity: 15, reductionFactor: 0.25 }; // Max ~60
  if (level >= 7) return { intensity: 14, reductionFactor: 0.27 }; // Strong ~52
  if (level >= 5) return { intensity: 12, reductionFactor: 0.32 }; // Medium ~37
  return { intensity: 12, reductionFactor: 0.8 }; // Light ~15 (earlier Max)
}
