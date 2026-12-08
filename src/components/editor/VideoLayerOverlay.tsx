/* eslint-disable react-hooks/immutability -- expo-video players are controlled by setting their properties. */
import { useVideoPlayer, VideoView } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

import { usePlayerRepair } from "@/components/editor/usePlayerRepair";
import type { VideoContentRect } from "@/components/editor/VideoPreview";
import {
  LAYER_COLORS,
  MIN_IMAGE_WIDTH,
  videoName,
} from "@/services/timeline/layers";
import {
  borderPixels,
  cropLayout,
  logoAspect,
  panCrop,
} from "@/services/timeline/logoShape";
import { clipTime, type SlowPart } from "@/services/timeline/stretch";
import type { LogoCrop, VideoLayer } from "@/types/edit";

type Patch = Pick<VideoLayer, "x" | "y" | "width">;

/**
 * How far a clip may drift before it is snapped back: tight when paused
 * (the right frame shows), loose while playing (constant re-seeking would
 * keep a slow phone from ever catching up).
 */
const MAX_DRIFT = 0.3;
const MAX_DRIFT_PLAYING = 1.0;
type Grip = "move" | "scale";

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

/**
 * Other videos on the picture (picture-in-picture), above the blur and
 * below images, text and subtitles. Each plays in step with the main video
 * during its time. Tap one (paused) or its bar on LAYERS to pick it: drag
 * to move, the corner makes it bigger/smaller (shape kept), × deletes.
 */
export default function VideoLayerOverlay({
  videos: images,
  currentTime,
  rect,
  selectedId,
  isPlaying,
  speed = 1,
  slowParts,
  onSelect,
  onCommit,
  onCrop,
  adjustId,
  onDelete,
  onDraggingChange,
}: {
  videos: VideoLayer[];
  currentTime: number;
  rect: VideoContentRect;
  selectedId: string | null;
  isPlaying: boolean;
  /** Whole-video speed (1 = normal). */
  speed?: number;
  /** ✂ Cut to voice: the clip plays on over the cuts. */
  slowParts?: SlowPart[];
  onSelect: (id: string | null) => void;
  onCommit: (id: string, patch: Patch) => void;
  /** ✋ The part shown inside a ▢ / ◯ logo was dragged. */
  onCrop?: (id: string, crop: LogoCrop) => void;
  /** This logo is in "✋ Move picture inside" mode: drags move the picture. */
  adjustId?: string | null;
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
          key={`${i.id}-${i.uri}`}
          layer={i}
          rect={rect}
          currentTime={currentTime}
          isPlaying={isPlaying}
          speed={speed}
          slowParts={slowParts}
          isActive={active.includes(i)}
          isEditing={i.id === selectedId && !isPlaying}
          canSelect={!isPlaying}
          onSelect={onSelect}
          onCommit={onCommit}
          onCrop={onCrop}
          adjusting={i.id === adjustId && i.id === selectedId}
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
  currentTime,
  isPlaying,
  speed,
  slowParts,
  isActive,
  isEditing,
  canSelect,
  onSelect,
  onCommit,
  onCrop,
  adjusting,
  onDelete,
  onDraggingChange,
}: {
  layer: VideoLayer;
  rect: VideoContentRect;
  currentTime: number;
  isPlaying: boolean;
  speed: number;
  slowParts?: SlowPart[];
  isActive: boolean;
  isEditing: boolean;
  canSelect: boolean;
  onSelect: (id: string | null) => void;
  onCommit: (id: string, patch: Patch) => void;
  onCrop?: (id: string, crop: LogoCrop) => void;
  adjusting: boolean;
  onDelete: (id: string) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  // ✋ The picture inside the shape while it is dragged.
  const [cropDrag, setCropDrag] = useState<LogoCrop | null>(null);
  const [drag, setDrag] = useState<Patch | null>(null);
  const box = drag ?? layer;

  // The clip plays in step with the main video during its time.
  const player = useVideoPlayer(layer.uri, (p) => {
    p.loop = false;
  });
  const fileTime = Math.max(
    0,
    Math.min(
      layer.fileDuration,
      layer.offset + clipTime(slowParts, layer.start, currentTime),
    ),
  );
  useEffect(() => {
    player.volume = layer.hasAudio ? Math.max(0, Math.min(1, layer.volume)) : 0;
    player.muted = !layer.hasAudio || layer.volume <= 0;
  }, [player, layer.volume, layer.hasAudio]);
  useEffect(() => {
    player.preservesPitch = true;
    player.playbackRate = speed;
  }, [player, speed]);
  const shouldPlay = isPlaying && isActive;
  usePlayerRepair(player, layer.uri, {
    onReady: () => {
      player.currentTime = fileTime;
      if (shouldPlay) player.play();
    },
  });
  useEffect(() => {
    player.currentTime = fileTime;
    if (shouldPlay) player.play();
    else player.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, shouldPlay]);
  useEffect(() => {
    // Seeks, scrubbing, drift (paused: shows the right frame).
    const limit = shouldPlay ? MAX_DRIFT_PLAYING : MAX_DRIFT;
    if (Math.abs(player.currentTime - fileTime) > limit)
      player.currentTime = fileTime;
  }, [player, fileTime, shouldPlay]);

  const latest = useRef({
    layer,
    rect,
    onSelect,
    onCommit,
    onCrop,
    adjusting,
    onDraggingChange,
  });
  useEffect(() => {
    latest.current = {
      layer,
      rect,
      onSelect,
      onCommit,
      onCrop,
      adjusting,
      onDraggingChange,
    };
  });
  const cropStartRef = useRef<LogoCrop | null>(null);
  const cropCurrentRef = useRef<LogoCrop | null>(null);
  const startRef = useRef<Patch>(layer);
  const currentRef = useRef<Patch>(layer);

  const makeResponder = (grip: Grip) =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { layer: l } = latest.current;
        cropStartRef.current = l.crop ?? null;
        cropCurrentRef.current = null;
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
        if (grip === "move" && latest.current.adjusting) {
          // ✋ Move the picture inside the shape (the logo stays put).
          const l = latest.current.layer;
          const w = l.width * r.width;
          const next = panCrop(
            cropStartRef.current,
            l.aspect,
            Math.max(1, w - 2 * borderPixels(w, l.border)),
            g.dx,
            g.dy,
          );
          cropCurrentRef.current = next;
          setCropDrag(next);
          return;
        }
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
        const id = latest.current.layer.id;
        if (cropCurrentRef.current) {
          latest.current.onCrop?.(id, cropCurrentRef.current);
          setCropDrag(null);
          latest.current.onDraggingChange?.(false);
          return;
        }
        latest.current.onCommit(id, currentRef.current);
        setDrag(null);
        latest.current.onDraggingChange?.(false);
      },
      onPanResponderTerminate: () => {
        setDrag(null);
        setCropDrag(null);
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
  // Its own shape, or a ▢ / ◯ cut from the middle (the export does the same).
  const height = width * logoAspect(layer.aspect, layer.shape);
  const cut = layer.shape === "square" || layer.shape === "circle";
  const ring = borderPixels(width, layer.border);
  const color = LAYER_COLORS.video;

  return (
    <>
      <View
        style={{ position: "absolute", left, top, width, height }}
        pointerEvents="box-none"
      >
        <View
          pointerEvents="none"
          style={{
            width,
            height,
            opacity: isActive ? 1 : 0.45,
            overflow: "hidden",
            borderRadius: layer.shape === "circle" ? width / 2 : 0,
            // Inside the logo's size, like the export.
            borderWidth: ring,
            borderColor: layer.border?.color ?? "transparent",
          }}
        >
          <VideoView
            player={player}
            style={
              cut
                ? {
                    // The chosen part fills the box; the rest is clipped.
                    position: "absolute",
                    ...cropLayout(
                      layer.aspect,
                      Math.max(1, width - 2 * ring),
                      cropDrag ?? layer.crop,
                    ),
                  }
                : { flex: 1, width: "100%" }
            }
            contentFit="fill"
            nativeControls={false}
            allowsPictureInPicture={false}
            surfaceType="textureView"
          />
        </View>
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
            accessibilityLabel={`Select ${videoName(layer)}`}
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
            <Text style={styles.labelText}>{videoName(layer)}</Text>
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
            accessibilityLabel={`Delete ${videoName(layer)}`}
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
