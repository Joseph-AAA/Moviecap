import { Pressable, StyleSheet, Text, View } from "react-native";

import type { VideoContentRect } from "@/components/editor/VideoPreview";
import { lineAt } from "@/services/dub/lines";
import type { DubSegment } from "@/types/edit";

/**
 * Burmese subtitles drawn over EVERYTHING on the picture (above the blur
 * boxes too), bold and easy to read, plus the CC button to show/hide them.
 */
export default function SubtitleOverlay({
  segments,
  currentTime,
  rect,
  visible,
  onToggle,
}: {
  segments: DubSegment[];
  currentTime: number;
  rect: VideoContentRect;
  visible: boolean;
  onToggle: () => void;
}) {
  if (rect.width <= 0 || segments.length === 0) return null;
  const line = visible ? lineAt(segments, currentTime) : null;
  // Size follows the picture so it looks the same at any zoom/screen size.
  const fontSize = Math.max(11, Math.min(30, rect.width * 0.055));

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {line && (
        <View
          pointerEvents="none"
          style={[
            styles.subtitleArea,
            {
              // From the picture's top down to just above its bottom edge;
              // the text sits at the bottom and extra lines grow upwards.
              left: rect.x + rect.width * 0.03,
              width: rect.width * 0.94,
              top: rect.y,
              height: rect.height * 0.95,
            },
          ]}
        >
          <Text
            style={[styles.subtitle, { fontSize, lineHeight: fontSize * 1.65 }]}
            numberOfLines={4}
          >
            {line.text}
          </Text>
        </View>
      )}

      <Pressable
        onPress={onToggle}
        hitSlop={8}
        style={[styles.cc, visible && styles.ccOn]}
        accessibilityLabel={
          visible ? "Hide Burmese subtitles" : "Show Burmese subtitles"
        }
      >
        <Text style={[styles.ccText, visible && styles.ccTextOn]}>CC</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  subtitleArea: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  subtitle: {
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
  },
  cc: {
    position: "absolute",
    top: 8,
    left: 8,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: "rgba(255,255,255,0.7)",
    backgroundColor: "rgba(0,0,0,0.45)",
  },
  ccOn: { backgroundColor: "#FFFFFF", borderColor: "#FFFFFF" },
  ccText: { color: "#FFFFFF", fontSize: 12, fontWeight: "900" },
  ccTextOn: { color: "#000000" },
});
