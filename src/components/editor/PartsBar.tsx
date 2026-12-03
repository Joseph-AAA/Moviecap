import { Pressable, StyleSheet, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import {
  keptSpan,
  partIndexAt,
  sourceToStrip,
  stripMap,
} from "@/services/timeline/parts";
import type { VideoPart } from "@/types/edit";

interface PartsBarProps {
  parts: VideoPart[];
  /** The playhead: its part is the selected one. */
  currentTime: number;
  disabled?: boolean;
  /** ✂ Split the part under the playhead there. */
  onSplit: () => void;
  /** ⇋ Mirror on/off for the part under the playhead (no split: all). */
  onMirror: () => void;
  /** 🗑 Delete the part under the playhead (↶ Undo brings it back). */
  onDelete: () => void;
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Under the TRIM VIDEO strip: ✂ Split, and which part is selected (the part
 * under the playhead; tap the strip to move there).
 */
export default function PartsBar({
  parts,
  currentTime,
  disabled,
  onSplit,
  onMirror,
  onDelete,
}: PartsBarProps) {
  const index = partIndexAt(parts, currentTime);
  const part = index >= 0 ? parts[index] : null;
  const mirrorOn = Boolean(part?.mirror);
  const deleted = Boolean(part?.deleted);
  const shortened = Boolean(
    part && !deleted && ((part.cutStart ?? 0) > 0 || (part.cutEnd ?? 0) > 0),
  );
  // Times on the closed-up video (removed pieces don't count).
  const kept = parts.filter((p) => !p.deleted);
  const map = stripMap(parts, parts[parts.length - 1]?.end ?? 0);
  const where =
    kept.length > 1 && part && !part.deleted
      ? `Part ${kept.indexOf(part) + 1} of ${kept.length} · ${clock(
          sourceToStrip(map, keptSpan(part).from),
        )}–${clock(sourceToStrip(map, keptSpan(part).to))}`
      : null;

  return (
    <View style={styles.bar}>
      <Pressable
        onPress={onSplit}
        disabled={disabled}
        style={[styles.button, disabled && { opacity: 0.45 }]}
        accessibilityLabel="Split the video at the playhead"
      >
        <Text style={styles.icon}>✂</Text>
        <Text style={styles.label}>Split</Text>
      </Pressable>

      <Pressable
        onPress={onMirror}
        disabled={disabled || !part}
        style={[
          styles.button,
          mirrorOn && styles.buttonOn,
          (disabled || !part) && { opacity: 0.45 },
        ]}
        accessibilityLabel={
          mirrorOn ? "Turn mirror off for this part" : "Mirror this part"
        }
      >
        <Text style={styles.icon}>⇋</Text>
        <Text style={styles.label}>Mirror</Text>
      </Pressable>

      {parts.filter((p) => !p.deleted).length > 1 && (
        <Pressable
          onPress={onDelete}
          disabled={disabled || !part || deleted}
          style={[
            styles.button,
            (disabled || !part || deleted) && { opacity: 0.45 },
          ]}
          accessibilityLabel="Delete this part"
        >
          <Text style={styles.icon}>🗑</Text>
          <Text style={styles.label}>Delete</Text>
        </Pressable>
      )}

      <View style={{ flex: 1 }}>
        {where && (
          <Text style={styles.info} numberOfLines={1}>
            {where}
          </Text>
        )}
        <Text
          style={[
            styles.info,
            mirrorOn && styles.infoOn,
            deleted && styles.infoDeleted,
          ]}
          numberOfLines={2}
        >
          {deleted
            ? "🗑 Deleted: left out of the video"
            : mirrorOn
              ? `⇋ Mirror ✓ active${where ? " on this part" : ""}`
              : where
                ? "Normal (not mirrored)"
                : "Move the white line, then ✂ Split to cut the video into parts."}
        </Text>
        {shortened && (
          <Text style={styles.info} numberOfLines={1}>
            ✂ Shortened with the blue handles
          </Text>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: "#101014",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#2A2A33",
  },
  button: {
    alignItems: "center",
    justifyContent: "center",
    minWidth: 56,
    paddingVertical: 6,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: C.elevated,
  },
  icon: { color: "#FFFFFF", fontSize: 18 },
  label: { color: "#FFFFFF", fontSize: 11, marginTop: 2 },
  buttonOn: {
    backgroundColor: "#0E7490",
    borderWidth: 1,
    borderColor: "#38BDF8",
  },
  info: { color: C.secondaryText, fontSize: 12 },
  infoOn: { color: "#38BDF8", fontWeight: "600" },
  infoDeleted: { color: "#F87171", fontWeight: "600" },
});
