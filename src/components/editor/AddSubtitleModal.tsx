import { useState } from "react";
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import ScrollableBackdrop from "@/components/ScrollableBackdrop";
import {
  autoLineSeconds,
  typedLinePlan,
  type TypedFit,
} from "@/services/dub/lines";
import type { DubSegment } from "@/types/edit";

const LENGTHS = [2, 3, 4, 5, 6];

/**
 * ✏️ "Add Subtitle": type a line in any language at the playhead. It shows
 * as typed; "Apply changes" gives it a voice (spoken as written).
 */
export default function AddSubtitleModal({
  at,
  atLabel,
  segments,
  duration,
  onClose,
  onAdd,
}: {
  /** Playhead (source seconds), or null = closed. */
  at: number | null;
  /** e.g. "0:42.3" */
  atLabel: string;
  segments: DubSegment[];
  duration: number;
  onClose: () => void;
  onAdd: (text: string, start: number, end: number) => void;
}) {
  return (
    <Modal
      visible={at !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      {at !== null && (
        <Body
          at={at}
          atLabel={atLabel}
          segments={segments}
          duration={duration}
          onClose={onClose}
          onAdd={onAdd}
        />
      )}
    </Modal>
  );
}

function fitText(fit: TypedFit, nextLabel: string): string {
  const v = fit.voice.toFixed(1);
  switch (fit.kind) {
    case "fits":
      return `✅ Fits · voice about ${v} s`;
    case "slows":
      return `🐢 Fits · voice about ${v} s, so the video plays a little slower here`;
    case "holds":
      return `⏸ Voice about ${v} s · the video is almost over, so it stays still about ${fit.hold.toFixed(1)} s at the end until the voice finishes`;
    case "pushes":
      return `⚠️ Too long: the voice (about ${v} s) runs past the next line at ${nextLabel}, so later voices start late. Make it shorter or add it earlier.`;
  }
}

function Body({
  at,
  atLabel,
  segments,
  duration,
  onClose,
  onAdd,
}: {
  at: number;
  atLabel: string;
  segments: DubSegment[];
  duration: number;
  onClose: () => void;
  onAdd: (text: string, start: number, end: number) => void;
}) {
  const [text, setText] = useState("");
  // null = Auto (from the text's length).
  const [length, setLength] = useState<number | null>(null);
  const ok = text.trim().length > 0;
  const seconds = length ?? autoLineSeconds(text);
  const plan = typedLinePlan(segments, at, text, seconds, duration);
  const shown = Math.round((plan.end - plan.start) * 10) / 10;
  const nextLabel =
    plan.fit.kind === "pushes" ? formatShort(plan.fit.nextAt) : "";

  return (
    <ScrollableBackdrop style={styles.backdrop} onClose={onClose}>
      <Pressable style={styles.sheet} onPress={() => {}}>
        <Text style={styles.title}>✏️ Add subtitle at {atLabel}</Text>
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          autoFocus
          placeholder="Type in any language (Burmese, English…)"
          placeholderTextColor={C.secondaryText}
          style={styles.input}
        />
        <Text style={styles.label}>Show for</Text>
        <View style={styles.row}>
          <Pressable
            onPress={() => setLength(null)}
            style={[styles.chip, length === null && styles.chipOn]}
          >
            <Text
              style={[styles.chipText, length === null && styles.chipTextOn]}
            >
              Auto
            </Text>
          </Pressable>
          {LENGTHS.map((s) => (
            <Pressable
              key={s}
              onPress={() => setLength(s)}
              style={[styles.chip, length === s && styles.chipOn]}
            >
              <Text
                style={[styles.chipText, length === s && styles.chipTextOn]}
              >
                {s} s
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.hint}>
          Shows {formatShort(plan.start)} – {formatShort(plan.end)} ({shown} s)
          {shown + 0.05 < seconds ? " · stops where the next line starts" : ""}
        </Text>
        {ok && (
          <Text
            style={[
              styles.fit,
              plan.fit.kind === "pushes" && { color: C.danger },
            ]}
          >
            {fitText(plan.fit, nextLabel)}
          </Text>
        )}
        <Text style={styles.hint}>
          Want it spoken? Tap “Apply changes” afterwards. The voice says it as
          written.
        </Text>
        <View style={styles.buttons}>
          <Pressable onPress={onClose} hitSlop={6}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
          <Pressable
            disabled={!ok}
            onPress={() => onAdd(text, plan.start, plan.end)}
            style={[styles.addButton, !ok && { opacity: 0.4 }]}
          >
            <Text style={styles.addText}>Add</Text>
          </Pressable>
        </View>
      </Pressable>
    </ScrollableBackdrop>
  );
}

function formatShort(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s < 10 ? "0" : ""}${s.toFixed(1)}`;
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.6)",
    justifyContent: "center",
    padding: 20,
  },
  sheet: {
    backgroundColor: C.card,
    borderRadius: 16,
    padding: 18,
    gap: 12,
    maxWidth: 560,
    width: "100%",
    alignSelf: "center",
  },
  title: { color: C.text, fontSize: 17, fontWeight: "700" },
  hint: { color: C.secondaryText, fontSize: 12 },
  fit: { color: C.text, fontSize: 13, lineHeight: 19 },
  label: { color: C.text, fontSize: 13, fontWeight: "600" },
  input: {
    color: C.text,
    fontSize: 17,
    lineHeight: 28,
    minHeight: 76,
    textAlignVertical: "top",
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    padding: 12,
  },
  row: { flexDirection: "row", gap: 6 },
  chip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: {
    borderColor: C.primaryLight,
    backgroundColor: "rgba(139,92,246,0.18)",
  },
  chipText: { color: C.secondaryText, fontSize: 13, fontWeight: "600" },
  chipTextOn: { color: C.text },
  buttons: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  link: { color: C.primaryLight, fontSize: 15, fontWeight: "700" },
  addButton: {
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 10,
    backgroundColor: C.primary,
  },
  addText: { color: "#fff", fontSize: 15, fontWeight: "700" },
});
