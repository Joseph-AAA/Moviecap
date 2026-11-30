import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { VolumeSlider } from "@/components/editor/DubVoiceSection";
import { MovieCapColors as C } from "@/constants/theme";
import { audioName } from "@/services/timeline/layers";
import type { AudioLayer } from "@/types/edit";

const formatSeconds = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};

/**
 * Audio tool card: add your own sound (a video's sound now, music files
 * with the next app build), and for the picked clip its volume, where in
 * the sound it starts, Delete and Done. Also the original sound's volume.
 */
export default function AudioPanel({
  audios,
  selectedId,
  disabled,
  busy,
  canPickFile,
  originalVolume,
  onAddFromVideo,
  onAddFile,
  onChange,
  onOriginalVolume,
  onDelete,
  onDone,
  onSetDefault,
  onDraggingChange,
}: {
  audios: AudioLayer[];
  selectedId: string | null;
  disabled?: boolean;
  /** Reading a picked sound. */
  busy?: boolean;
  /** This app build has the music-file picker. */
  canPickFile: boolean;
  originalVolume: number;
  onAddFromVideo: () => void;
  onAddFile: () => void;
  onChange: (id: string, patch: Partial<AudioLayer>, final: boolean) => void;
  onOriginalVolume: (value: number, final: boolean) => void;
  onDelete: (id: string) => void;
  onDone: () => void;
  /** Save the picked item as a default for every NEW video. */
  onSetDefault?: (id: string) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const selected = audios.find((a) => a.id === selectedId) ?? null;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>AUDIO</Text>
        <Text style={styles.count}>
          {audios.length === 0
            ? "OFF"
            : `${audios.length} SOUND${audios.length > 1 ? "S" : ""}`}
        </Text>
      </View>

      {busy ? (
        <View style={styles.busyRow}>
          <ActivityIndicator color="#FDBA74" />
          <Text style={styles.hint}>Reading the sound…</Text>
        </View>
      ) : (
        <View style={styles.buttonRow}>
          <Pressable
            onPress={onAddFile}
            disabled={disabled || !canPickFile}
            style={[
              styles.addButton,
              (disabled || !canPickFile) && { opacity: 0.45 },
            ]}
            accessibilityLabel="Add a music file"
          >
            <Text style={styles.addText}>🎵 Music file</Text>
          </Pressable>
          <Pressable
            onPress={onAddFromVideo}
            disabled={disabled}
            style={[styles.addButton, disabled && { opacity: 0.45 }]}
            accessibilityLabel="Use the sound of a video"
          >
            <Text style={styles.addText}>🎞 Sound from a video</Text>
          </Pressable>
        </View>
      )}
      {!canPickFile && (
        <Text style={styles.hint}>
          Music files (mp3, m4a…) can be picked after the next app update. For
          now: “Sound from a video” uses the sound of any video in your gallery.
        </Text>
      )}

      {audios.length > 0 && (
        <VolumeSlider
          label="🔊 Original sound"
          value={originalVolume}
          onChange={onOriginalVolume}
          onDraggingChange={onDraggingChange}
        />
      )}

      {!selected ? (
        <Text style={styles.hint}>
          {audios.length === 0
            ? "Add music or your own voice-over. It plays with the video and is mixed into the export."
            : "Tap a sound's bar on LAYERS to change it."}
        </Text>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={styles.label} numberOfLines={1}>
            {audioName(selected)}: {selected.name}
          </Text>
          <VolumeSlider
            label="🎵 Volume"
            value={selected.volume}
            onChange={(v, final) => onChange(selected.id, { volume: v }, final)}
            onDraggingChange={onDraggingChange}
          />
          <View style={styles.offsetRow}>
            <Text style={styles.hint}>Starts from</Text>
            <Pressable
              onPress={() =>
                onChange(
                  selected.id,
                  { offset: Math.max(0, selected.offset - 1) },
                  true,
                )
              }
              style={styles.step}
              hitSlop={4}
            >
              <Text style={styles.stepText}>−</Text>
            </Pressable>
            <Text style={styles.offsetValue}>
              {formatSeconds(selected.offset)}
            </Text>
            <Pressable
              onPress={() =>
                onChange(selected.id, { offset: selected.offset + 1 }, true)
              }
              style={styles.step}
              hitSlop={4}
            >
              <Text style={styles.stepText}>+</Text>
            </Pressable>
            <Text style={styles.hint}>
              of {formatSeconds(selected.fileDuration)}
            </Text>
          </View>
          <Text style={styles.hint}>
            On LAYERS: drag the orange bar to change when it plays, drag its
            ends to make it shorter.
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
            <Pressable onPress={() => onDelete(selected.id)} hitSlop={6}>
              <Text style={styles.delete}>Delete</Text>
            </Pressable>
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
  busyRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  buttonRow: { flexDirection: "row", gap: 8 },
  addButton: {
    flex: 1,
    alignItems: "center",
    paddingVertical: 9,
    paddingHorizontal: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#FB923C",
    backgroundColor: "rgba(251,146,60,0.12)",
  },
  addText: {
    color: "#FDBA74",
    fontSize: 13,
    fontWeight: "700",
    textAlign: "center",
  },
  hint: { color: C.secondaryText, fontSize: 12 },
  label: { color: C.text, fontSize: 13, fontWeight: "600" },
  offsetRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  step: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.elevated,
  },
  stepText: { color: C.text, fontSize: 18, fontWeight: "700", lineHeight: 20 },
  offsetValue: { color: C.text, fontSize: 14, fontWeight: "700", minWidth: 48 },
  footer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  delete: { color: "#F87171", fontSize: 14, fontWeight: "600" },
  doneButton: {
    paddingHorizontal: 18,
    paddingVertical: 9,
    borderRadius: 10,
    backgroundColor: "#EA580C",
  },
  doneText: { color: "#fff", fontSize: 14, fontWeight: "700" },
});
