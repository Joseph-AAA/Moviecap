import { Pressable, StyleSheet, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import {
  keptSpan,
  partIndexAt,
  sourceToStrip,
  stripMap,
} from "@/services/timeline/parts";
import type { SlowPart } from "@/services/timeline/stretch";
import type { VideoPart } from "@/types/edit";

interface PartsBarProps {
  /** The voice's freezes, slowed and cut parts (times as on the strip). */
  slowParts?: SlowPart[];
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
  /**
   * 🔊 Sound on/off for the part under the playhead. Once a part has it
   * on, parts without it are silent.
   */
  onSound: () => void;
  /**
   * The video has a Burmese voice or your own audio: the original sound is
   * heard ONLY on parts with Sound on.
   */
  soundOnlyOn?: boolean;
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
  slowParts,
  currentTime,
  disabled,
  onSplit,
  onMirror,
  onDelete,
  onSound,
  soundOnlyOn,
}: PartsBarProps) {
  const index = partIndexAt(parts, currentTime);
  const part = index >= 0 ? parts[index] : null;
  const mirrorOn = Boolean(part?.mirror);
  const deleted = Boolean(part?.deleted);
  const soundOn = Boolean(part && !deleted && part.sound);
  // Some part has 🔊 Sound on: the parts without it are silent.
  const anySound =
    Boolean(soundOnlyOn) || parts.some((p) => !p.deleted && p.sound);
  const shortened = Boolean(
    part && !deleted && ((part.cutStart ?? 0) > 0 || (part.cutEnd ?? 0) > 0),
  );
  // Times on the closed-up video (removed pieces don't count).
  const kept = parts.filter((p) => !p.deleted);
  const map = stripMap(parts, parts[parts.length - 1]?.end ?? 0, slowParts);
  const where =
    kept.length > 1 && part && !part.deleted
      ? `Part ${kept.indexOf(part) + 1} of ${kept.length} · ${clock(
          sourceToStrip(map, keptSpan(part).from),
        )}–${clock(sourceToStrip(map, keptSpan(part).to))}`
      : null;

  return (
    <View style={styles.wrap}>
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

        <Pressable
          onPress={onSound}
          disabled={disabled || !part || deleted}
          style={[
            styles.button,
            soundOn && styles.buttonOn,
            (disabled || !part || deleted) && { opacity: 0.45 },
          ]}
          accessibilityLabel={
            soundOn
              ? "Turn the original sound off for this part"
              : "Play the original sound on this part"
          }
        >
          <Text style={styles.icon}>🔊</Text>
          <Text style={styles.label}>Sound</Text>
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
      </View>

      {/* Which part, and what is on it (between the tools and the slider). */}
      <View style={styles.infoBlock}>
        <Text style={styles.infoTitle} numberOfLines={1}>
          {where ??
            "Move the white line, then ✂ Split to cut the video into parts."}
        </Text>
        <View style={styles.chips}>
          {deleted && (
            <Text style={[styles.chip, styles.chipDeleted]}>
              🗑 Deleted: left out of the video
            </Text>
          )}
          {!deleted && mirrorOn && (
            <Text style={[styles.chip, styles.chipOn]}>⇋ Mirror on</Text>
          )}
          {soundOn && (
            <Text style={[styles.chip, styles.chipOn]}>🔊 Sound on</Text>
          )}
          {!deleted && anySound && !soundOn && (
            <Text style={styles.chip}>🔇 No original sound</Text>
          )}
          {shortened && <Text style={styles.chip}>✂ Shortened</Text>}
          {where && !deleted && !mirrorOn && !anySound && !shortened && (
            <Text style={styles.chip}>Normal</Text>
          )}
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { backgroundColor: "#101014" },
  bar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 12,
    paddingTop: 10,
    paddingBottom: 8,
    backgroundColor: "#101014",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "#2A2A33",
  },
  infoBlock: { paddingHorizontal: 12, paddingBottom: 10, gap: 6 },
  infoTitle: { color: "#FFFFFF", fontSize: 13, fontWeight: "600" },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    color: C.secondaryText,
    fontSize: 12,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: C.elevated,
    overflow: "hidden",
  },
  chipOn: { color: "#38BDF8", fontWeight: "600" },
  chipDeleted: { color: "#F87171", fontWeight: "600" },
  button: {
    flex: 1,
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
