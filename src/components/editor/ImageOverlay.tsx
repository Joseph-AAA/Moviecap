import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Animated,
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
type Grip = "scale";

/** Room (px) around a moving item for its × and name label. */
const EDGE = 40;
/** Finger movement (px) still counted as a tap. */
const TAP_SLOP = 6;

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/**
 * Images on the picture (above the blur, below text and subtitles). Touch
 * one and slide to move it at once (like subtitles, also while playing); a
 * tap (paused) or its bar on LAYERS picks it: the corner makes it bigger /
 * smaller (its shape is kept), × deletes.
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
  onSelect,
  onCommit,
  onDelete,
  onDraggingChange,
}: {
  layer: ImageLayer;
  rect: VideoContentRect;
  isActive: boolean;
  isEditing: boolean;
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

  // Where it sits on screen (px). Moving changes only this value (no
  // redraw per finger move); the new place is saved on release. Because
  // this value IS the position, nothing switches over on release (no blink).
  // (The box starts EDGE px above/left of it, so the × and the name label
  // that stick out stay inside it: Android ignores touches outside a box.)
  const placeOf = (l: Patch, r: VideoContentRect) => ({
    x: r.x + l.x * r.width - EDGE,
    y: r.y + l.y * r.height - EDGE,
  });
  const [pos] = useState(() => new Animated.ValueXY(placeOf(layer, rect)));
  const movingRef = useRef(false);
  const startPosRef = useRef({ x: 0, y: 0 });
  const place = placeOf(box, rect);
  useLayoutEffect(() => {
    if (!movingRef.current) pos.setValue({ x: place.x, y: place.y });
  }, [pos, place.x, place.y]);

  // eslint-disable-next-line react-hooks/refs
  const [moveResponder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { layer: l } = latest.current;
        movingRef.current = true;
        startPosRef.current = placeOf(l, latest.current.rect);
        startRef.current = { x: l.x, y: l.y, width: l.width };
        currentRef.current = startRef.current;
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const r = latest.current.rect;
        const s = startRef.current;
        const x = clamp(s.x + g.dx / Math.max(1, r.width), 0, 1 - s.width);
        const y = clamp(s.y + g.dy / Math.max(1, r.height), 0, 0.97);
        currentRef.current = { ...s, x, y };
        pos.setValue({
          x: startPosRef.current.x + (x - s.x) * r.width,
          y: startPosRef.current.y + (y - s.y) * r.height,
        });
      },
      onPanResponderRelease: (_, g) => {
        const { layer: l } = latest.current;
        const tap = Math.abs(g.dx) < TAP_SLOP && Math.abs(g.dy) < TAP_SLOP;
        // Only a tap shows the border and × (a drag just moves it).
        movingRef.current = false;
        if (tap) {
          pos.setValue(placeOf(l, latest.current.rect));
          latest.current.onSelect(l.id);
        } else {
          latest.current.onCommit(l.id, currentRef.current);
        }
        latest.current.onDraggingChange?.(false);
      },
      onPanResponderTerminate: () => {
        movingRef.current = false;
        pos.setValue(placeOf(latest.current.layer, latest.current.rect));
        latest.current.onDraggingChange?.(false);
      },
    }),
  );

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
        const s = startRef.current;
        const next = {
          ...s,
          width: clamp(s.width + dx, MIN_IMAGE_WIDTH, 1 - s.x),
        };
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
    scale: makeResponder("scale"),
  }));

  // Inside the moving box: positions are from its top-left corner.
  const left = EDGE;
  const top = EDGE;
  const width = box.width * rect.width;
  // The image keeps its own shape (the export scales it the same way).
  const height = width * layer.aspect;
  const color = LAYER_COLORS.image;

  return (
    <Animated.View
      pointerEvents="box-none"
      style={[
        StyleSheet.absoluteFill,
        { transform: pos.getTranslateTransform() },
      ]}
    >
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
        {/* One touch area (never swapped mid-drag): touch and slide. */}
        {(isActive || isEditing) && (
          <View
            {...moveResponder.panHandlers}
            accessibilityLabel={`Move ${imageName(layer)}`}
            style={[
              StyleSheet.absoluteFill,
              isEditing && {
                borderWidth: 2,
                borderColor: color,
                borderStyle: isActive ? "solid" : "dashed",
              },
            ]}
          />
        )}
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
                top: place.y + EDGE > 24 ? top - 24 : top + height + 4,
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
    </Animated.View>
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
