import { useEffect, useRef, useState } from "react";
import { PanResponder, StyleSheet, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";

// The divider moves only within the middle third of the screen, so neither
// side gets narrower than a third.
export const MIN_SPLIT = 1 / 3;
export const MAX_SPLIT = 2 / 3;
export const DEFAULT_SPLIT = 0.5;

/**
 * Landscape Edit page: drag this bar left/right to give the video or the
 * tools more room. `split` is the video side's share of the width.
 * Hidden (zero width) in portrait so the page layout never changes shape.
 */
export default function SplitDivider({
  visible,
  split,
  pageWidth,
  onChange,
  onDraggingChange,
}: {
  visible: boolean;
  split: number;
  pageWidth: number;
  /** Live while dragging; `final` on release (save it then). */
  onChange: (split: number, final: boolean) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const latest = useRef({ split, pageWidth, onChange, onDraggingChange });
  useEffect(() => {
    latest.current = { split, pageWidth, onChange, onDraggingChange };
  });
  const startRef = useRef(split);
  const currentRef = useRef(split);

  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startRef.current = latest.current.split;
        currentRef.current = latest.current.split;
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const width = Math.max(1, latest.current.pageWidth);
        const next = Math.max(
          MIN_SPLIT,
          Math.min(MAX_SPLIT, startRef.current + g.dx / width),
        );
        currentRef.current = next;
        latest.current.onChange(next, false);
      },
      onPanResponderRelease: () => {
        latest.current.onChange(currentRef.current, true);
        latest.current.onDraggingChange?.(false);
      },
      onPanResponderTerminate: () => {
        latest.current.onChange(currentRef.current, true);
        latest.current.onDraggingChange?.(false);
      },
    }),
  );

  return (
    <View
      style={visible ? styles.divider : styles.hidden}
      {...(visible ? responder.panHandlers : {})}
      accessibilityLabel="Drag to resize the video and tools"
    >
      {visible && <View style={styles.grip} />}
    </View>
  );
}

const styles = StyleSheet.create({
  divider: {
    width: 18,
    alignItems: "center",
    justifyContent: "center",
    borderLeftWidth: 1,
    borderLeftColor: C.border,
  },
  grip: {
    width: 5,
    height: 56,
    borderRadius: 3,
    backgroundColor: C.secondaryText,
  },
  hidden: { width: 0, height: 0 },
});
