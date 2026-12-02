import {
  useEffect,
  useRef,
  useState,
  type ComponentRef,
  type RefObject,
} from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

import { liveBlur, liveBlurSettings } from "@/components/editor/liveBlur";
import type { VideoContentRect } from "@/components/editor/VideoPreview";
import {
  activeBlursAt,
  blurColor,
  blurName,
  clampBox,
} from "@/services/timeline/blur";
import type { BlurRegion } from "@/types/edit";

type Box = Pick<BlurRegion, "x" | "y" | "width" | "height">;
type Edge = "move" | "left" | "right" | "top" | "bottom";

interface BlurOverlayProps {
  blurs: BlurRegion[];
  currentTime: number;
  rect: VideoContentRect;
  selectedId: string | null;
  isPlaying: boolean;
  /** The video view to blur live (null: this build has no live blur). */
  blurTarget: RefObject<ComponentRef<typeof View> | null> | null;
  onSelect: (id: string | null) => void;
  onCommit: (id: string, box: Box) => void;
  onDelete: (id: string) => void;
  /** True while a box is being dragged (so the page doesn't scroll). */
  onDraggingChange?: (dragging: boolean) => void;
}

/**
 * Blur drawn LIVE on the video picture (no rendering needed). Blurs active
 * at the playhead are just blurred, with no border. Tap a blur (while
 * paused) — or pick it on the blur timeline — to show its border, handles
 * and a big × to delete it; pressing play hides them. Tap empty space to
 * deselect.
 */
export default function BlurOverlay({
  blurs,
  currentTime,
  rect,
  selectedId,
  isPlaying,
  blurTarget,
  onSelect,
  onCommit,
  onDelete,
  onDraggingChange,
}: BlurOverlayProps) {
  // Pressing play puts the blur away: the border shows again only when a
  // blur is picked on the blur timeline.
  const onSelectRef = useRef(onSelect);
  useEffect(() => {
    onSelectRef.current = onSelect;
  });
  useEffect(() => {
    if (isPlaying) onSelectRef.current(null);
  }, [isPlaying]);

  if (rect.width <= 0 || blurs.length === 0) return null;

  const active = activeBlursAt(blurs, currentTime);
  const selected = blurs.find((b) => b.id === selectedId) ?? null;
  const shown =
    selected && !active.includes(selected) ? [...active, selected] : active;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
      {/* Tapping the picture outside the boxes deselects. */}
      {selected && (
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => onSelect(null)}
        />
      )}

      {shown.map((blur) => (
        <BlurBox
          key={blur.id}
          blur={blur}
          rect={rect}
          isSelected={blur.id === selectedId}
          isEditing={blur.id === selectedId && !isPlaying}
          canSelect={!isPlaying}
          isActive={active.includes(blur)}
          blurTarget={blurTarget}
          onSelect={onSelect}
          onCommit={onCommit}
          onDelete={onDelete}
          onDraggingChange={onDraggingChange}
        />
      ))}
    </View>
  );
}

function BlurBox({
  blur,
  rect,
  isSelected,
  isEditing,
  canSelect,
  isActive,
  blurTarget,
  onSelect,
  onCommit,
  onDelete,
  onDraggingChange,
}: {
  blur: BlurRegion;
  rect: VideoContentRect;
  isSelected: boolean;
  isEditing: boolean;
  /** Paused: tapping the blur selects it. */
  canSelect: boolean;
  isActive: boolean;
  blurTarget: RefObject<ComponentRef<typeof View> | null> | null;
  onSelect: (id: string | null) => void;
  onCommit: (id: string, box: Box) => void;
  onDelete: (id: string) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  // While a finger is down, the box follows it locally; saved on release.
  const [dragBox, setDragBox] = useState<Box | null>(null);
  const box = dragBox ?? blur;
  const color = blurColor(blur);

  // Latest values for the (stable) gesture handlers.
  const latest = useRef({ blur, rect, onSelect, onCommit, onDraggingChange });
  useEffect(() => {
    latest.current = { blur, rect, onSelect, onCommit, onDraggingChange };
  });
  const startRef = useRef<Box>(blur);
  const currentRef = useRef<Box>(blur);

  const makeResponder = (edge: Edge) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { blur: b, onSelect: select } = latest.current;
        startRef.current = { x: b.x, y: b.y, width: b.width, height: b.height };
        currentRef.current = startRef.current;
        select(b.id);
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const { rect: r } = latest.current;
        const dx = g.dx / Math.max(1, r.width);
        const dy = g.dy / Math.max(1, r.height);
        const s = startRef.current;
        // Each edge changes ONE direction only (no proportional resize).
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
        // Keep the opposite edge still when a resize hits the minimum size.
        const clamped = clampBox(next);
        if (edge === "left")
          clamped.x = Math.min(clamped.x, s.x + s.width - clamped.width);
        if (edge === "top")
          clamped.y = Math.min(clamped.y, s.y + s.height - clamped.height);
        currentRef.current = clamped;
        setDragBox(clamped);
      },
      onPanResponderRelease: () => {
        const { blur: b, onCommit: commit } = latest.current;
        commit(b.id, currentRef.current);
        setDragBox(null);
        latest.current.onDraggingChange?.(false);
      },
      onPanResponderTerminate: () => {
        setDragBox(null);
        latest.current.onDraggingChange?.(false);
      },
    });

  // Refs are read only inside gesture callbacks (on touch), never while
  // rendering; stable responders are needed so a drag isn't reset midway.
  // eslint-disable-next-line react-hooks/refs
  const [responders] = useState(() => ({
    move: makeResponder("move"),
    left: makeResponder("left"),
    right: makeResponder("right"),
    top: makeResponder("top"),
    bottom: makeResponder("bottom"),
  }));

  const left = rect.x + box.x * rect.width;
  const top = rect.y + box.y * rect.height;
  const width = box.width * rect.width;
  const height = box.height * rect.height;
  const labelAbove = top > 24;

  const live = liveBlurSettings(blur.intensity);

  // The label, × and handles are drawn OUTSIDE the box, as siblings on the
  // picture (not children of the box): Android only delivers touches inside
  // a view's own bounds, so controls hanging outside the box were hard to tap.
  return (
    <>
      <View
        style={[styles.box, { left, top, width, height }]}
        pointerEvents="box-none"
      >
        {/* The blur itself (only while this blur is on at the playhead). */}
        {isActive && (
          <View
            style={[StyleSheet.absoluteFill, styles.fillClip]}
            pointerEvents="none"
          >
            {liveBlur && blurTarget ? (
              <liveBlur.BlurView
                blurTarget={blurTarget}
                // Blurs on every Android version (the "Sdk31Plus" method
                // shows only a dark box on Android 11 and older).
                blurMethod="dimezisBlurView"
                intensity={live.intensity}
                blurReductionFactor={live.reductionFactor}
                tint="dark"
                style={StyleSheet.absoluteFill}
              />
            ) : (
              // Older app build without live blur: a frosted box shows where.
              <View style={[StyleSheet.absoluteFill, styles.frosted]} />
            )}
          </View>
        )}

        {isEditing ? (
          // Body of the picked blur: drag to move.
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
          // Tap a blur to pick it (shows border, handles and ×).
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => onSelect(blur.id)}
            accessibilityLabel={`Select ${blurName(blur)}`}
          />
        ) : null}

        {isEditing && !isActive && (
          <Text numberOfLines={1} style={styles.inactiveHint}>
            not at this time
          </Text>
        )}
      </View>

      {isEditing && (
        <>
          {/* Name tag above (or inside, near the top edge) the box. */}
          <View
            pointerEvents="none"
            style={[
              styles.label,
              {
                backgroundColor: color,
                left,
                top: labelAbove ? top - 24 : top + 4,
              },
            ]}
          >
            <Text style={styles.labelText}>{blurName(blur)}</Text>
          </View>

          {/* Edge handles: one direction each. */}
          <View
            {...responders.left.panHandlers}
            style={[
              styles.vHandleTouch,
              { left: left - 18, top: top + height / 2 - 22 },
            ]}
          >
            <View style={[styles.vHandle, { backgroundColor: color }]} />
          </View>
          <View
            {...responders.right.panHandlers}
            style={[
              styles.vHandleTouch,
              { left: left + width - 18, top: top + height / 2 - 22 },
            ]}
          >
            <View style={[styles.vHandle, { backgroundColor: color }]} />
          </View>
          <View
            {...responders.top.panHandlers}
            style={[
              styles.hHandleTouch,
              { left: left + width / 2 - 22, top: top - 18 },
            ]}
          >
            <View style={[styles.hHandle, { backgroundColor: color }]} />
          </View>
          <View
            {...responders.bottom.panHandlers}
            style={[
              styles.hHandleTouch,
              { left: left + width / 2 - 22, top: top + height - 18 },
            ]}
          >
            <View style={[styles.hHandle, { backgroundColor: color }]} />
          </View>

          {/* Big round × at the top-right corner: one tap deletes. */}
          <Pressable
            onPress={() => onDelete(blur.id)}
            hitSlop={10}
            style={[
              styles.closeButton,
              { left: left + width - 15, top: top - 15 },
            ]}
            accessibilityLabel={`Delete ${blurName(blur)}`}
          >
            <Text style={styles.closeText}>×</Text>
          </Pressable>
        </>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  box: { position: "absolute" },
  fillClip: { overflow: "hidden" },
  frosted: { backgroundColor: "rgba(255,255,255,0.32)" },
  label: {
    position: "absolute",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 6,
  },
  labelText: { color: "#000", fontSize: 11, fontWeight: "800" },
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
  inactiveHint: {
    position: "absolute",
    alignSelf: "center",
    top: "50%",
    marginTop: -8,
    color: "#fff",
    fontSize: 10,
    backgroundColor: "rgba(0,0,0,0.6)",
    paddingHorizontal: 6,
    borderRadius: 4,
  },
  vHandleTouch: {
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
  hHandleTouch: {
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
