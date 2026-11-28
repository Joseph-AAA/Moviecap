import { StyleSheet, Text, View } from "react-native";

import {
  SUBTITLE_REF_FONT,
  SUBTITLE_REF_WIDTH,
  subtitleTextStyle,
} from "@/components/editor/subtitleText";
import type { DubSegment } from "@/types/edit";

/** Key for a measured line: its id and exact text (re-measured when edited). */
export const splitKey = (s: Pick<DubSegment, "id" | "text">) =>
  `${s.id}|${s.text}`;

/**
 * Lays out every Burmese line off-screen at the export's normal size and
 * reports where each one wraps, so long lines can be split into parts of
 * at most two lines (same split for the preview and the exported video).
 */
export default function SubtitleSplitMeasurer({
  segments,
  measured,
  onMeasured,
}: {
  segments: DubSegment[];
  /** Keys already measured (not laid out again). */
  measured: Record<string, string[]>;
  onMeasured: (key: string, lines: string[]) => void;
}) {
  const todo = segments.filter((s) => s.text.trim() && !measured[splitKey(s)]);
  if (todo.length === 0) return null;
  return (
    <View pointerEvents="none" style={styles.offscreen}>
      {todo.map((s) => (
        <View key={splitKey(s)} style={styles.area}>
          <Text
            style={[
              subtitleTextStyle,
              {
                fontSize: SUBTITLE_REF_FONT,
                lineHeight: SUBTITLE_REF_FONT * 1.65,
              },
            ]}
            onTextLayout={(e) =>
              onMeasured(
                splitKey(s),
                e.nativeEvent.lines.map((l) => l.text),
              )
            }
          >
            {s.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  offscreen: {
    position: "absolute",
    left: -SUBTITLE_REF_WIDTH * 4,
    top: 0,
    opacity: 0,
  },
  area: { width: SUBTITLE_REF_WIDTH, alignItems: "center" },
});
