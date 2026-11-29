import type { ReactNode } from "react";
import { Text, View, type TextStyle } from "react-native";

import type { TextFont, TextLayer, TextWeight } from "@/types/edit";

/**
 * Text layers are drawn at this width (dp) for the WHOLE picture width, then
 * scaled: the preview scales it to the picture on screen, the export
 * captures it and FFmpeg scales it to the video, so both look the same.
 */
export const TEXT_REF_WIDTH = 1000;

/** Bundled fonts (open licence, see assets/fonts/*-OFL.txt). */
export const TEXT_FONT_FILES = {
  "NotoMM-Thin": require("../../../assets/fonts/NotoSansMyanmar-Thin.ttf"),
  "NotoMM-Regular": require("../../../assets/fonts/NotoSansMyanmar-Regular.ttf"),
  "NotoMM-Bold": require("../../../assets/fonts/NotoSansMyanmar-Bold.ttf"),
  "Padauk-Regular": require("../../../assets/fonts/Padauk-Regular.ttf"),
  "Padauk-Bold": require("../../../assets/fonts/Padauk-Bold.ttf"),
  "Poppins-Thin": require("../../../assets/fonts/Poppins-Thin.ttf"),
  "Poppins-Regular": require("../../../assets/fonts/Poppins-Regular.ttf"),
  "Poppins-Bold": require("../../../assets/fonts/Poppins-Bold.ttf"),
};

export const TEXT_FONTS: { font: TextFont; label: string }[] = [
  { font: "noto", label: "Noto မြန်မာ" },
  { font: "padauk", label: "Padauk ပိတောက်" },
  { font: "poppins", label: "Poppins (English)" },
  { font: "system", label: "Phone font" },
];

export const TEXT_WEIGHTS: { weight: TextWeight; label: string }[] = [
  { weight: "thin", label: "Thin" },
  { weight: "regular", label: "Regular" },
  { weight: "bold", label: "Bold" },
];

/**
 * Android picks a custom font's weight by FILE, not fontWeight, so each
 * weight is its own family. The matching fontWeight is set too: letters a
 * font doesn't have (English in Noto Myanmar, Burmese in Poppins) come
 * from the phone's font at the SAME weight. Padauk has no Thin: Regular.
 */
export function textFontStyle(font: TextFont, weight: TextWeight): TextStyle {
  const fontWeight: TextStyle["fontWeight"] =
    weight === "thin" ? "100" : weight === "bold" ? "700" : "400";
  switch (font) {
    case "noto":
      return {
        fontFamily:
          weight === "thin"
            ? "NotoMM-Thin"
            : weight === "bold"
              ? "NotoMM-Bold"
              : "NotoMM-Regular",
        fontWeight,
      };
    case "padauk":
      return {
        fontFamily: weight === "bold" ? "Padauk-Bold" : "Padauk-Regular",
        fontWeight: weight === "bold" ? "700" : "400",
      };
    case "poppins":
      return {
        fontFamily:
          weight === "thin"
            ? "Poppins-Thin"
            : weight === "bold"
              ? "Poppins-Bold"
              : "Poppins-Regular",
        fontWeight,
      };
    default:
      return {
        fontWeight:
          weight === "thin" ? "200" : weight === "bold" ? "800" : "400",
      };
  }
}

/** "#RRGGBB" + opacity -> "rgba(...)". */
export function withOpacity(hex: string, opacity: number): string {
  const n = parseInt(hex.replace("#", ""), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${opacity})`;
}

/**
 * One text layer at REFERENCE size (TEXT_REF_WIDTH = the picture width):
 * the box is `width` of it, the text wraps inside and is centred.
 */
export function TextLayerBox({
  layer,
  onLayout,
  children,
}: {
  layer: Pick<
    TextLayer,
    "text" | "font" | "weight" | "color" | "size" | "width" | "background"
  >;
  /** Height of the drawn box (reference dp). */
  onLayout?: (height: number) => void;
  children?: ReactNode;
}) {
  const fontSize = layer.size * TEXT_REF_WIDTH;
  return (
    <View
      collapsable={false}
      onLayout={(e) => onLayout?.(e.nativeEvent.layout.height)}
      style={{
        width: layer.width * TEXT_REF_WIDTH,
        paddingHorizontal: fontSize * 0.35,
        paddingVertical: fontSize * 0.15,
        borderRadius: fontSize * 0.25,
        backgroundColor: layer.background.on
          ? withOpacity(layer.background.color, layer.background.opacity)
          : "transparent",
      }}
    >
      <Text
        style={[
          textFontStyle(layer.font, layer.weight),
          {
            color: layer.color,
            fontSize,
            textAlign: "center",
            // Readable on any picture when there is no box.
            textShadowColor: layer.background.on
              ? "transparent"
              : "rgba(0,0,0,0.6)",
            textShadowRadius: layer.background.on ? 0 : fontSize * 0.08,
          },
        ]}
      >
        {layer.text || " "}
      </Text>
      {children}
    </View>
  );
}
