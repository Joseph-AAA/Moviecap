import { useEffect, useRef, useState } from "react";
import {
  Animated,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import { MIN_LAYER_SECONDS, packLanes } from "@/services/timeline/layers";
import {
  outputDuration,
  outputToSource,
  sourceToOutput,
  type SlowPart,
} from "@/services/timeline/stretch";

const ROW_HEIGHT = 30;
const ROW_GAP = 4;
const NO_SLOW_PARTS: SlowPart[] = [];

/** One bar: a blur, a text, ... */
export interface TimelineBar {
  id: string;
  label: string;
  color: string;
  start: number;
  end: number;
}

const clampTimes = (start: number, end: number, duration: number) => {
  const length = Math.max(MIN_LAYER_SECONDS, end - start);
  const s = Math.min(Math.max(0, start), Math.max(0, duration - length));
  return { start: s, end: Math.min(duration, s + length) };
};

/**
 * LAYERS timeline: every layer (blur, text, ...) as a coloured bar at the
 * time it shows. Tap a bar to pick it, drag it sideways to move it in
 * time, drag its ends to make it shorter/longer. Bars that overlap in time
 * get their own rows. Places are the FINISHED video's times (`slowParts`:
 * freezes and slowed parts take more space, cuts none), so the white line
 * never stands still; layers themselves keep source times.
 */
export default function LayersTimeline({
  bars,
  duration,
  currentTime,
  selectedId,
  onSelect,
  onChangeTimes,
  onDraggingChange,
  dragFraction,
  slowParts = NO_SLOW_PARTS,
}: {
  /** Freezes, slowed and cut parts of the voice (source times). */
  slowParts?: SlowPart[];
  bars: TimelineBar[];
  duration: number;
  currentTime: number;
  /** While the white ball is dragged: its place (0-1), moved directly. */
  dragFraction?: Animated.Value | null;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChangeTimes: (id: string, start: number, end: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const [width, setWidth] = useState(0);
  if (bars.length === 0 || duration <= 0) return null;
  const { lanes, rows } = packLanes(bars);
  const total = outputDuration(duration, slowParts);

  return (
    <View style={styles.container}>
      <Text style={styles.title}>LAYERS</Text>
      <View
        style={[
          styles.track,
          { height: rows * ROW_HEIGHT + (rows - 1) * ROW_GAP },
        ]}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {width > 0 &&
          bars.map((bar) => (
            <Bar
              key={bar.id}
              bar={bar}
              row={lanes[bar.id] ?? 0}
              width={width}
              duration={duration}
              slowParts={slowParts}
              isSelected={bar.id === selectedId}
              onSelect={onSelect}
              onChangeTimes={onChangeTimes}
              onDraggingChange={onDraggingChange}
            />
          ))}
        {width > 0 && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.playhead,
              {
                left: dragFraction
                  ? Animated.add(Animated.multiply(dragFraction, width), -1)
                  : (sourceToOutput(currentTime, slowParts) / total) * width -
                    1,
              },
            ]}
          />
        )}
      </View>
    </View>
  );
}

type Grip = "start" | "end" | "move";

function Bar({
  bar,
  row,
  width,
  duration,
  slowParts,
  isSelected,
  onSelect,
  onChangeTimes,
  onDraggingChange,
}: {
  bar: TimelineBar;
  row: number;
  width: number;
  duration: number;
  slowParts: SlowPart[];
  isSelected: boolean;
  onSelect: (id: string | null) => void;
  onChangeTimes: (id: string, start: number, end: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  // While dragging, the bar follows the finger (and keeps its row); saved
  // on release, then rows are re-packed.
  const [drag, setDrag] = useState<{ start: number; end: number } | null>(null);
  const times = drag ?? bar;

  const latest = useRef({
    bar,
    width,
    duration,
    slowParts,
    onSelect,
    onChangeTimes,
    onDraggingChange,
  });
  useEffect(() => {
    latest.current = {
      bar,
      width,
      duration,
      slowParts,
      onSelect,
      onChangeTimes,
      onDraggingChange,
    };
  });
  const startRef = useRef({ start: bar.start, end: bar.end });
  const currentRef = useRef({ start: bar.start, end: bar.end });

  const makeResponder = (grip: Grip) =>
    PanResponder.create({
      // Ends: grab at once. Body: only a sideways drag (a tap still picks
      // the bar, an up/down swipe still scrolls the page).
      onStartShouldSetPanResponder: () => grip !== "move",
      onMoveShouldSetPanResponder: () => grip !== "move",
      // The body takes the touch from the bar's tap target once it moves sideways.
      onMoveShouldSetPanResponderCapture: (_, g) =>
        grip === "move" &&
        Math.abs(g.dx) > 8 &&
        Math.abs(g.dx) > Math.abs(g.dy),
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        const { bar: b } = latest.current;
        startRef.current = { start: b.start, end: b.end };
        currentRef.current = startRef.current;
        latest.current.onSelect(b.id);
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        // Moved on the finished video's clock, saved as source times.
        const {
          width: w,
          duration: sourceEnd,
          slowParts: slow,
        } = latest.current;
        const d = outputDuration(sourceEnd, slow);
        const dt = (g.dx / Math.max(1, w)) * d;
        const s = {
          start: sourceToOutput(startRef.current.start, slow),
          end: sourceToOutput(startRef.current.end, slow),
        };
        const toSource = (t: number) =>
          t >= d - 0.001 ? sourceEnd : outputToSource(t, slow);
        const moved =
          grip === "move"
            ? clampTimes(s.start + dt, s.end + dt, d)
            : grip === "start"
              ? {
                  start: Math.max(
                    0,
                    Math.min(s.start + dt, s.end - MIN_LAYER_SECONDS),
                  ),
                  end: s.end,
                }
              : {
                  start: s.start,
                  end: Math.min(
                    d,
                    Math.max(s.end + dt, s.start + MIN_LAYER_SECONDS),
                  ),
                };
        // (An end that isn't dragged stays exactly where it was.)
        const next = {
          start:
            grip === "end" ? startRef.current.start : toSource(moved.start),
          end: grip === "start" ? startRef.current.end : toSource(moved.end),
        };
        currentRef.current = next;
        setDrag(next);
      },
      onPanResponderRelease: () => {
        const { bar: b } = latest.current;
        latest.current.onChangeTimes(
          b.id,
          currentRef.current.start,
          currentRef.current.end,
        );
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
    move: makeResponder("move"),
  }));

  const total = outputDuration(duration, slowParts);
  const from = sourceToOutput(times.start, slowParts);
  const to = sourceToOutput(times.end, slowParts);
  const left = (from / total) * width;
  const barWidth = Math.max(16, ((to - from) / total) * width);

  return (
    <View
      style={[
        styles.bar,
        { top: row * (ROW_HEIGHT + ROW_GAP), left, width: barWidth },
      ]}
    >
      <View {...responders.move.panHandlers} style={StyleSheet.absoluteFill}>
        <Pressable
          onPress={() => onSelect(isSelected ? null : bar.id)}
          style={[
            StyleSheet.absoluteFill,
            styles.barBody,
            {
              backgroundColor: bar.color,
              opacity: isSelected ? 1 : 0.75,
              borderWidth: isSelected ? 2 : 0,
            },
          ]}
        >
          <Text numberOfLines={1} style={styles.barText}>
            {bar.label}
          </Text>
        </Pressable>
      </View>

      {/* Drag the ends to set when it starts and stops. */}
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
