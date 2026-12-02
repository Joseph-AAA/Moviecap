/**
 * Resize / move the main video's box or the background's box on the
 * preview: drag the inside to move, each edge handle changes ONE side
 * only (width or height, not proportional). The box follows the finger
 * (`onChange(box, false)`) and is saved on release (`onChange(box, true)`).
 */
import { useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

import type { VideoContentRect } from "@/components/editor/VideoPreview";
import { clampBox } from "@/services/timeline/background";
import type { Box } from "@/types/edit";

type Edge = "move" | "left" | "right" | "top" | "bottom";

export default function BackgroundBoxOverlay({
  box,
  rect,
  label,
  color,
  onChange,
  onDone,
  onDraggingChange,
}: {
  box: Box;
  /** The whole picture on screen. */
  rect: VideoContentRect;
  label: string;
  color: string;
  onChange: (box: Box, final: boolean) => void;
  onDone: () => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const [dragBox, setDragBox] = useState<Box | null>(null);
  const shown = dragBox ?? box;

  const latest = useRef({ box, rect, onChange, onDraggingChange });
  useEffect(() => {
    latest.current = { box, rect, onChange, onDraggingChange };
  });
  const startRef = useRef<Box>(box);
  const currentRef = useRef<Box>(box);

  const makeResponder = (edge: Edge) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startRef.current = { ...latest.current.box };
        currentRef.current = startRef.current;
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const r = latest.current.rect;
        const dx = g.dx / Math.max(1, r.width);
        const dy = g.dy / Math.max(1, r.height);
        const s = startRef.current;
        const next =
          edge === "move"
            ? { ...s, x: s.x + dx, y: s.y + dy }
            : edge === "left"
              ? { ...s, x: s.x + dx, width: s.width - dx }
              : edge === "right"
                ? { ...s, width: s.width + dx }
                : edge === "top"
                  ? { ...s, y: s.y + dy, height: s.height - dy }
                  : { ...s, height: s.height + dy };
        const clamped = clampBox(next);
        // Keep the opposite edge still when a resize hits the minimum size.
        if (edge === "left")
          clamped.x = Math.min(clamped.x, s.x + s.width - clamped.width);
        if (edge === "top")
          clamped.y = Math.min(clamped.y, s.y + s.height - clamped.height);
        currentRef.current = clamped;
        setDragBox(clamped);
        latest.current.onChange(clamped, false);
      },
      onPanResponderRelease: () => {
        latest.current.onChange(currentRef.current, true);
        setDragBox(null);
        latest.current.onDraggingChange?.(false);
      },
      onPanResponderTerminate: () => {
        latest.current.onChange(startRef.current, true);
        setDragBox(null);
        latest.current.onDraggingChange?.(false);
      },
    });
  // Refs are read only inside gesture callbacks; stable responders keep a
  // drag from being reset midway.
  // eslint-disable-next-line react-hooks/refs
  const [responders] = useState(() => ({
    move: makeResponder("move"),
    left: makeResponder("left"),
    right: makeResponder("right"),
    top: makeResponder("top"),
    bottom: makeResponder("bottom"),
  }));

  const left = rect.x + shown.x * rect.width;
  const top = rect.y + shown.y * rect.height;
  const width = shown.width * rect.width;
  const height = shown.height * rect.height;
  // Handles stay on screen when the box reaches past the picture.
  const midX = Math.min(
    Math.max(left + width / 2, rect.x + 22),
    rect.x + rect.width - 22,
  );
  const midY = Math.min(
    Math.max(top + height / 2, rect.y + 22),
    rect.y + rect.height - 22,
  );

  return (
    <>
      <View
        {...responders.move.panHandlers}
        style={[styles.box, { left, top, width, height, borderColor: color }]}
      />
      <View
        pointerEvents="box-none"
        style={[
          styles.label,
          {
            backgroundColor: color,
            left: Math.max(rect.x, left),
            top: Math.max(rect.y, top) + 4,
          },
        ]}
      >
        <Text style={styles.labelText}>{label}</Text>
        <Pressable onPress={onDone} hitSlop={10} accessibilityLabel="Done">
          <Text style={styles.labelText}>✓</Text>
        </Pressable>
      </View>
      <View
        {...responders.left.panHandlers}
        style={[styles.vTouch, { left: left - 18, top: midY - 22 }]}
      >
        <View style={[styles.vHandle, { backgroundColor: color }]} />
      </View>
      <View
        {...responders.right.panHandlers}
        style={[styles.vTouch, { left: left + width - 18, top: midY - 22 }]}
      >
        <View style={[styles.vHandle, { backgroundColor: color }]} />
      </View>
      <View
        {...responders.top.panHandlers}
        style={[styles.hTouch, { left: midX - 22, top: top - 18 }]}
      >
        <View style={[styles.hHandle, { backgroundColor: color }]} />
      </View>
      <View
        {...responders.bottom.panHandlers}
        style={[styles.hTouch, { left: midX - 22, top: top + height - 18 }]}
      >
        <View style={[styles.hHandle, { backgroundColor: color }]} />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  box: { position: "absolute", borderWidth: 2, borderStyle: "dashed" },
  label: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  labelText: { color: "#000", fontSize: 12, fontWeight: "800" },
  vTouch: {
    position: "absolute",
    width: 36,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  vHandle: {
    width: 8,
    height: 28,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#000",
  },
  hTouch: {
    position: "absolute",
    width: 44,
    height: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  hHandle: {
    width: 28,
    height: 8,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#000",
  },
});
