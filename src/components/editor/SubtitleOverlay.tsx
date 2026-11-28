import { useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

import FitSubtitleText from "@/components/editor/FitSubtitleText";
import type { VideoContentRect } from "@/components/editor/VideoPreview";
import {
  clampSubtitleY,
  DEFAULT_SUBTITLE_Y,
} from "@/services/dub/subtitleStyle";
import {
  SUBTITLE_REF_FONT,
  SUBTITLE_REF_WIDTH,
  subtitleTextStyle,
} from "@/components/editor/subtitleText";
import type { SubtitleCue } from "@/services/dub/subtitleStyle";

/**
 * Burmese subtitles drawn over EVERYTHING on the picture (above the blur
 * boxes too), bold and easy to read, plus the CC button to show/hide them.
 * Drag a subtitle up/down to move ALL subtitles there (also in the export).
 */
export default function SubtitleOverlay({
  cues,
  currentTime,
  rect,
  visible,
  onToggle,
  bottomY = DEFAULT_SUBTITLE_Y,
  onMove,
  onDraggingChange,
}: {
  /** What to show when (long lines already split into parts). */
  cues: SubtitleCue[];
  currentTime: number;
  rect: VideoContentRect;
  visible: boolean;
  onToggle: () => void;
  /** Where the subtitles' bottom edge sits, as a fraction of the picture height. */
  bottomY?: number;
  /** Save the new position (on release). */
  onMove?: (bottomY: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const [dragY, setDragY] = useState<number | null>(null);
  const shownY = dragY ?? bottomY;

  const latest = useRef({ rect, bottomY, onMove, onDraggingChange });
  useEffect(() => {
    latest.current = { rect, bottomY, onMove, onDraggingChange };
  });
  const startRef = useRef(bottomY);
  const currentRef = useRef(bottomY);

  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() => {
    const finish = () => {
      latest.current.onMove?.(currentRef.current);
      setDragY(null);
      latest.current.onDraggingChange?.(false);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startRef.current = latest.current.bottomY;
        currentRef.current = latest.current.bottomY;
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const h = Math.max(1, latest.current.rect.height);
        const next = clampSubtitleY(startRef.current + g.dy / h);
        currentRef.current = next;
        setDragY(next);
      },
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
    });
  });

  if (rect.width <= 0 || cues.length === 0) return null;
  const line = visible
    ? (cues.find((c) => currentTime >= c.start && currentTime < c.end) ?? null)
    : null;
  // Size follows the picture so it looks the same at any zoom/screen size.
  // Exactly the export's proportions (font = 5.85% of the 94%-wide area),
  // so the preview wraps and splits the same way as the exported video.
  const scale = (rect.width * 0.94) / SUBTITLE_REF_WIDTH;
  const baseSize = Math.max(6, SUBTITLE_REF_FONT * scale);

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {line && (
        <View
          pointerEvents="box-none"
          style={[
            styles.subtitleArea,
            {
              // From the picture's top down to the chosen bottom line; the
              // text sits at the bottom and a second line grows upwards.
              left: rect.x + rect.width * 0.03,
              width: rect.width * 0.94,
              top: rect.y,
              height: rect.height * shownY,
            },
          ]}
        >
          <View
            {...responder.panHandlers}
            style={dragY !== null ? styles.dragging : undefined}
          >
            <FitSubtitleText
              text={line.text}
              baseSize={baseSize}
              // Padding scales too, so lines wrap exactly as in the export.
              style={[
                subtitleTextStyle,
                {
                  paddingHorizontal: 10 * scale,
                  paddingVertical: 2 * scale,
                  borderRadius: 6 * scale,
                  textShadowRadius: Math.max(1, 4 * scale),
                },
              ]}
            />
          </View>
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
  dragging: {
    borderWidth: 1.5,
    borderColor: "#FFFFFF",
    borderStyle: "dashed",
    borderRadius: 8,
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
