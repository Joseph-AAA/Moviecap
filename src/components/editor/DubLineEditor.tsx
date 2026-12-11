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
import {
  SPEAKER_LABELS,
  SPEAKER_VOICES,
  speakerOfVoice,
} from "@/services/dub/geminiTts";
import type { DubSegment, Speaker } from "@/types/edit";
import ScrollableBackdrop from "@/components/ScrollableBackdrop";

const SPEAKERS: Speaker[] = ["man", "woman", "child"];

type SavePatch = {
  text: string;
  /** The 2nd subtitle (a story's other language; never spoken). */
  second?: string;
  start: number;
  end: number;
  /** Commentary lines: freeze length (seconds). */
  freeze?: number;
  /** Only when the user picked Male / Female / Kids. */
  speaker?: Speaker;
  speakerFixed?: boolean;
};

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
  currentVoice,
  onClose,
  onSave,
  onDelete,
}: {
  line: DubSegment | null;
  /** The voice speaking this line now (null: no voice yet). */
  currentVoice: string | null;
  onClose: () => void;
  onSave: (patch: SavePatch) => void;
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
          currentVoice={currentVoice}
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
  currentVoice,
  onClose,
  onSave,
  onDelete,
}: {
  line: DubSegment;
  currentVoice: string | null;
  onClose: () => void;
  onSave: (patch: SavePatch) => void;
  onDelete: () => void;
}) {
  const [text, setText] = useState(line.text);
  const [second, setSecond] = useState(line.second ?? "");
  const [start, setStart] = useState(line.start);
  const [end, setEnd] = useState(line.end);
  // The line's current voice is selected (none if it is another voice, e.g. Kore).
  const initialSpeaker: Speaker | null = currentVoice
    ? speakerOfVoice(currentVoice)
    : (line.speaker ?? "man");
  const [speaker, setSpeaker] = useState<Speaker | null>(initialSpeaker);
  const picked = speaker !== null && speaker !== initialSpeaker;
  const isComment = (line.freeze ?? 0) > 0;
  const [freeze, setFreeze] = useState(line.freeze ?? 4);
  const nudge = (which: "start" | "end", delta: number) => {
    const round = (v: number) => Math.round(v * 10) / 10;
    if (which === "start")
      setStart((v) => Math.max(0, round(Math.min(v + delta, end - 0.3))));
    else setEnd((v) => round(Math.max(v + delta, start + 0.3)));
  };
  const canSave = text.trim().length > 0;

  return (
    <ScrollableBackdrop style={styles.backdrop} onClose={onClose}>
      <Pressable style={styles.sheet} onPress={() => {}}>
        <Text style={styles.title}>Edit line</Text>
        {/* Voice for this line: the current one is selected. */}
        <View style={styles.speakerRow}>
          {SPEAKERS.map((sp) => {
            const on = sp === speaker;
            return (
              <Pressable
                key={sp}
                onPress={() => setSpeaker(sp)}
                style={[styles.speakerChip, on && styles.speakerChipOn]}
                accessibilityLabel={`${SPEAKER_LABELS[sp].label} voice`}
              >
                <Text style={[styles.speakerText, on && styles.speakerTextOn]}>
                  {SPEAKER_LABELS[sp].icon} {SPEAKER_LABELS[sp].label}
                </Text>
                <Text style={[styles.speakerVoice, on && styles.speakerTextOn]}>
                  {SPEAKER_VOICES[sp]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        {currentVoice && speaker === null ? (
          <Text style={styles.hint}>Now spoken by {currentVoice}.</Text>
        ) : null}

        {line.original ? (
          <Text style={styles.original}>{line.original}</Text>
        ) : null}

        <TextInput
          value={text}
          onChangeText={setText}
          multiline
          style={styles.input}
          placeholder="Text (spoken)"
          placeholderTextColor={C.secondaryText}
        />
        {line.second !== undefined && (
          <>
            <Text style={styles.hint}>2nd subtitle (not spoken)</Text>
            <TextInput
              value={second}
              onChangeText={setSecond}
              multiline
              style={styles.input}
              placeholder="2nd subtitle"
              placeholderTextColor={C.secondaryText}
              accessibilityLabel="2nd subtitle"
            />
          </>
        )}

        {isComment && (
          <View style={styles.timeRow}>
            <Text style={styles.timeLabel}>Freeze</Text>
            {[3, 4, 5, 6].map((sec) => (
              <Pressable
                key={sec}
                onPress={() => setFreeze(sec)}
                style={[
                  styles.speakerChip,
                  freeze === sec && styles.speakerChipOn,
                ]}
              >
                <Text
                  style={[
                    styles.speakerText,
                    freeze === sec && styles.speakerTextOn,
                  ]}
                >
                  {sec} s
                </Text>
              </Pressable>
            ))}
          </View>
        )}
        {(isComment ? (["start"] as const) : (["start", "end"] as const)).map(
          (which) => (
            <View key={which} style={styles.timeRow}>
              <Text style={styles.timeLabel}>
                {which === "start" ? (isComment ? "At" : "Starts") : "Ends"}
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
          ),
        )}

        <Text style={styles.hint}>
          Saving changes only this line. Then tap “Apply changes”: only edited
          words (or a changed Man / Woman / Child with the Auto voice) get a new
          voice; the other lines keep theirs.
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
              onPress={() =>
                onSave({
                  text,
                  ...(line.second !== undefined ? { second } : {}),
                  start,
                  end,
                  ...(isComment ? { freeze } : {}),
                  ...(picked ? { speaker: speaker!, speakerFixed: true } : {}),
                })
              }
              hitSlop={6}
            >
              <Text style={[styles.link, !canSave && { opacity: 0.4 }]}>
                Save
              </Text>
            </Pressable>
          </View>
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
  speakerRow: { flexDirection: "row", gap: 8 },
  speakerChip: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.border,
  },
  speakerChipOn: {
    borderColor: C.primaryLight,
    backgroundColor: "rgba(139,92,246,0.18)",
  },
  speakerText: { color: C.secondaryText, fontSize: 14, fontWeight: "600" },
  speakerTextOn: { color: C.text },
  speakerVoice: { color: C.secondaryText, fontSize: 11, marginTop: 1 },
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
