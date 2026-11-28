import type { TextStyle } from "react-native";

/**
 * The subtitle look, shared by the preview, the split measurer and the
 * images burned into the export. Reference layout: the export draws the
 * subtitle area 600 dp wide (scaled to 94% of the video width), with the
 * font at 5.85% of that width — the preview uses the same proportions.
 */
export const SUBTITLE_REF_WIDTH = 600;
export const SUBTITLE_REF_FONT = Math.round(SUBTITLE_REF_WIDTH * 0.0585);

export const subtitleTextStyle: TextStyle = {
  color: "#FFFFFF",
  fontWeight: "800",
  textAlign: "center",
  paddingHorizontal: 10,
  paddingVertical: 2,
  borderRadius: 6,
  overflow: "hidden",
  backgroundColor: "rgba(0,0,0,0.45)",
  // A dark outline so it reads on any picture (and on blurred areas).
  textShadowColor: "#000000",
  textShadowOffset: { width: 0, height: 0 },
  textShadowRadius: 4,
};
