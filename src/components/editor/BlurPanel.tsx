import { useEffect, useRef, useState } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import {
  BLUR_STRENGTHS,
  blurColor,
  blurLaneCount,
  blurLanes,
  blurName,
  clampTimes,
} from "@/services/timeline/blur";
import type { BlurRegion } from "@/types/edit";

const ROW_HEIGHT = 30;
const ROW_GAP = 4;

interface BlurPanelProps {
  /**
   * "tools": the Blur Tool card (button + strength), shown with the other
   * tool cards. "timeline": the blur bars, shown above the trim timeline.
   */
  part: "tools" | "timeline";
  blurs: BlurRegion[];
  duration: number;
  currentTime: number;
  selectedId: string | null;
  disabled?: boolean;
  onAdd: () => void;
  onSelect: (id: string | null) => void;
  onChangeTimes: (id: string, start: number, end: number) => void;
  onChangeIntensity: (id: string, intensity: number) => void;
  /** True while a bar end is being dragged (so the page doesn't scroll). */
  onDraggingChange?: (dragging: boolean) => void;
}

/**
 * Blur Tool card (button + strength for the selected blur), or the blur timeline:
 * one bar per blur (lane-packed: blurs that don't overlap in time share a
 * row). Drag a bar's ends to set when it starts and stops.
 */
export default function BlurPanel({
  part,
  blurs,
  duration,
  currentTime,
  selectedId,
  disabled,
  onAdd,
  onSelect,
  onChangeTimes,
  onChangeIntensity,
  onDraggingChange,
}: BlurPanelProps) {
  const [width, setWidth] = useState(0);
  const lanes = blurLanes(blurs);
  const rows = blurLaneCount(blurs);
  const selected = blurs.find((b) => b.id === selectedId) ?? null;

  if (part === "tools") {
    return (
      <View style={styles.card}>
        <View style={styles.cardHeader}>
          <Text style={styles.title}>BLUR</Text>
          <View style={styles.countBadge}>
            <Text style={styles.countText}>
              {blurs.length === 0
                ? "OFF"
                : `${blurs.length} BLUR${blurs.length > 1 ? "S" : ""}`}
            </Text>
          </View>
        </View>
        <Pressable
          onPress={onAdd}
          disabled={disabled}
          style={[styles.toolButton, disabled && { opacity: 0.5 }]}
          accessibilityLabel="Add a blur"
        >
          <Text style={styles.toolButtonText}>▦ Blur Tool</Text>
        </Pressable>

        <Text style={styles.hint}>
          {blurs.length === 0
            ? "Hide subtitles, logos or faces. Each tap adds a box on the video."
            : selected
              ? `${blurName(selected)} strength:`
              : "Tap a box or bar to change its strength."}
        </Text>

        {selected && (
          <View style={styles.strengthRow}>
            {BLUR_STRENGTHS.map((s) => {
              const isOn = selected.intensity === s.intensity;
              return (
                <Pressable
                  key={s.label}
                  onPress={() => onChangeIntensity(selected.id, s.intensity)}
                  style={[
                    styles.chip,
                    isOn && {
                      borderColor: blurColor(selected),
                      backgroundColor: "rgba(255,255,255,0.12)",
                    },
                  ]}
                >
                  <Text style={[styles.chipText, isOn && { color: C.text }]}>
                    {s.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </View>
    );
  }

  if (blurs.length === 0 || duration <= 0) return null;

  return (
    <View style={styles.container}>
      <>
        <Text style={styles.title}>BLUR TIMELINE</Text>
        <View
          style={[
            styles.track,
            { height: rows * ROW_HEIGHT + (rows - 1) * ROW_GAP },
          ]}
          onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        >
          {width > 0 &&
            blurs.map((blur) => (
              <BlurBar
                key={blur.id}
                blur={blur}
                row={lanes[blur.id] ?? 0}
                width={width}
                duration={duration}
                isSelected={blur.id === selectedId}
                onSelect={onSelect}
                onChangeTimes={onChangeTimes}
                onDraggingChange={onDraggingChange}
              />
            ))}

          {/* Playhead */}
          {width > 0 && (
            <View
              pointerEvents="none"
              style={[
                styles.playhead,
                { left: (currentTime / duration) * width - 1 },
              ]}
            />
          )}
        </View>
      </>
    </View>
  );
}

function BlurBar({
  blur,
  row,
  width,
  duration,
  isSelected,
  onSelect,
  onChangeTimes,
  onDraggingChange,
}: {
  blur: BlurRegion;
  row: number;
  width: number;
  duration: number;
  isSelected: boolean;
  onSelect: (id: string | null) => void;
  onChangeTimes: (id: string, start: number, end: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  // While dragging, the bar follows the finger locally (and keeps its row);
  // the times are saved on release, then rows are re-packed.
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null);
  const times = drag ?? blur;
  const color = blurColor(blur);

  const latest = useRef({
    blur,
    width,
    duration,
    onSelect,
    onChangeTimes,
    onDraggingChange,
  });
  useEffect(() => {
    latest.current = {
      blur,
      width,
      duration,
      onSelect,
      onChangeTimes,
      onDraggingChange,
    };
  });
  const startRef = useRef({ start: blur.start, end: blur.end });
  const currentRef = useRef({ start: blur.start, end: blur.end });

  const makeResponder = (end: "start" | "end") =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { blur: b, onSelect: select } = latest.current;
        startRef.current = { start: b.start, end: b.end };
        currentRef.current = startRef.current;
        select(b.id);
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const { width: w, duration: d } = latest.current;
        const dt = (g.dx / Math.max(1, w)) * d;
        const s = startRef.current;
        const next =
          end === "start"
            ? clampTimes(Math.min(s.start + dt, s.end - 0.5), s.end, d)
            : clampTimes(s.start, s.end + dt, d);
        currentRef.current = next;
        setDrag(next);
      },
      onPanResponderRelease: () => {
        const { blur: b, onChangeTimes: change } = latest.current;
        change(b.id, currentRef.current.start, currentRef.current.end);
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
    start: makeResponder("start"),
    end: makeResponder("end"),
  }));

  const left = (times.start / duration) * width;
  const barWidth = Math.max(16, ((times.end - times.start) / duration) * width);

  return (
    <View
      style={[
        styles.bar,
        { top: row * (ROW_HEIGHT + ROW_GAP), left, width: barWidth },
      ]}
    >
      <Pressable
        onPress={() => onSelect(isSelected ? null : blur.id)}
        style={[
          StyleSheet.absoluteFill,
          styles.barBody,
          {
            backgroundColor: color,
            opacity: isSelected ? 1 : 0.75,
            borderWidth: isSelected ? 2 : 0,
          },
        ]}
      >
        <Text numberOfLines={1} style={styles.barText}>
          {blurName(blur)}
        </Text>
      </Pressable>

      {/* Drag the ends to set when the blur starts and stops. */}
      <View
        {...responders.start.panHandlers}
        style={[styles.endTouch, { left: -14 }]}
      >
        <View style={styles.endGrip} />
      </View>
      <View
        {...responders.end.panHandlers}
        style={[styles.endTouch, { right: -14 }]}
      >
        <View style={styles.endGrip} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 14,
    paddingTop: 10,
    paddingBottom: 6,
    gap: 8,
    backgroundColor: "#17171B",
  },
  card: {
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    gap: 12,
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  countBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    backgroundColor: C.elevated,
  },
  countText: { color: C.secondaryText, fontSize: 11, fontWeight: "700" },
  hint: { color: C.secondaryText, fontSize: 12 },
  toolButton: {
    alignItems: "center",
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.primary,
    backgroundColor: "rgba(139,92,246,0.15)",
  },
  toolButtonText: {
    color: C.primaryLight,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  strengthRow: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipText: { color: C.secondaryText, fontSize: 12, fontWeight: "600" },
  title: {
    color: C.secondaryText,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
  },
  track: { position: "relative", marginHorizontal: 6 },
  bar: { position: "absolute", height: ROW_HEIGHT },
  barBody: {
    borderRadius: 6,
    borderColor: "#fff",
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  barText: { color: "#000", fontSize: 11, fontWeight: "800" },
  endTouch: {
    position: "absolute",
    top: -6,
    bottom: -6,
    width: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  endGrip: {
    width: 6,
    height: 20,
    borderRadius: 3,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#000",
  },
  playhead: {
    position: "absolute",
    top: -4,
    bottom: -4,
    width: 2,
    backgroundColor: "#fff",
  },
});
