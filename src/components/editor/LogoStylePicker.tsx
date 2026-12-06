import { Pressable, StyleSheet, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import {
  BORDER_COLORS,
  BORDER_SIZES,
  clampCrop,
  DEFAULT_BORDER,
  LOGO_SHAPES,
  LOGO_ZOOM_STEP,
  MAX_LOGO_ZOOM,
} from "@/services/timeline/logoShape";
import type { LogoBorder, LogoCrop, LogoShape } from "@/types/edit";

/**
 * ▢ / ◯ Shape and border rows for an image or video logo (Image and Video
 * panels). Changes are saved at once (Undo brings the old look back).
 */
export default function LogoStylePicker({
  shape,
  border,
  crop,
  adjusting,
  onAdjustChange,
  accent,
  onChange,
}: {
  shape?: LogoShape;
  border?: LogoBorder | null;
  crop?: LogoCrop;
  /** "✋ Move picture inside" is on (drags on the video move the picture). */
  adjusting: boolean;
  onAdjustChange: (on: boolean) => void;
  /** The panel's colour for the selected chip. */
  accent: string;
  onChange: (patch: {
    shape?: LogoShape;
    border?: LogoBorder | null;
    crop?: LogoCrop;
  }) => void;
}) {
  const current = shape ?? "original";
  const c = clampCrop(crop);
  const zoomBy = (step: number) =>
    onChange({ crop: clampCrop({ ...c, zoom: c.zoom + step }) });
  const on = (selected: boolean) =>
    selected && { borderColor: accent, backgroundColor: `${accent}26` };

  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.label}>Shape</Text>
      <View style={styles.row}>
        {LOGO_SHAPES.map((s) => (
          <Pressable
            key={s.shape}
            onPress={() => onChange({ shape: s.shape })}
            style={[styles.chip, on(current === s.shape)]}
            accessibilityLabel={`Shape: ${s.label}`}
          >
            <Text
              style={[styles.chipText, current === s.shape && styles.textOn]}
            >
              {s.label}
            </Text>
          </Pressable>
        ))}
      </View>

      {current !== "original" && (
        <View style={{ gap: 8 }}>
          <Pressable
            onPress={() => onAdjustChange(!adjusting)}
            style={[styles.chip, styles.adjust, on(adjusting)]}
            accessibilityLabel="Move the picture inside the shape"
          >
            <Text style={[styles.chipText, adjusting && styles.textOn]}>
              {adjusting
                ? "✋ Drag the logo to choose the part · tap to finish"
                : "✋ Move picture inside"}
            </Text>
          </Pressable>
          <View style={styles.zoomRow}>
            <Text style={styles.label}>🔍 Zoom</Text>
            <Pressable
              onPress={() => zoomBy(-LOGO_ZOOM_STEP)}
              disabled={c.zoom <= 1}
              style={[styles.step, c.zoom <= 1 && { opacity: 0.4 }]}
              hitSlop={4}
              accessibilityLabel="Zoom out"
            >
              <Text style={styles.stepText}>−</Text>
            </Pressable>
            <Text style={styles.zoomValue}>{c.zoom.toFixed(2)}×</Text>
            <Pressable
              onPress={() => zoomBy(LOGO_ZOOM_STEP)}
              disabled={c.zoom >= MAX_LOGO_ZOOM}
              style={[styles.step, c.zoom >= MAX_LOGO_ZOOM && { opacity: 0.4 }]}
              hitSlop={4}
              accessibilityLabel="Zoom in"
            >
              <Text style={styles.stepText}>+</Text>
            </Pressable>
            {(c.zoom !== 1 || c.x !== 0.5 || c.y !== 0.5) && (
              <Pressable
                onPress={() => onChange({ crop: undefined })}
                hitSlop={6}
                accessibilityLabel="Back to the middle"
              >
                <Text style={styles.reset}>Reset</Text>
              </Pressable>
            )}
          </View>
        </View>
      )}

      <Text style={styles.label}>Border</Text>
      <View style={styles.row}>
        <Pressable
          onPress={() => onChange({ border: null })}
          style={[styles.chip, on(!border)]}
          accessibilityLabel="No border"
        >
          <Text style={[styles.chipText, !border && styles.textOn]}>None</Text>
        </Pressable>
        {BORDER_SIZES.map((b) => {
          const selected = border?.size === b.size;
          return (
            <Pressable
              key={b.size}
              onPress={() =>
                onChange({
                  border: {
                    color: border?.color ?? DEFAULT_BORDER.color,
                    size: b.size,
                  },
                })
              }
              style={[styles.chip, on(selected)]}
              accessibilityLabel={`Border: ${b.label}`}
            >
              <Text style={[styles.chipText, selected && styles.textOn]}>
                {b.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {border && (
        <View style={styles.row}>
          {BORDER_COLORS.map((c) => {
            const selected =
              border.color.toUpperCase() === c.color.toUpperCase();
            return (
              <Pressable
                key={c.color}
                onPress={() =>
                  onChange({ border: { ...border, color: c.color } })
                }
                hitSlop={4}
                style={[
                  styles.swatch,
                  { backgroundColor: c.color },
                  selected && { borderColor: accent, borderWidth: 3 },
                ]}
                accessibilityLabel={`Border colour: ${c.label}`}
              />
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  label: { color: C.text, fontSize: 13, fontWeight: "600" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipText: { color: C.secondaryText, fontSize: 13 },
  textOn: { color: C.text },
  adjust: { alignSelf: "flex-start" },
  zoomRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  step: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.elevated,
  },
  stepText: { color: C.text, fontSize: 18, fontWeight: "700" },
  zoomValue: {
    color: C.text,
    fontSize: 14,
    fontWeight: "700",
    minWidth: 48,
    textAlign: "center",
  },
  reset: { color: C.primaryLight, fontSize: 13, fontWeight: "600" },
  swatch: {
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 1,
    borderColor: "#52525B",
  },
});
