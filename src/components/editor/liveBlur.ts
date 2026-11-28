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
 * intensity / reductionFactor). Intensity is kept low because it also sets
 * the tint's opacity; the reduction factor makes the blur itself strong.
 * Close to the export: Max hides everything underneath.
 */
export function liveBlurSettings(level: number): {
  intensity: number;
  reductionFactor: number;
} {
  if (level >= 10) return { intensity: 30, reductionFactor: 0.15 }; // Max  ~200
  if (level >= 7) return { intensity: 18, reductionFactor: 0.28 }; // Strong ~64
  if (level >= 5) return { intensity: 14, reductionFactor: 0.45 }; // Medium ~31
  return { intensity: 12, reductionFactor: 0.8 }; // Light ~15
}
