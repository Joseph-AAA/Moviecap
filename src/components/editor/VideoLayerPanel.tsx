import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { VolumeSlider } from "@/components/editor/DubVoiceSection";
import { MovieCapColors as C } from "@/constants/theme";
import { videoName } from "@/services/timeline/layers";
import type { VideoLayer } from "@/types/edit";
import LogoStylePicker from "@/components/editor/LogoStylePicker";

const formatSeconds = (s: number) => {
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, "0")}`;
};

/**
 * Video-on-video card: "Add video" (from the gallery), and for the picked
 * clip its sound (muted by default), where in the clip it starts, Delete
 * and Done.
 */
export default function VideoLayerPanel({
  videos,
  selectedId,
  disabled,
  busy,
  onAdd,
  onChange,
  onDelete,
  onDone,
  onSetDefault,
  adjustId,
  onAdjust,
  onDraggingChange,
  onJoinToEnd,
}: {
  videos: VideoLayer[];
  selectedId: string | null;
  disabled?: boolean;
  /** Copying a picked clip. */
  busy?: boolean;
  onAdd: () => void;
  onChange: (id: string, patch: Partial<VideoLayer>, final: boolean) => void;
  onDelete: (id: string) => void;
  onDone: () => void;
  /** Save the picked item as a default for every NEW video. */
  onSetDefault?: (id: string) => void;
  /** The logo in "✋ Move picture inside" mode (null = none). */
  adjustId?: string | null;
  onAdjust?: (id: string | null) => void;
  onDraggingChange?: (dragging: boolean) => void;
  /** ➕ Join this clip to the end of the main video (it becomes longer). */
  onJoinToEnd?: (id: string) => void;
}) {
  const selected = videos.find((v) => v.id === selectedId) ?? null;

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>VIDEO ON VIDEO</Text>
        <Text style={styles.count}>
          {videos.length === 0
            ? "OFF"
            : `${videos.length} VIDEO${videos.length > 1 ? "S" : ""}`}
        </Text>
      </View>
      <Pressable
        onPress={onAdd}
        disabled={disabled || busy}
        style={[styles.addButton, (disabled || busy) && { opacity: 0.5 }]}
        accessibilityLabel="Add a video on top"
      >
        {busy ? (
          <ActivityIndicator color="#D8B4FE" />
        ) : (
          <Text style={styles.addText}>🎞 Add video</Text>
        )}
      </Pressable>

      {!selected ? (
        <Text style={styles.hint}>
          {videos.length === 0
            ? "Show another video in a small window on top (picture-in-picture)."
            : "Tap a video window, or its bar on LAYERS, to change it."}
        </Text>
      ) : (
        <View style={{ gap: 10 }}>
          <Text style={styles.label} numberOfLines={1}>
            {videoName(selected)}: {selected.name}
          </Text>
          {selected.hasAudio ? (
            <VolumeSlider
              label={
                selected.volume > 0 ? "🔊 Its sound" : "🔇 Its sound (muted)"
              }
              value={selected.volume}
              onChange={(v, final) =>
                onChange(selected.id, { volume: v }, final)
              }
              onDraggingChange={onDraggingChange}
            />
          ) : (
            <Text style={styles.hint}>This video has no sound.</Text>
          )}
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
          <LogoStylePicker
            shape={selected.shape}
            border={selected.border}
            crop={selected.crop}
            adjusting={adjustId === selected.id}
            onAdjustChange={(on) => onAdjust?.(on ? selected.id : null)}
            accent="#C084FC"
            onChange={(patch) => onChange(selected.id, patch, true)}
          />
          <Text style={styles.hint}>
            On the video: drag to move · corner = size. On LAYERS: drag the
            purple bar to change when it plays.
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
          {onJoinToEnd && (
            <Pressable
              onPress={() => onJoinToEnd(selected.id)}
              disabled={disabled}
              style={[styles.joinButton, disabled && { opacity: 0.5 }]}
              accessibilityLabel="Join this video to the end of the main video"
            >
              <Text style={styles.joinText}>➕ Join to end of main video</Text>
              <Text style={styles.joinHint}>
                The main video becomes longer: this clip plays after it.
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
  joinButton: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#C084FC",
    backgroundColor: "rgba(192,132,252,0.12)",
    gap: 2,
  },
  joinText: { color: "#E9D5FF", fontSize: 14, fontWeight: "700" },
  joinHint: { color: C.secondaryText, fontSize: 12 },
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
    borderColor: "#C084FC",
    backgroundColor: "rgba(192,132,252,0.12)",
  },
  addText: { color: "#D8B4FE", fontSize: 14, fontWeight: "700" },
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
    backgroundColor: "#9333EA",
  },
  doneText: { color: "#fff", fontSize: 14, fontWeight: "700" },
});
