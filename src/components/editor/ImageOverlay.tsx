import { useEffect, useRef, useState } from "react";
import {
  Image,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import type { VideoContentRect } from "@/components/editor/VideoPreview";
import {
  imageName,
  LAYER_COLORS,
  MIN_IMAGE_WIDTH,
} from "@/services/timeline/layers";
import type { ImageLayer } from "@/types/edit";

type Patch = Pick<ImageLayer, "x" | "y" | "width">;
type Grip = "move" | "scale";

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/**
 * Images on the picture (above the blur, below text and subtitles). Tap
 * one (paused) or its bar on LAYERS to pick it: drag to move, the corner
 * makes it bigger/smaller (its shape is kept), × deletes.
 */
export default function ImageOverlay({
  images,
  currentTime,
  rect,
  selectedId,
  isPlaying,
  onSelect,
  onCommit,
  onDelete,
  onDraggingChange,
}: {
  images: ImageLayer[];
  currentTime: number;
  rect: VideoContentRect;
  selectedId: string | null;
  isPlaying: boolean;
  onSelect: (id: string | null) => void;
  onCommit: (id: string, patch: Patch) => void;
  onDelete: (id: string) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  if (rect.width <= 0 || images.length === 0) return null;
  const active = images.filter(
    (i) => currentTime >= i.start && currentTime < i.end,
  );
  const selected = images.find((i) => i.id === selectedId) ?? null;
  const shown =
    selected && !active.includes(selected) ? [...active, selected] : active;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {selected && (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => onSelect(null)}
        />
      )}
      {shown.map((i) => (
        <ImageItem
          key={i.id}
          layer={i}
          rect={rect}
          isActive={active.includes(i)}
          isEditing={i.id === selectedId && !isPlaying}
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

function ImageItem({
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
  layer: ImageLayer;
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
  const box = drag ?? layer;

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
        startRef.current = { x: l.x, y: l.y, width: l.width };
        currentRef.current = startRef.current;
        latest.current.onSelect(l.id);
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const r = latest.current.rect;
        const dx = g.dx / Math.max(1, r.width);
        const dy = g.dy / Math.max(1, r.height);
        const s = startRef.current;
        const next =
          grip === "move"
            ? {
                ...s,
                x: clamp(s.x + dx, 0, 1 - s.width),
                y: clamp(s.y + dy, 0, 0.97),
              }
            : { ...s, width: clamp(s.width + dx, MIN_IMAGE_WIDTH, 1 - s.x) };
        currentRef.current = next;
        setDrag(next);
      },
      onPanResponderRelease: () => {
        latest.current.onCommit(latest.current.layer.id, currentRef.current);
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
    scale: makeResponder("scale"),
  }));

  const left = rect.x + box.x * rect.width;
  const top = rect.y + box.y * rect.height;
  const width = box.width * rect.width;
  // The image keeps its own shape (the export scales it the same way).
  const height = width * layer.aspect;
  const color = LAYER_COLORS.image;

  return (
    <>
      <View
        style={{ position: "absolute", left, top, width, height }}
        pointerEvents="box-none"
      >
        <Image
          source={{ uri: layer.uri }}
          style={{
            width,
            height,
            opacity: layer.opacity * (isActive ? 1 : 0.45),
          }}
          resizeMode="stretch"
        />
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
            accessibilityLabel={`Select ${imageName(layer)}`}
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
            <Text style={styles.labelText}>{imageName(layer)}</Text>
          </View>
          {/* Bottom-right corner: bigger / smaller (shape kept). */}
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
            accessibilityLabel={`Delete ${imageName(layer)}`}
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
