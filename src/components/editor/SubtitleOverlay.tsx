import { useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

import FitSubtitleText from "@/components/editor/FitSubtitleText";
import type { VideoContentRect } from "@/components/editor/VideoPreview";
import {
  clampSubtitleY,
  DEFAULT_SUBTITLE_Y,
  SECOND_SUBTITLE_SCALE,
} from "@/services/dub/subtitleStyle";
import {
  clampSubtitleScale,
  DEFAULT_SUBTITLE_LOOK,
  subtitleScale,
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
  onResize,
  onDraggingChange,
}: {
  /** What to show when (long lines already split into parts). */
  cues: SubtitleCue[];
  currentTime: number;
  /** Freezes, slowed and cut parts of the voice (source times). */
  slowParts?: SlowPart[];
  rect: VideoContentRect;
  visible: boolean;
  /** The CC button (none: the Dub panel's switches decide instead). */
  onToggle?: () => void;
  /** Where the subtitles' bottom edge sits, as a fraction of the picture height. */
  bottomY?: number;
  /** Size, colour and box chosen for the subtitles. */
  look?: SubtitleLook;
  /** Save the new position (on release). */
  onMove?: (bottomY: number) => void;
  /** Save a new size from the corner handle (× Medium, on release). */
  onResize?: (scale: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const [dragY, setDragY] = useState<number | null>(null);
  const shownY = dragY ?? bottomY;

  // Tapped: a dashed frame with a corner handle to make it bigger/smaller.
  const [selected, setSelected] = useState(false);
  // While the corner is dragged: the size change so far (1 = none).
  const [resize, setResize] = useState<number | null>(null);
  const sizeNow = subtitleScale(look);

  const latest = useRef({
    rect,
    bottomY,
    onMove,
    onResize,
    onDraggingChange,
    sizeNow,
  });
  useEffect(() => {
    latest.current = {
      rect,
      bottomY,
      onMove,
      onResize,
      onDraggingChange,
      sizeNow,
    };
  });
  const startRef = useRef(bottomY);
  const currentRef = useRef(bottomY);
  const movedRef = useRef(false);
  const resizeRef = useRef(1);

  // The frame goes away by itself a few seconds after the last touch.
  useEffect(() => {
    if (!selected || resize !== null) return;
    const timer = setTimeout(() => setSelected(false), SELECTED_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [selected, resize, dragY]);

  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() => {
    const finish = () => {
      // A tap (no move): show or hide the frame. A drag: the new place.
      if (movedRef.current) latest.current.onMove?.(currentRef.current);
      else setSelected((on) => !on);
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
        movedRef.current = false;
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        if (Math.abs(g.dy) > TAP_SLOP || Math.abs(g.dx) > TAP_SLOP)
          movedRef.current = true;
        if (!movedRef.current) return;
        const h = Math.max(1, latest.current.rect.height);
        const next = clampSubtitleY(startRef.current + g.dy / h);
        currentRef.current = next;
        setDragY(next);
      },
      onPanResponderRelease: finish,
      onPanResponderTerminate: finish,
    });
  });

  // The corner handle: drag right/down = bigger, left/up = smaller.
  // eslint-disable-next-line react-hooks/refs
  const [cornerResponder] = useState(() => {
    const finish = () => {
      const { sizeNow: size, onResize: save } = latest.current;
      save?.(clampSubtitleScale(size * resizeRef.current));
      setResize(null);
      latest.current.onDraggingChange?.(false);
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        resizeRef.current = 1;
        setResize(1);
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const size = latest.current.sizeNow;
        const wanted = size * (1 + (g.dx + g.dy) / RESIZE_PIXELS);
        resizeRef.current = clampSubtitleScale(wanted) / size;
        setResize(resizeRef.current);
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
  // Exactly the export's proportions (font = 5.3% of the 94%-wide area),
  // so the preview wraps and splits the same way as the exported video.
  const scale = (rect.width * 0.94) / SUBTITLE_REF_WIDTH;
  // ...times the corner handle's zoom (the same words on each line).
  const zoomed = scale * sizeNow;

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
              transform: [{ scale: zoomed }],
            }}
          >
            <View
              {...responder.panHandlers}
              style={[
                (dragY !== null || selected) && styles.dragging,
                selected && { borderWidth: 1.5 / zoomed },
                resize !== null && {
                  transformOrigin: "bottom",
                  transform: [{ scale: resize }],
                },
              ]}
            >
              <FitSubtitleText
                key={line.text}
                text={line.text}
                baseSize={subtitleFontSize(look)}
                style={subtitleTextStyle(look)}
              />
              {line.second ? (
                <FitSubtitleText
                  key={`2|${line.second}`}
                  text={line.second}
                  baseSize={subtitleFontSize(look) * SECOND_SUBTITLE_SCALE}
                  style={[subtitleTextStyle(look), styles.second]}
                />
              ) : null}
              {selected && onResize && (
                <View
                  {...cornerResponder.panHandlers}
                  hitSlop={12 / zoomed}
                  accessibilityLabel="Make the subtitles bigger or smaller"
                  style={[
                    styles.corner,
                    {
                      width: CORNER / zoomed,
                      height: CORNER / zoomed,
                      right: -CORNER / zoomed / 2,
                      bottom: -CORNER / zoomed / 2,
                      borderRadius: CORNER / zoomed / 2,
                      borderWidth: 2 / zoomed,
                    },
                  ]}
                />
              )}
            </View>
          </View>
        </View>
      )}

      {onToggle && (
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
      )}
    </View>
  );
}

/** Tall enough for any two-line subtitle at export size (unscaled). */
const AREA_HEIGHT = 1000;
/** A touch that moves less than this (px) is a tap. */
const TAP_SLOP = 6;
/** Dragging the corner this far (px, right + down) doubles the size. */
const RESIZE_PIXELS = 160;
/** The corner handle's size on screen (px). */
const CORNER = 22;
/** The frame hides itself this long after the last touch. */
const SELECTED_SECONDS = 5;

const styles = StyleSheet.create({
  subtitleArea: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "flex-end",
  },
  // The 2nd subtitle: a small gap under the main one.
  second: { marginTop: 4 },
  corner: {
    position: "absolute",
    backgroundColor: "#FFFFFF",
    borderColor: "#000000",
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
