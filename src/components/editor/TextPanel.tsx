import { useState } from "react";
import {
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import {
  TEXT_FONTS,
  TEXT_WEIGHTS,
  textFontStyle,
} from "@/components/editor/layerText";
import { MovieCapColors as C } from "@/constants/theme";
import { TEXT_COLORS, textName } from "@/services/timeline/layers";
import type { TextLayer } from "@/types/edit";

const BOX_OPACITIES = [
  { label: "Light", opacity: 0.3 },
  { label: "Medium", opacity: 0.55 },
  { label: "Strong", opacity: 0.85 },
];

/**
 * Text tool card: "Add text", and for the picked text its words, font,
 * Thin/Regular/Bold, colour and background box.
 */
export default function TextPanel({
  texts,
  selectedId,
  disabled,
  onAdd,
  onChange,
  onDelete,
  onDone,
  onSetDefault,
}: {
  texts: TextLayer[];
  selectedId: string | null;
  disabled?: boolean;
  onAdd: () => void;
  onChange: (id: string, patch: Partial<TextLayer>) => void;
  onDelete: (id: string) => void;
  /** Finish editing (unselect the text). */
  onDone: () => void;
  /** Save the picked text as a default for every NEW video. */
  onSetDefault?: (id: string) => void;
}) {
  const selected = texts.find((t) => t.id === selectedId) ?? null;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>TEXT</Text>
        <Text style={styles.count}>
          {texts.length === 0
            ? "OFF"
            : `${texts.length} TEXT${texts.length > 1 ? "S" : ""}`}
        </Text>
      </View>
      <Pressable
        onPress={onAdd}
        disabled={disabled}
        style={[styles.addButton, disabled && { opacity: 0.5 }]}
        accessibilityLabel="Add text"
      >
        <Text style={styles.addText}>T+ Add text</Text>
      </Pressable>

      {!selected ? (
        <Text style={styles.hint}>
          {texts.length === 0
            ? "Write your own words on the video (Burmese or English)."
            : "Tap a text on the video, or its bar on LAYERS, to change it."}
        </Text>
      ) : (
        <TextEditor
          key={selected.id}
          layer={selected}
          onChange={(patch) => onChange(selected.id, patch)}
          onDelete={() => onDelete(selected.id)}
          onDone={onDone}
          onSetDefault={
            onSetDefault ? () => onSetDefault(selected.id) : undefined
          }
        />
      )}
    </View>
  );
}

function TextEditor({
  layer,
  onChange,
  onDelete,
  onDone,
  onSetDefault,
}: {
  layer: TextLayer;
  onChange: (patch: Partial<TextLayer>) => void;
  onDelete: () => void;
  onDone: () => void;
  onSetDefault?: () => void;
}) {
  // Typed words stay local (no cursor jumps) and are saved as you type.
  const [draft, setDraft] = useState(layer.text);
  const bg = layer.background;

  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.hint}>{textName(layer)}:</Text>
      <TextInput
        value={draft}
        onChangeText={(value) => {
          setDraft(value);
          onChange({ text: value });
        }}
        multiline
        placeholder="Type your text"
        placeholderTextColor={C.secondaryText}
        style={styles.input}
      />

      <Text style={styles.label}>Font</Text>
      <View style={styles.row}>
        {TEXT_FONTS.map((f) => {
          const on = f.font === layer.font;
          return (
            <Pressable
              key={f.font}
              onPress={() => onChange({ font: f.font })}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text
                style={[
                  styles.chipText,
                  textFontStyle(f.font, "regular"),
                  on && styles.chipTextOn,
                ]}
              >
                {f.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.row}>
        {TEXT_WEIGHTS.map((w) => {
          const on = w.weight === layer.weight;
          return (
            <Pressable
              key={w.weight}
              onPress={() => onChange({ weight: w.weight })}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text
                style={[
                  styles.chipText,
                  textFontStyle(layer.font, w.weight),
                  on && styles.chipTextOn,
                ]}
              >
                {w.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={styles.label}>Colour</Text>
      <Swatches value={layer.color} onPick={(color) => onChange({ color })} />

      <View style={styles.boxRow}>
        <Text style={styles.label}>Background box</Text>
        <Pressable
          onPress={() => onChange({ background: { ...bg, on: !bg.on } })}
          style={[styles.chip, bg.on && styles.chipOn]}
        >
          <Text style={[styles.chipText, bg.on && styles.chipTextOn]}>
            {bg.on ? "On" : "Off"}
          </Text>
        </Pressable>
      </View>
      {bg.on && (
        <>
          <Swatches
            value={bg.color}
            onPick={(color) => onChange({ background: { ...bg, color } })}
          />
          <View style={styles.row}>
            {BOX_OPACITIES.map((o) => {
              const on = Math.abs(o.opacity - bg.opacity) < 0.05;
              return (
                <Pressable
                  key={o.label}
                  onPress={() =>
                    onChange({ background: { ...bg, opacity: o.opacity } })
                  }
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>
                    {o.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      <Text style={styles.hint}>
        On the video: drag to move · right handle = width · corner = size. On
        LAYERS: drag the bar to change when it shows.
      </Text>
      {onSetDefault && (
        <Pressable
          onPress={onSetDefault}
          style={styles.starButton}
          accessibilityLabel="Set as default for new videos"
        >
          <Text style={styles.starText}>⭐ Set as default (new videos)</Text>
        </Pressable>
      )}
      <View style={styles.boxRow}>
        <Pressable onPress={onDelete} hitSlop={6}>
          <Text style={styles.delete}>Delete {textName(layer)}</Text>
        </Pressable>
        {/* Changes are saved as you go; Done closes the keyboard. */}
        <Pressable
          onPress={() => {
            Keyboard.dismiss();
            onDone();
          }}
          style={styles.doneButton}
        >
          <Text style={styles.doneText}>✓ Done</Text>
        </Pressable>
      </View>
    </View>
  );
}

function Swatches({
  value,
  onPick,
}: {
  value: string;
  onPick: (color: string) => void;
}) {
  return (
    <View style={styles.row}>
      {TEXT_COLORS.map((color) => {
        const on = color.toLowerCase() === value.toLowerCase();
        return (
          <Pressable
            key={color}
            onPress={() => onPick(color)}
            hitSlop={4}
            style={[
              styles.swatch,
              { backgroundColor: color },
              on && styles.swatchOn,
            ]}
            accessibilityLabel={`Colour ${color}`}
          />
        );
      })}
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
    borderColor: "#60A5FA",
    backgroundColor: "rgba(96,165,250,0.15)",
  },
  addText: { color: "#93C5FD", fontSize: 14, fontWeight: "700" },
  hint: { color: C.secondaryText, fontSize: 12 },
  label: { color: C.text, fontSize: 13, fontWeight: "600" },
  input: {
    color: C.text,
    fontSize: 16,
    minHeight: 60,
    textAlignVertical: "top",
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    padding: 10,
  },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  boxRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: {
    borderColor: "#60A5FA",
    backgroundColor: "rgba(96,165,250,0.18)",
  },
  chipText: { color: C.secondaryText, fontSize: 13 },
  chipTextOn: { color: C.text },
  swatch: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.35)",
  },
  swatchOn: { borderWidth: 3, borderColor: "#60A5FA" },
  delete: { color: "#F87171", fontSize: 14, fontWeight: "600" },
  doneButton: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: "#2563EB",
  },
  doneText: { color: "#fff", fontSize: 14, fontWeight: "700" },
});
