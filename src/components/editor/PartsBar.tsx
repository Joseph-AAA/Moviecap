import { Pressable, StyleSheet, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import { partIndexAt } from "@/services/timeline/parts";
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
}: PartsBarProps) {
  const index = partIndexAt(parts, currentTime);
  const part = index >= 0 ? parts[index] : null;
  const mirrorOn = Boolean(part?.mirror);
  const where =
    parts.length > 1 && part
      ? `Part ${index + 1} of ${parts.length} · ${clock(part.start)}–${clock(part.end)}`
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

      <View style={{ flex: 1 }}>
        {where && (
          <Text style={styles.info} numberOfLines={1}>
            {where}
          </Text>
        )}
        <Text
          style={[styles.info, mirrorOn && styles.infoOn]}
          numberOfLines={2}
        >
          {mirrorOn
            ? `⇋ Mirror ✓ active${where ? " on this part" : ""}`
            : where
              ? "Normal (not mirrored)"
              : "Move the white line, then ✂ Split to cut the video into parts."}
        </Text>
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
});
