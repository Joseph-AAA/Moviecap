import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import LogoStylePicker from "@/components/editor/LogoStylePicker";
import { MovieCapColors as C } from "@/constants/theme";
import { imageName } from "@/services/timeline/layers";
import type { ImageLayer } from "@/types/edit";

const OPACITIES = [
  { label: "Light", opacity: 0.35 },
  { label: "Medium", opacity: 0.65 },
  { label: "Full", opacity: 1 },
];

/**
 * Image tool card: "Add image" (from the gallery), and for the picked image
 * its opacity, Replace, Delete and Done.
 */
export default function ImagePanel({
  images,
  selectedId,
  disabled,
  busy,
  onAdd,
  onReplace,
  onChange,
  onDelete,
  onDone,
  onSetDefault,
  adjustId,
  onAdjust,
}: {
  images: ImageLayer[];
  selectedId: string | null;
  disabled?: boolean;
  /** Copying a picked image. */
  busy?: boolean;
  onAdd: () => void;
  onReplace: (id: string) => void;
  onChange: (id: string, patch: Partial<ImageLayer>) => void;
  onDelete: (id: string) => void;
  onDone: () => void;
  /** Save the picked item as a default for every NEW video. */
  onSetDefault?: (id: string) => void;
  /** The logo in "✋ Move picture inside" mode (null = none). */
  adjustId?: string | null;
  onAdjust?: (id: string | null) => void;
}) {
  const selected = images.find((i) => i.id === selectedId) ?? null;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>IMAGE</Text>
        <Text style={styles.count}>
          {images.length === 0
            ? "OFF"
            : `${images.length} IMAGE${images.length > 1 ? "S" : ""}`}
        </Text>
      </View>
      <Pressable
        onPress={onAdd}
        disabled={disabled || busy}
        style={[styles.addButton, (disabled || busy) && { opacity: 0.5 }]}
        accessibilityLabel="Add an image"
      >
        {busy ? (
          <ActivityIndicator color="#86EFAC" />
        ) : (
          <Text style={styles.addText}>🖼 Add image</Text>
        )}
      </Pressable>

      {!selected ? (
        <Text style={styles.hint}>
          {images.length === 0
            ? "Put a logo, sticker or photo from your gallery on the video."
            : "Tap an image on the video, or its bar on LAYERS, to change it."}
        </Text>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={styles.hint}>{imageName(selected)}:</Text>
          <Text style={styles.label}>Opacity</Text>
          <View style={styles.row}>
            {OPACITIES.map((o) => {
              const on = Math.abs(o.opacity - selected.opacity) < 0.05;
              return (
                <Pressable
                  key={o.label}
                  onPress={() => onChange(selected.id, { opacity: o.opacity })}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>
                    {o.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <LogoStylePicker
            shape={selected.shape}
            border={selected.border}
            crop={selected.crop}
            adjusting={adjustId === selected.id}
            onAdjustChange={(on) => onAdjust?.(on ? selected.id : null)}
            accent="#4ADE80"
            onChange={(patch) => onChange(selected.id, patch)}
          />
          <Text style={styles.hint}>
            On the video: drag to move · corner = size. On LAYERS: drag the bar
            to change when it shows.
          </Text>
          {onSetDefault && (
            <Pressable
              onPress={() => onSetDefault(selected.id)}
              style={styles.starButton}
              accessibilityLabel="Set as default for new videos"
            >
              <Text style={styles.starText}>
                ⭐ Set as default (new videos)
              </Text>
            </Pressable>
          )}
          <View style={styles.footer}>
            <View style={{ flexDirection: "row", gap: 16 }}>
              <Pressable onPress={() => onDelete(selected.id)} hitSlop={6}>
                <Text style={styles.delete}>Delete</Text>
              </Pressable>
              <Pressable
                onPress={() => onReplace(selected.id)}
                disabled={busy}
                hitSlop={6}
              >
                <Text style={styles.link}>Replace image</Text>
              </Pressable>
            </View>
            <Pressable onPress={onDone} style={styles.doneButton}>
              <Text style={styles.doneText}>✓ Done</Text>
            </Pressable>
          </View>
        </View>
      )}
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
  addButton: {
    alignItems: "center",
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#4ADE80",
    backgroundColor: "rgba(74,222,128,0.12)",
  },
  addText: { color: "#86EFAC", fontSize: 14, fontWeight: "700" },
  hint: { color: C.secondaryText, fontSize: 12 },
  label: { color: C.text, fontSize: 13, fontWeight: "600" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: {
    borderColor: "#4ADE80",
    backgroundColor: "rgba(74,222,128,0.15)",
  },
  chipText: { color: C.secondaryText, fontSize: 13 },
  chipTextOn: { color: C.text },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  delete: { color: "#F87171", fontSize: 14, fontWeight: "600" },
  link: { color: C.primaryLight, fontSize: 14, fontWeight: "600" },
  doneButton: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: "#16A34A",
  },
  doneText: { color: "#fff", fontSize: 14, fontWeight: "700" },
});
