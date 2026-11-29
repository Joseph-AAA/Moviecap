import { useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

import { TEXT_REF_WIDTH, TextLayerBox } from "@/components/editor/layerText";
import type { VideoContentRect } from "@/components/editor/VideoPreview";
import {
  LAYER_COLORS,
  MAX_TEXT_SIZE,
  MIN_TEXT_SIZE,
  MIN_TEXT_WIDTH,
  textName,
} from "@/services/timeline/layers";
import type { TextLayer } from "@/types/edit";

type Patch = Pick<TextLayer, "x" | "y" | "width" | "size">;
type Grip = "move" | "width" | "scale";

/** Tall enough for any text at reference size (unscaled). */
const DRAW_AREA_HEIGHT = 3000;

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/**
 * Text layers on the picture (above the blur, below the Burmese
 * subtitles). Text shows while playing; tap it (paused) or its bar on the
 * LAYERS timeline to pick it: drag to move, the right handle changes the
 * width (text wraps), the corner makes it bigger/smaller, × deletes.
 */
export default function TextOverlay({
  texts,
  currentTime,
  rect,
  selectedId,
  isPlaying,
  onSelect,
  onCommit,
  onDelete,
  onDraggingChange,
}: {
  texts: TextLayer[];
  currentTime: number;
  rect: VideoContentRect;
  selectedId: string | null;
  isPlaying: boolean;
  onSelect: (id: string | null) => void;
  onCommit: (id: string, patch: Patch) => void;
  onDelete: (id: string) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  if (rect.width <= 0 || texts.length === 0) return null;
  const active = texts.filter(
    (t) => currentTime >= t.start && currentTime < t.end,
  );
  const selected = texts.find((t) => t.id === selectedId) ?? null;
  const shown =
    selected && !active.includes(selected) ? [...active, selected] : active;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Tapping the picture outside the text deselects it. */}
      {selected && (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => onSelect(null)}
        />
      )}
      {shown.map((t) => (
        <TextItem
          key={t.id}
          layer={t}
          rect={rect}
          isActive={active.includes(t)}
          isEditing={t.id === selectedId && !isPlaying}
          canSelect={!isPlaying}
          onSelect={onSelect}
          onCommit={onCommit}
          onDelete={onDelete}
          onDraggingChange={onDraggingChange}
        />
      ))}
    </View>
  );
}

function TextItem({
  layer,
  rect,
  isActive,
  isEditing,
  canSelect,
  onSelect,
  onCommit,
  onDelete,
  onDraggingChange,
}: {
  layer: TextLayer;
  rect: VideoContentRect;
  isActive: boolean;
  isEditing: boolean;
  canSelect: boolean;
  onSelect: (id: string | null) => void;
  onCommit: (id: string, patch: Patch) => void;
  onDelete: (id: string) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const [drag, setDrag] = useState<Patch | null>(null);
  const [refHeight, setRefHeight] = useState(0);
  const box = drag ?? layer;
  const scale = rect.width / TEXT_REF_WIDTH;

  const latest = useRef({ layer, rect, onSelect, onCommit, onDraggingChange });
  useEffect(() => {
    latest.current = { layer, rect, onSelect, onCommit, onDraggingChange };
  });
  const startRef = useRef<Patch>(layer);
  const currentRef = useRef<Patch>(layer);

  const makeResponder = (grip: Grip) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { layer: l } = latest.current;
        startRef.current = { x: l.x, y: l.y, width: l.width, size: l.size };
        currentRef.current = startRef.current;
        latest.current.onSelect(l.id);
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const r = latest.current.rect;
        const dx = g.dx / Math.max(1, r.width);
        const dy = g.dy / Math.max(1, r.height);
        const s = startRef.current;
        let next: Patch;
        if (grip === "move") {
          next = {
            ...s,
            x: clamp(s.x + dx, 0, 1 - s.width),
            y: clamp(s.y + dy, 0, 0.97),
          };
        } else if (grip === "width") {
          const width = clamp(s.width + dx, MIN_TEXT_WIDTH, 1 - s.x);
          next = { ...s, width };
        } else {
          // Corner: bigger/smaller as a whole (text and box together).
          const factor = clamp(
            (s.width + dx) / s.width,
            MIN_TEXT_SIZE / s.size,
            MAX_TEXT_SIZE / s.size,
          );
          const width = clamp(s.width * factor, MIN_TEXT_WIDTH, 1 - s.x);
          next = { ...s, width, size: s.size * (width / s.width) };
        }
        currentRef.current = next;
        setDrag(next);
      },
      onPanResponderRelease: () => {
        const { layer: l } = latest.current;
        latest.current.onCommit(l.id, currentRef.current);
        setDrag(null);
        latest.current.onDraggingChange?.(false);
      },
      onPanResponderTerminate: () => {
        setDrag(null);
        latest.current.onDraggingChange?.(false);
      },
    });
  // Refs are read only inside gesture callbacks; stable responders keep a
  // drag from being reset midway.
  // eslint-disable-next-line react-hooks/refs
  const [responders] = useState(() => ({
    move: makeResponder("move"),
    width: makeResponder("width"),
    scale: makeResponder("scale"),
  }));

  const left = rect.x + box.x * rect.width;
  const top = rect.y + box.y * rect.height;
  const width = box.width * rect.width;
  const height = refHeight * scale;
  const color = LAYER_COLORS.text;

  return (
    <>
      {/*
        Drawn at reference size, then scaled to the picture (like the
        export). Its parent is reference-sized and tall: Android cuts off
        whatever is outside a parent's box BEFORE scaling, so a small parent
        would hide the text.
      */}
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left,
          top,
          width: box.width * TEXT_REF_WIDTH,
          height: DRAW_AREA_HEIGHT,
        }}
      >
        <View
          style={{
            width: box.width * TEXT_REF_WIDTH,
            transformOrigin: "top left",
            transform: [{ scale }],
            opacity: isActive ? 1 : 0.45,
          }}
        >
          <TextLayerBox
            layer={{ ...layer, width: box.width, size: box.size }}
            onLayout={setRefHeight}
          />
        </View>
      </View>

      {/* Touch area: exactly the text's size on screen. */}
      <View
        style={{ position: "absolute", left, top, width, height }}
        pointerEvents="box-none"
      >
        {isEditing ? (
          <View
            {...responders.move.panHandlers}
            style={[
              StyleSheet.absoluteFill,
              {
                borderWidth: 2,
                borderColor: color,
                borderStyle: isActive ? "solid" : "dashed",
              },
            ]}
          />
        ) : canSelect && isActive ? (
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => onSelect(layer.id)}
            accessibilityLabel={`Select ${textName(layer)}`}
          />
        ) : null}
      </View>

      {isEditing && (
        <>
          <View
            pointerEvents="none"
            style={[
              styles.label,
              {
                backgroundColor: color,
                left,
                top: top > 24 ? top - 24 : top + height + 4,
              },
            ]}
          >
            <Text style={styles.labelText}>{textName(layer)}</Text>
          </View>
          {/* Right edge: width (the text wraps). */}
          <View
            {...responders.width.panHandlers}
            style={[
              styles.vHandleTouch,
              { left: left + width - 18, top: top + height / 2 - 22 },
            ]}
          >
            <View style={[styles.vHandle, { backgroundColor: color }]} />
          </View>
          {/* Bottom-right corner: bigger / smaller. */}
          <View
            {...responders.scale.panHandlers}
            style={[
              styles.cornerTouch,
              { left: left + width - 22, top: top + height - 22 },
            ]}
          >
            <View style={[styles.corner, { borderColor: color }]} />
          </View>
          <Pressable
            onPress={() => onDelete(layer.id)}
            hitSlop={10}
            style={[
              styles.closeButton,
              { left: left + width - 15, top: top - 15 },
            ]}
            accessibilityLabel={`Delete ${textName(layer)}`}
          >
            <Text style={styles.closeText}>×</Text>
          </Pressable>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  label: {
    position: "absolute",
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  labelText: { color: "#000", fontSize: 11, fontWeight: "800" },
  vHandleTouch: {
    position: "absolute",
    width: 36,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  vHandle: {
    width: 8,
    height: 26,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: "#000",
  },
  cornerTouch: {
    position: "absolute",
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  corner: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: "#fff",
    borderWidth: 3,
  },
  closeButton: {
    position: "absolute",
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#EF4444",
    borderWidth: 2,
    borderColor: "#FFFFFF",
  },
  closeText: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "900",
    lineHeight: 22,
  },
});
