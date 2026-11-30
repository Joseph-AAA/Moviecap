import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import {
  clampFrame,
  defaultFrame,
  FRAME_STYLES,
  MAX_FRAME_INSET,
  MAX_FRAME_THICKNESS,
  MIN_FRAME_THICKNESS,
} from "@/services/timeline/frame";
import type { FrameSettings } from "@/types/edit";

/**
 * Frame card: None / Neon (moving) / Gold double, shown on the preview at
 * once; "Custom" adjusts the thickness and moves the frame inwards
 * (width = left/right, height = top/bottom).
 */
export default function FramePanel({
  frame,
  disabled,
  onChange,
  onSetDefault,
}: {
  frame: FrameSettings | null | undefined;
  disabled?: boolean;
  onChange: (frame: FrameSettings | null) => void;
  /** Save this frame as the default for every NEW video. */
  onSetDefault?: () => void;
}) {
  const [custom, setCustom] = useState(false);
  const set = (patch: Partial<FrameSettings>) =>
    frame && onChange(clampFrame({ ...frame, ...patch }));

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>FRAME</Text>
        <Text style={styles.count}>{frame ? "ON" : "OFF"}</Text>
      </View>

      <View style={styles.row}>
        <Pressable
          onPress={() => onChange(null)}
          disabled={disabled}
          style={[styles.chip, !frame && styles.chipOn]}
        >
          <Text style={[styles.chipText, !frame && styles.chipTextOn]}>
            None
          </Text>
        </Pressable>
        {FRAME_STYLES.map((f) => {
          const on = frame?.style === f.style;
          return (
            <Pressable
              key={f.style}
              onPress={() =>
                onChange(
                  frame
                    ? clampFrame({
                        ...frame,
                        style: f.style,
                        thickness: f.thickness,
                      })
                    : defaultFrame(f.style),
                )
              }
              disabled={disabled}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {frame && (
        <Pressable
          onPress={() => setCustom((v) => !v)}
          style={styles.customButton}
          accessibilityLabel="Adjust the frame"
        >
          <Text style={styles.customText}>⚙ Custom {custom ? "▲" : "▼"}</Text>
        </Pressable>
      )}

      {frame && custom && (
        <View style={{ gap: 10 }}>
          <Stepper
            label="Thickness"
            value={`${frame.thickness} px`}
            onMinus={() => set({ thickness: frame.thickness - 1 })}
            onPlus={() => set({ thickness: frame.thickness + 1 })}
            minusDisabled={frame.thickness <= MIN_FRAME_THICKNESS}
            plusDisabled={frame.thickness >= MAX_FRAME_THICKNESS}
          />
          <Stepper
            label="Width"
            value={`${Math.round((1 - 2 * frame.insetX) * 100)}%`}
            onMinus={() => set({ insetX: frame.insetX + 0.01 })}
            onPlus={() => set({ insetX: frame.insetX - 0.01 })}
            minusDisabled={frame.insetX >= MAX_FRAME_INSET}
            plusDisabled={frame.insetX <= 0}
          />
          <Stepper
            label="Height"
            value={`${Math.round((1 - 2 * frame.insetY) * 100)}%`}
            onMinus={() => set({ insetY: frame.insetY + 0.01 })}
            onPlus={() => set({ insetY: frame.insetY - 0.01 })}
            minusDisabled={frame.insetY >= MAX_FRAME_INSET}
            plusDisabled={frame.insetY <= 0}
          />
          <Pressable
            onPress={() =>
              onChange({
                ...defaultFrame(frame.style),
              })
            }
            hitSlop={6}
          >
            <Text style={styles.link}>Reset to normal</Text>
          </Pressable>
        </View>
      )}

      {frame && onSetDefault && (
        <Pressable
          onPress={onSetDefault}
          style={styles.starButton}
          accessibilityLabel="Set this frame as default for new videos"
        >
          <Text style={styles.starText}>⭐ Set as default (new videos)</Text>
        </Pressable>
      )}

      <Text style={styles.hint}>
        {frame
          ? "Shown around the whole video (also in the export). Burmese subtitles stay on top."
          : "Put a border around your video: moving neon or gold."}
      </Text>
    </View>
  );
}

function Stepper({
  label,
  value,
  onMinus,
  onPlus,
  minusDisabled,
  plusDisabled,
}: {
  label: string;
  value: string;
  onMinus: () => void;
  onPlus: () => void;
  minusDisabled?: boolean;
  plusDisabled?: boolean;
}) {
  return (
    <View style={styles.stepRow}>
      <Text style={styles.stepLabel}>{label}</Text>
      <Pressable
        onPress={onMinus}
        disabled={minusDisabled}
        style={[styles.step, minusDisabled && { opacity: 0.35 }]}
        hitSlop={4}
      >
        <Text style={styles.stepText}>−</Text>
      </Pressable>
      <Text style={styles.stepValue}>{value}</Text>
      <Pressable
        onPress={onPlus}
        disabled={plusDisabled}
        style={[styles.step, plusDisabled && { opacity: 0.35 }]}
        hitSlop={4}
      >
        <Text style={styles.stepText}>+</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  starButton: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#FACC15",
    backgroundColor: "rgba(250,204,21,0.12)",
  },
  starText: { color: "#FDE68A", fontSize: 13, fontWeight: "700" },
  card: {
    backgroundColor: C.card,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
    padding: 14,
    gap: 12,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  title: {
    color: C.secondaryText,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
  },
  count: { color: C.secondaryText, fontSize: 11, fontWeight: "700" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: { borderColor: "#F472B6", backgroundColor: "rgba(244,114,182,0.15)" },
  chipText: { color: C.secondaryText, fontSize: 13 },
  chipTextOn: { color: C.text },
  customButton: {
    alignSelf: "flex-start",
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.primary,
  },
  customText: { color: C.primaryLight, fontSize: 13, fontWeight: "700" },
  stepRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  stepLabel: { color: C.text, fontSize: 13, width: 72 },
  step: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.elevated,
  },
  stepText: { color: C.text, fontSize: 18, fontWeight: "700", lineHeight: 20 },
  stepValue: {
    color: C.text,
    fontSize: 14,
    fontWeight: "700",
    minWidth: 52,
    textAlign: "center",
  },
  hint: { color: C.secondaryText, fontSize: 12 },
  link: { color: C.primaryLight, fontSize: 13, fontWeight: "600" },
});
