import { useVideoPlayer } from "expo-video";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import { DEFAULT_VOICE, DUB_VOICES } from "@/services/dub/geminiTts";
import type { DubVoice } from "@/types/edit";

interface DubVoiceSectionProps {
  voice: DubVoice | null;
  /** Making the voice: lines done / total, or null when idle. */
  progress: { done: number; total: number } | null;
  error: string | null;
  disabled?: boolean;
  originalVolume: number;
  voiceVolume: number;
  onMake: (voiceName: string) => void;
  onCancel: () => void;
  /** Speak one line with this voice; resolves with a playable file URI. */
  onTry: (voiceName: string) => Promise<string>;
  /** Live while dragging (heard immediately) and on release (saved). */
  onVolume: (kind: "original" | "voice", value: number, final: boolean) => void;
  onDraggingChange?: (dragging: boolean) => void;
}

/**
 * AI DUB step 3: pick a Gemini voice (try it on a real line), make the
 * Burmese voice track, then balance it against the original sound.
 */
export default function DubVoiceSection({
  voice,
  progress,
  error,
  disabled,
  originalVolume,
  voiceVolume,
  onMake,
  onCancel,
  onTry,
  onVolume,
  onDraggingChange,
}: DubVoiceSectionProps) {
  const [chosen, setChosen] = useState(voice?.name ?? DEFAULT_VOICE);
  const [trying, setTrying] = useState<string | null>(null);
  const tryPlayer = useVideoPlayer(null);
  const busy = progress !== null;

  const tryVoice = async () => {
    setTrying(chosen);
    try {
      const uri = await onTry(chosen);
      await tryPlayer.replaceAsync(uri);
      tryPlayer.play();
    } catch (err) {
      Alert.alert(
        "Could not try the voice",
        err instanceof Error ? err.message : String(err),
      );
    } finally {
      setTrying(null);
    }
  };

  const make = () => {
    tryPlayer.pause();
    Alert.alert(
      voice ? "Make the voice again?" : "Make the Burmese voice?",
      `Every Burmese line is spoken by “${chosen}”. The text of the lines is sent to Google Gemini.` +
        (voice ? " The current voice is replaced." : ""),
      [
        { text: "Cancel", style: "cancel" },
        { text: "Make voice", onPress: () => onMake(chosen) },
      ],
    );
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>BURMESE VOICE</Text>

      <View style={styles.voiceRow}>
        {DUB_VOICES.map((v) => {
          const on = v.name === chosen;
          return (
            <Pressable
              key={v.name}
              onPress={() => setChosen(v.name)}
              disabled={busy}
              style={[styles.chip, on && styles.chipOn]}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>
                {v.gender === "female" ? "♀" : "♂"} {v.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {busy ? (
        <View style={styles.busyRow}>
          <ActivityIndicator color={C.primaryLight} />
          <Text style={styles.busyText}>
            Making the voice… {progress.done} / {progress.total} lines
          </Text>
          <Pressable onPress={onCancel} hitSlop={8}>
            <Text style={styles.link}>Cancel</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.buttonRow}>
          <Pressable
            onPress={() => void tryVoice()}
            disabled={disabled || trying !== null}
            style={[
              styles.tryButton,
              (disabled || trying !== null) && { opacity: 0.5 },
            ]}
          >
            {trying ? (
              <ActivityIndicator size="small" color={C.primaryLight} />
            ) : (
              <Text style={styles.tryText}>▶ Try voice</Text>
            )}
          </Pressable>
          <Pressable
            onPress={make}
            disabled={disabled}
            style={[styles.makeButton, disabled && { opacity: 0.5 }]}
          >
            <Text style={styles.makeText}>
              {voice ? "🗣 Make voice again" : "🗣 Make Burmese voice"}
            </Text>
          </Pressable>
        </View>
      )}

      {error && !busy && <Text style={styles.error}>{error}</Text>}

      {voice && !busy && (
        <>
          <Text style={styles.meta}>
            Voice: {voice.name} · {voice.lineCount} lines · press play to hear
            it with the video
          </Text>
          <VolumeSlider
            label="🔊 Original sound"
            value={originalVolume}
            onChange={(v, final) => onVolume("original", v, final)}
            onDraggingChange={onDraggingChange}
          />
          <VolumeSlider
            label="🗣 Burmese voice"
            value={voiceVolume}
            onChange={(v, final) => onVolume("voice", v, final)}
            onDraggingChange={onDraggingChange}
          />
        </>
      )}
    </View>
  );
}

/** 0-100% volume bar: drag (or tap) anywhere on it. */
function VolumeSlider({
  label,
  value,
  onChange,
  onDraggingChange,
}: {
  label: string;
  value: number;
  onChange: (value: number, final: boolean) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const [width, setWidth] = useState(0);
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? value;

  const latest = useRef({ width, onChange, onDraggingChange });
  useEffect(() => {
    latest.current = { width, onChange, onDraggingChange };
  });
  const lastRef = useRef(value);

  const valueAt = (x: number) => {
    const w = Math.max(1, latest.current.width);
    return Math.round(Math.max(0, Math.min(1, x / w)) * 100) / 100;
  };

  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        latest.current.onDraggingChange?.(true);
        const v = valueAt(e.nativeEvent.locationX);
        lastRef.current = v;
        setDrag(v);
        latest.current.onChange(v, false);
      },
      onPanResponderMove: (e) => {
        const v = valueAt(e.nativeEvent.locationX);
        if (v === lastRef.current) return;
        lastRef.current = v;
        setDrag(v);
        latest.current.onChange(v, false);
      },
      onPanResponderRelease: () => {
        latest.current.onChange(lastRef.current, true);
        setDrag(null);
        latest.current.onDraggingChange?.(false);
      },
      onPanResponderTerminate: () => {
        latest.current.onChange(lastRef.current, true);
        setDrag(null);
        latest.current.onDraggingChange?.(false);
      },
    }),
  );

  return (
    <View style={styles.slider}>
      <View style={styles.sliderLabelRow}>
        <Text style={styles.sliderLabel}>{label}</Text>
        <Text style={styles.sliderValue}>{Math.round(shown * 100)}%</Text>
      </View>
      <View
        style={styles.sliderTouch}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
        {...responder.panHandlers}
      >
        <View style={styles.sliderTrack} pointerEvents="none">
          <View style={[styles.sliderFill, { width: `${shown * 100}%` }]} />
        </View>
        <View
          pointerEvents="none"
          style={[
            styles.sliderThumb,
            { left: Math.max(0, shown * width - 11) },
          ]}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: C.border,
    paddingTop: 12,
  },
  title: {
    color: C.secondaryText,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1,
  },
  voiceRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: {
    borderColor: C.primaryLight,
    backgroundColor: "rgba(139,92,246,0.18)",
  },
  chipText: { color: C.secondaryText, fontSize: 13, fontWeight: "600" },
  chipTextOn: { color: C.text },
  buttonRow: { flexDirection: "row", gap: 10 },
  tryButton: {
    minWidth: 110,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: C.primary,
  },
  tryText: { color: C.primaryLight, fontSize: 14, fontWeight: "700" },
  makeButton: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: C.primary,
  },
  makeText: { color: "#fff", fontSize: 14, fontWeight: "700" },
  busyRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  busyText: { flex: 1, color: C.text, fontSize: 13 },
  link: { color: C.primaryLight, fontSize: 14, fontWeight: "700" },
  error: { color: "#F87171", fontSize: 13 },
  meta: { color: C.secondaryText, fontSize: 12 },
  slider: { gap: 4 },
  sliderLabelRow: { flexDirection: "row", justifyContent: "space-between" },
  sliderLabel: { color: C.text, fontSize: 13, fontWeight: "600" },
  sliderValue: { color: C.secondaryText, fontSize: 13, fontWeight: "700" },
  sliderTouch: { height: 32, justifyContent: "center" },
  sliderTrack: {
    height: 6,
    borderRadius: 3,
    backgroundColor: C.elevated,
    overflow: "hidden",
  },
  sliderFill: { height: 6, backgroundColor: C.primary },
  sliderThumb: {
    position: "absolute",
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: "#fff",
    borderWidth: 2,
    borderColor: C.primary,
  },
});
