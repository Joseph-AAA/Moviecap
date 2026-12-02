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

export const FREEZE_LENGTHS = [3, 4, 5, 6];

/**
 * "Add commentary here": the video freezes at the playhead for the chosen
 * seconds while the narrator says this Burmese line.
 */
export default function CommentaryModal({
  visible,
  atLabel,
  onClose,
  onAdd,
}: {
  visible: boolean;
  /** e.g. "0:42.3" */
  atLabel: string;
  onClose: () => void;
  onAdd: (text: string, seconds: number) => void;
}) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      {visible && <Body atLabel={atLabel} onClose={onClose} onAdd={onAdd} />}
    </Modal>
  );
}

function Body({
  atLabel,
  onClose,
  onAdd,
}: {
  atLabel: string;
  onClose: () => void;
  onAdd: (text: string, seconds: number) => void;
}) {
  const [text, setText] = useState("");
  const [seconds, setSeconds] = useState(4);
  const ok = text.trim().length > 0;
  return (
    <ScrollableBackdrop style={styles.backdrop} onClose={onClose}>
      <Pressable style={styles.sheet} onPress={() => {}}>
        <Text style={styles.title}>⏸ Add commentary at {atLabel}</Text>
        <Text style={styles.hint}>
          The video freezes here (slow zoom) while the narrator says your
          comment, then continues. Nothing of the movie is skipped.
        </Text>
        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          placeholder="Comment in Burmese, e.g. သူ့မျက်နှာကို သတိထားကြည့်ပါ…"
          placeholderTextColor={C.secondaryText}
          style={styles.input}
        />
        <Text style={styles.label}>Freeze for</Text>
        <View style={styles.row}>
          {FREEZE_LENGTHS.map((s) => (
            <Pressable
              key={s}
              onPress={() => setSeconds(s)}
              style={[styles.chip, seconds === s && styles.chipOn]}
            >
              <Text
                style={[styles.chipText, seconds === s && styles.chipTextOn]}
              >
                {s} s
              </Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.hint}>
          Then tap “Apply changes” to make its voice.
        </Text>
        <View style={styles.buttons}>
          <Pressable onPress={onClose} hitSlop={6}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
          <Pressable
            disabled={!ok}
            onPress={() => onAdd(text, seconds)}
            style={[styles.addButton, !ok && { opacity: 0.4 }]}
          >
            <Text style={styles.addText}>Add</Text>
          </Pressable>
        </View>
      </Pressable>
    </ScrollableBackdrop>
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
  hint: { color: C.secondaryText, fontSize: 12 },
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
  row: { flexDirection: "row", gap: 8 },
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
  chipText: { color: C.secondaryText, fontSize: 14, fontWeight: "600" },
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
