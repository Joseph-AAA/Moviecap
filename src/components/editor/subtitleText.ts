import type { TextStyle } from "react-native";

import { textFontStyle } from "@/components/editor/layerText";

import type { SubtitleSettings } from "@/types/edit";

/**
 * The subtitle look, shared by the preview, the split measurer and the
 * images burned into the export. Reference layout: the export draws the
 * subtitle area 600 dp wide (scaled to 94% of the video width), with the
 * Medium font at 5.3% of that width — the preview uses the same proportions.
 */
export const SUBTITLE_REF_WIDTH = 600;
export const SUBTITLE_REF_FONT = Math.round(SUBTITLE_REF_WIDTH * 0.053);

export type SubtitleSize = "S" | "M" | "L";
export type SubtitleColor = "white" | "yellow";

/** What the user can choose (saved per video in the subtitle settings). */
export interface SubtitleLook {
  size: SubtitleSize;
  color: SubtitleColor;
  /** Soft dark box behind the text (off: a stronger outline instead). */
  box: boolean;
  /** Bundled Burmese font, or the phone's own. */
  font: SubtitleFont;
  /**
   * Zoom set with the corner handle (1 = none): the subtitle is drawn as
   * laid out at `size`, then made bigger/smaller as a whole, so the same
   * words stay on each line. Missing = 1.
   */
  scale?: number;
}

export type SubtitleFont = "system" | "noto" | "padauk";

export const DEFAULT_SUBTITLE_LOOK: SubtitleLook = {
  size: "M",
  color: "white",
  box: true,
  font: "system",
};

const SIZE_SCALE: Record<SubtitleSize, number> = { S: 0.8, M: 1, L: 1.25 };
/** The corner handle's zoom limits. */
export const MIN_SUBTITLE_SCALE = 0.5;
export const MAX_SUBTITLE_SCALE = 1.5;

/** A corner-handle zoom, kept inside the limits (2 decimals). */
export function clampSubtitleScale(value: number): number {
  if (!Number.isFinite(value)) return 1;
  const v = Math.max(MIN_SUBTITLE_SCALE, Math.min(MAX_SUBTITLE_SCALE, value));
  return Math.round(v * 100) / 100;
}

/** The corner handle's zoom (1 = none). */
export const subtitleScale = (look: SubtitleLook) => look.scale ?? 1;
const TEXT_COLOR: Record<SubtitleColor, string> = {
  white: "#FFFFFF",
  yellow: "#FFD60A",
};

export function subtitleLook(
  settings: Partial<SubtitleSettings> | undefined,
): SubtitleLook {
  return {
    size: settings?.size ?? DEFAULT_SUBTITLE_LOOK.size,
    color: settings?.color ?? DEFAULT_SUBTITLE_LOOK.color,
    box: settings?.box ?? DEFAULT_SUBTITLE_LOOK.box,
    font: settings?.font ?? DEFAULT_SUBTITLE_LOOK.font,
    ...(settings?.scale ? { scale: settings.scale } : {}),
  };
}

/** Short key: lines are re-measured (and re-split) when the look changes. */
export const lookKey = (look: SubtitleLook) =>
  `${look.size}${look.color[0]}${look.box ? 1 : 0}${look.font[0]}`;

/** Font size at the reference (export) layout (the zoom is applied after). */
export const subtitleFontSize = (look: SubtitleLook) =>
  Math.round(SUBTITLE_REF_FONT * SIZE_SCALE[look.size]);

export function subtitleTextStyle(look: SubtitleLook): TextStyle {
  return {
    color: TEXT_COLOR[look.color],
    fontWeight: "800",
    // A bundled font: its Bold file (same look on every phone).
    ...(look.font === "system" ? {} : textFontStyle(look.font, "bold")),
    textAlign: "center",
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
    backgroundColor: look.box ? "rgba(0,0,0,0.45)" : "transparent",
    // A dark outline so it reads on any picture (stronger without the box).
    textShadowColor: "#000000",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: look.box ? 4 : 8,
  };
}
