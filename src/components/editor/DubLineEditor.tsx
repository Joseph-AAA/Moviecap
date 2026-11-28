import { useState } from "react";
import {
  Alert,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import type { DubSegment } from "@/types/edit";

const formatTime = (seconds: number) => {
  const m = Math.floor(seconds / 60);
  const s = seconds - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, "0")}`;
};

/**
 * Edit one Burmese line: its words and its start/end time (0.1 s steps).
 * Saving only changes the line; the voice for it is redone with
 * "Apply changes" (other lines keep their voice).
 */
export default function DubLineEditor({
  line,
  onClose,
  onSave,
  onDelete,
}: {
  line: DubSegment | null;
  onClose: () => void;
  onSave: (patch: { text: string; start: number; end: number }) => void;
  onDelete: () => void;
}) {
  return (
    <Modal
      visible={line !== null}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      {line && (
        <EditorBody
          key={line.id}
          line={line}
          onClose={onClose}
          onSave={onSave}
          onDelete={onDelete}
        />
      )}
    </Modal>
  );
}

function EditorBody({
  line,
  onClose,
  onSave,
  onDelete,
}: {
  line: DubSegment;
  onClose: () => void;
  onSave: (patch: { text: string; start: number; end: number }) => void;
  onDelete: () => void;
}) {
  const [text, setText] = useState(line.text);
  const [start, setStart] = useState(line.start);
  const [end, setEnd] = useState(line.end);
  const nudge = (which: "start" | "end", delta: number) => {
    const round = (v: number) => Math.round(v * 10) / 10;
    if (which === "start")
      setStart((v) => Math.max(0, round(Math.min(v + delta, end - 0.3))));
    else setEnd((v) => round(Math.max(v + delta, start + 0.3)));
  };
  const canSave = text.trim().length > 0;

  return (
    <Pressable style={styles.backdrop} onPress={onClose}>
      <Pressable style={styles.sheet} onPress={() => {}}>
        <Text style={styles.title}>Edit Burmese line</Text>
        {line.original ? (
          <Text style={styles.original}>{line.original}</Text>
        ) : null}

        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          style={styles.input}
          placeholder="Burmese text"
          placeholderTextColor={C.secondaryText}
        />

        {(["start", "end"] as const).map((which) => (
          <View key={which} style={styles.timeRow}>
            <Text style={styles.timeLabel}>
              {which === "start" ? "Starts" : "Ends"}
            </Text>
            <Pressable
              onPress={() => nudge(which, -0.1)}
              style={styles.step}
              hitSlop={4}
            >
              <Text style={styles.stepText}>−</Text>
            </Pressable>
            <Text style={styles.timeValue}>
              {formatTime(which === "start" ? start : end)}
            </Text>
            <Pressable
              onPress={() => nudge(which, 0.1)}
              style={styles.step}
              hitSlop={4}
            >
              <Text style={styles.stepText}>+</Text>
            </Pressable>
          </View>
        ))}

        <Text style={styles.hint}>
          Saving changes only this line. Then tap “Apply changes”: only edited
          words get a new voice; the other lines keep theirs.
        </Text>

        <View style={styles.buttons}>
          <Pressable
            onPress={() =>
              Alert.alert(
                "Delete this line?",
                "Its subtitle and voice are removed.",
                [
                  { text: "Cancel", style: "cancel" },
                  { text: "Delete", style: "destructive", onPress: onDelete },
                ],
              )
            }
            hitSlop={6}
          >
            <Text style={styles.delete}>Delete line</Text>
          </Pressable>
          <View style={{ flexDirection: "row", gap: 18 }}>
            <Pressable onPress={onClose} hitSlop={6}>
              <Text style={styles.link}>Cancel</Text>
            </Pressable>
            <Pressable
              disabled={!canSave}
              onPress={() => onSave({ text, start, end })}
              hitSlop={6}
            >
              <Text style={[styles.link, !canSave && { opacity: 0.4 }]}>
                Save
              </Text>
            </Pressable>
          </View>
        </View>
      </Pressable>
    </Pressable>
  );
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
  original: { color: C.secondaryText, fontSize: 13 },
  input: {
    color: C.text,
    fontSize: 17,
    lineHeight: 28,
    minHeight: 84,
    textAlignVertical: "top",
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 10,
    padding: 12,
  },
  timeRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  timeLabel: { color: C.secondaryText, fontSize: 13, width: 54 },
  step: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.elevated,
  },
  stepText: { color: C.text, fontSize: 20, fontWeight: "700", lineHeight: 22 },
  timeValue: {
    color: C.text,
    fontSize: 15,
    fontWeight: "700",
    minWidth: 64,
    textAlign: "center",
  },
  hint: { color: C.secondaryText, fontSize: 12 },
  buttons: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  delete: { color: "#F87171", fontSize: 14, fontWeight: "600" },
  link: { color: C.primaryLight, fontSize: 15, fontWeight: "700" },
});
