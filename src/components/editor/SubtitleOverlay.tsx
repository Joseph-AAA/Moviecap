import { useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

import FitSubtitleText from "@/components/editor/FitSubtitleText";
import type { VideoContentRect } from "@/components/editor/VideoPreview";
import {
  clampSubtitleY,
  DEFAULT_SUBTITLE_Y,
} from "@/services/dub/subtitleStyle";
import {
  DEFAULT_SUBTITLE_LOOK,
  subtitleFontSize,
  SUBTITLE_REF_WIDTH,
  subtitleTextStyle,
  type SubtitleLook,
} from "@/components/editor/subtitleText";
import type { SubtitleCue } from "@/services/dub/subtitleStyle";
import { timeAfter, type SlowPart } from "@/services/timeline/stretch";

/** Show subtitles this much earlier in the preview (seconds). */
const PREVIEW_LEAD = 0.2;
const NO_SLOW_PARTS: SlowPart[] = [];

/**
 * Burmese subtitles drawn over EVERYTHING on the picture (above the blur
 * boxes too), bold and easy to read, plus the CC button to show/hide them.
 * Drag a subtitle up/down to move ALL subtitles there (also in the export).
 */
export default function SubtitleOverlay({
  cues,
  currentTime,
  slowParts = NO_SLOW_PARTS,
  rect,
  visible,
  onToggle,
  bottomY = DEFAULT_SUBTITLE_Y,
  look = DEFAULT_SUBTITLE_LOOK,
  onMove,
  onDraggingChange,
}: {
  /** What to show when (long lines already split into parts). */
  cues: SubtitleCue[];
  currentTime: number;
  /** Freezes, slowed and cut parts of the voice (source times). */
  slowParts?: SlowPart[];
  rect: VideoContentRect;
  visible: boolean;
  onToggle: () => void;
  /** Where the subtitles' bottom edge sits, as a fraction of the picture height. */
  bottomY?: number;
  /** Size, colour and box chosen for the subtitles. */
  look?: SubtitleLook;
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
  // A little early: the preview learns the video time only every 0.1 s and
  // then redraws, so a subtitle on time would appear after its voice.
  // (Preview only; the exported video is exact.)
  // On the finished video's clock: in a freeze 0.2 s of source time is past
  // the whole freeze, and its subtitle was never shown.
  const shown = timeAfter(currentTime, PREVIEW_LEAD, slowParts);
  const line = visible
    ? (cues.find((c) => shown >= c.start && shown < c.end) ?? null)
    : null;
  // Size follows the picture so it looks the same at any zoom/screen size.
  // Exactly the export's proportions (font = 5.85% of the 94%-wide area),
  // so the preview wraps and splits the same way as the exported video.
  const scale = (rect.width * 0.94) / SUBTITLE_REF_WIDTH;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {line && (
        <View
          pointerEvents="box-none"
          style={[
            styles.subtitleArea,
            {
              // An export-sized area (600 wide, tall) whose bottom edge sits
              // on the chosen line, centred on the picture: the full-size
              // subtitle inside is never clipped before it is scaled down.
              left: rect.x + rect.width / 2 - SUBTITLE_REF_WIDTH / 2,
              width: SUBTITLE_REF_WIDTH,
              top: rect.y + rect.height * shownY - AREA_HEIGHT,
              height: AREA_HEIGHT,
            },
          ]}
        >
          {/*
            Drawn at EXACTLY the export's size (600 wide, same font and
            padding), then scaled down as a whole around its bottom centre:
            it wraps and splits the same way as the exported video, so a
            part never needs a third line (and never shrinks).
          */}
          <View
            style={{
              width: SUBTITLE_REF_WIDTH,
              alignItems: "center",
              transformOrigin: "bottom",
              transform: [{ scale }],
            }}
          >
            <View
              {...responder.panHandlers}
              style={dragY !== null ? styles.dragging : undefined}
            >
              <FitSubtitleText
                key={line.text}
                text={line.text}
                baseSize={subtitleFontSize(look)}
                style={subtitleTextStyle(look)}
              />
            </View>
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

/** Tall enough for any two-line subtitle at export size (unscaled). */
const AREA_HEIGHT = 1000;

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
