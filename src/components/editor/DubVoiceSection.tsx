import { useVideoPlayer } from "expo-video";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Reanimated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import {
  AUTO_VOICE,
  DEFAULT_VOICE,
  DUB_VOICES,
  SPEAKER_VOICES,
} from "@/services/dub/geminiTts";
import CutToVoice from "@/components/editor/CutToVoice";
import type { CutSettings, DubVoice } from "@/types/edit";

interface DubVoiceSectionProps {
  voice: DubVoice | null;
  /** Making the voice: lines done / total, or null when idle. */
  progress: { done: number; total: number } | null;
  /** What it is waiting for right now (e.g. Gemini's limit). */
  status?: string | null;
  error: string | null;
  disabled?: boolean;
  originalVolume: number;
  voiceVolume: number;
  onMake: (voiceName: string) => void;
  /** Lines edited since the voice was made: total, and how many need new words spoken. */
  pending: { total: number; respeak: number; cut?: boolean };
  /** ✂ Cut to voice as chosen (null = off). */
  cut: CutSettings | null;
  /** Length of the original video (seconds). */
  duration: number;
  onCut: (cut: CutSettings | null) => void;
  /** Update the voice for the edited lines only. */
  onApplyChanges: () => void;
  /**
   * Lines without a voice yet that the user typed (✏️ Add Subtitle), when
   * there is no voice at all: the first voice is offered as "Apply changes".
   */
  typedCount?: number;
  onCancel: () => void;
  /** Speak one line with this voice; resolves with a playable file URI. */
  onTry: (voiceName: string) => Promise<string>;
  /** Live while dragging (heard immediately) and on release (saved). */
  onVolume: (kind: "original" | "voice", value: number, final: boolean) => void;
  onDraggingChange?: (dragging: boolean) => void;
  /** The lines are an English story (texts say "English", not "Burmese"). */
  english?: boolean;
}

/**
 * AI DUB step 3: pick a Gemini voice (try it on a real line), make the
 * Burmese voice track, then balance it against the original sound.
 */
export default function DubVoiceSection({
  voice,
  progress,
  status,
  error,
  disabled,
  originalVolume,
  voiceVolume,
  onMake,
  pending,
  english,
  cut,
  duration,
  onCut,
  onApplyChanges,
  typedCount = 0,
  onCancel,
  onTry,
  onVolume,
  onDraggingChange,
}: DubVoiceSectionProps) {
  const lang = english ? "English" : "Burmese";
  const [chosen, setChosen] = useState(voice?.name ?? DEFAULT_VOICE);
  const [trying, setTrying] = useState<string | null>(null);
  // After the voice is applied, the picker is hidden unless "Change voice".
  const [changing, setChanging] = useState(false);
  const tryPlayer = useVideoPlayer(null);
  const busy = progress !== null;
  const showPicker = !voice || changing;

  // A newly applied voice closes the picker again.
  const appliedAt = voice?.generatedAt;
  const [seenAppliedAt, setSeenAppliedAt] = useState(appliedAt);
  if (appliedAt !== seenAppliedAt) {
    setSeenAppliedAt(appliedAt);
    setChanging(false);
  }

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

  // Only typed lines and no voice yet: the first voice reads as "Apply changes".
  const typedFirst = !voice && typedCount > 0;
  const apply = () => {
    tryPlayer.pause();
    if (typedFirst) {
      Alert.alert(
        "Make the voice for your subtitles?",
        `Your ${typedCount === 1 ? "line is" : `${typedCount} lines are`} spoken as written` +
          (chosen === AUTO_VOICE ? "" : ` by “${chosen}”`) +
          ". The text is sent to Google Gemini.",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Apply changes", onPress: () => onMake(chosen) },
        ],
      );
      return;
    }
    Alert.alert(
      `Apply the ${lang} voice?`,
      (chosen === AUTO_VOICE
        ? `Each ${lang} line is spoken by a man, woman or child voice ` +
          `(${SPEAKER_VOICES.man}, ${SPEAKER_VOICES.woman}, ${SPEAKER_VOICES.child}) and added to the video. `
        : `Every ${lang} line is spoken by “${chosen}” and added to the video. `) +
        "The text of the lines is sent to Google Gemini." +
        (voice ? " The current voice is replaced." : ""),
      [
        { text: "Cancel", style: "cancel" },
        { text: "Apply voice", onPress: () => onMake(chosen) },
      ],
    );
  };

  return (
    <View style={styles.section}>
      <Text style={styles.title}>BURMESE VOICE</Text>

      {busy ? (
        <View style={{ gap: 4 }}>
          <View style={styles.busyRow}>
            <ActivityIndicator color={C.primaryLight} />
            <Text style={styles.busyText}>
              Making voice… {progress.done} / {progress.total} lines
            </Text>
            <Pressable onPress={onCancel} hitSlop={8}>
              <Text style={styles.link}>Cancel</Text>
            </Pressable>
          </View>
          {status ? <Text style={styles.meta}>⏳ {status}</Text> : null}
          <Text style={styles.meta}>
            Finished lines are kept: if it stops, it continues from there.
          </Text>
        </View>
      ) : showPicker ? (
        <>
          <Pressable
            onPress={() => setChosen(AUTO_VOICE)}
            style={[
              styles.chip,
              styles.autoChip,
              chosen === AUTO_VOICE && styles.chipOn,
            ]}
          >
            <Text
              style={[
                styles.chipText,
                chosen === AUTO_VOICE && styles.chipTextOn,
              ]}
            >
              👥 Auto: 👨 {SPEAKER_VOICES.man} · 👩 {SPEAKER_VOICES.woman} · 🧒{" "}
              {SPEAKER_VOICES.child}
            </Text>
          </Pressable>
          <View style={styles.voiceRow}>
            {DUB_VOICES.map((v) => {
              const on = v.name === chosen;
              return (
                <Pressable
                  key={v.name}
                  onPress={() => setChosen(v.name)}
                  style={[styles.chip, on && styles.chipOn]}
                >
                  <Text style={[styles.chipText, on && styles.chipTextOn]}>
                    {v.gender === "female" ? "♀" : "♂"} {v.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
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
              onPress={apply}
              disabled={disabled}
              style={[styles.makeButton, disabled && { opacity: 0.5 }]}
            >
              <Text style={styles.makeText}>
                {typedFirst
                  ? `🗣 Apply changes (${typedCount} ${typedCount === 1 ? "line" : "lines"})`
                  : `🗣 Apply ${lang} voice`}
              </Text>
            </Pressable>
          </View>
          {typedFirst && (
            <Text style={styles.meta}>
              {typedCount} new {typedCount === 1 ? "voice" : "voices"} · pick a
              voice above, then Apply changes. No voice needed? Skip it: your
              subtitles still show.
            </Text>
          )}
          {changing && (
            <Pressable onPress={() => setChanging(false)} hitSlop={6}>
              <Text style={styles.meta}>
                Keep the current voice ({voice?.name})
              </Text>
            </Pressable>
          )}
        </>
      ) : (
        <View style={styles.appliedRow}>
          <Text style={styles.appliedText}>
            ✓ {lang} voice applied · {voice!.name} · {voice!.lineCount} lines
          </Text>
          <Pressable onPress={() => setChanging(true)} hitSlop={8}>
            <Text style={styles.link}>Change voice</Text>
          </Pressable>
        </View>
      )}

      {voice && !busy && !changing && (
        <CutToVoice
          cut={cut}
          voice={voice}
          duration={duration}
          waiting={pending.respeak > 0 && Boolean(pending.cut)}
          onChange={onCut}
        />
      )}

      {voice &&
        !busy &&
        !changing &&
        !voice.cut &&
        (voice.slowParts?.length ?? 0) > 0 && (
          <Text style={styles.meta}>
            🐢 Video slowed in {voice.slowParts!.length}{" "}
            {voice.slowParts!.length === 1 ? "place" : "places"} so the voice
            fits at normal speed (+
            {voice
              .slowParts!.reduce(
                (sum, p) => sum + (p.end - p.start) * (1 / p.speed - 1),
                0,
              )
              .toFixed(1)}{" "}
            s)
          </Text>
        )}

      {voice && !busy && !changing && (pending.total > 0 || pending.cut) && (
        <Pressable
          onPress={onApplyChanges}
          disabled={disabled}
          style={[styles.changesButton, disabled && { opacity: 0.5 }]}
        >
          <Text style={styles.makeText}>
            🗣 Apply changes
            {pending.total > 0
              ? ` (${pending.total} ${pending.total === 1 ? "line" : "lines"})`
              : ""}
          </Text>
          <Text style={styles.changesHint}>
            {pending.respeak > 0
              ? `${pending.respeak} new ${pending.respeak === 1 ? "voice" : "voices"} · other lines keep their voice`
              : "only times changed · no Gemini credit used"}
          </Text>
        </Pressable>
      )}

      {error && !busy && <Text style={styles.error}>{error}</Text>}

      {voice && !busy && (
        <>
          <VolumeSlider
            label="🔊 Original sound"
            value={originalVolume}
            onChange={(v, final) => onVolume("original", v, final)}
            onDraggingChange={onDraggingChange}
          />
          <VolumeSlider
            label={`🗣 ${lang} voice`}
            value={voiceVolume}
            onChange={(v, final) => onVolume("voice", v, final)}
            onDraggingChange={onDraggingChange}
          />
        </>
      )}
    </View>
  );
}

/** Snap near the ends so exactly 0% and 100% are easy to reach. */
const snap = (v: number) => {
  "worklet";
  const r = Math.round(Math.max(0, Math.min(1, v)) * 100) / 100;
  return r <= 0.03 ? 0 : r >= 0.97 ? 1 : r;
};
const STEP = 0.05;

/**
 * 0-100% volume: drag the bar, or tap − / + for 5% steps. The drag runs on
 * the display thread (gesture handler + Reanimated), so it stays smooth
 * even while the video plays and the app is busy; the page hears the new
 * volume as it changes and saves it on release.
 */
export function VolumeSlider({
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
  const [drag, setDrag] = useState<number | null>(null);
  const shown = drag ?? value;

  const pos = useSharedValue(value);
  const width = useSharedValue(0);
  const dragging = useSharedValue(false);
  const touchX = useSharedValue(0);
  // Not while dragging (the finger decides then).
  useEffect(() => {
    if (!dragging.get()) pos.set(value);
  }, [value, pos, dragging]);

  const latest = useRef({ onChange, onDraggingChange });
  useEffect(() => {
    latest.current = { onChange, onDraggingChange };
  });
  // Called from the display thread.
  const begin = (v: number) => {
    latest.current.onDraggingChange?.(true);
    setDrag(v);
    latest.current.onChange(v, false);
  };
  const move = (v: number) => {
    setDrag(v);
    latest.current.onChange(v, false);
  };
  const end = (v: number) => {
    latest.current.onChange(v, true);
    setDrag(null);
    latest.current.onDraggingChange?.(false);
  };

  // Built once; the callbacks only run on touch (they read `latest`).
  // eslint-disable-next-line react-hooks/refs
  const [pan] = useState(() =>
    Gesture.Pan()
      .minDistance(0)
      .onBegin((e) => {
        dragging.set(true);
        touchX.set(e.x);
        const v = snap(e.x / Math.max(1, width.get()));
        pos.set(v);
        scheduleOnRN(begin, v);
      })
      .onUpdate((e) => {
        const v = snap(
          (touchX.get() + e.translationX) / Math.max(1, width.get()),
        );
        if (v === pos.get()) return;
        pos.set(v);
        scheduleOnRN(move, v);
      })
      .onFinalize(() => {
        if (!dragging.get()) return;
        dragging.set(false);
        scheduleOnRN(end, pos.get());
      }),
  );

  const fillStyle = useAnimatedStyle(() => ({
    width: `${pos.get() * 100}%`,
  }));
  const thumbStyle = useAnimatedStyle(() => ({
    left: Math.max(0, Math.min(width.get() - 22, pos.get() * width.get() - 11)),
  }));

  const step = (delta: number) => {
    const next =
      Math.round(Math.max(0, Math.min(1, value + delta)) * 100) / 100;
    onChange(next, true);
  };

  return (
    <View style={styles.slider}>
      <View style={styles.sliderLabelRow}>
        <Text style={styles.sliderLabel}>{label}</Text>
        <Text style={styles.sliderValue}>{Math.round(shown * 100)}%</Text>
      </View>
      <View style={styles.sliderRow}>
        <Pressable
          onPress={() => step(-STEP)}
          style={styles.stepButton}
          hitSlop={6}
          accessibilityLabel={`${label} quieter`}
        >
          <Text style={styles.stepText}>−</Text>
        </Pressable>
        <GestureDetector gesture={pan}>
          <View
            style={styles.sliderTouch}
            onLayout={(e) => {
              width.set(e.nativeEvent.layout.width);
            }}
          >
            <View style={styles.sliderTrack} pointerEvents="none">
              <Reanimated.View style={[styles.sliderFill, fillStyle]} />
            </View>
            <Reanimated.View
              pointerEvents="none"
              style={[styles.sliderThumb, thumbStyle]}
            />
          </View>
        </GestureDetector>
        <Pressable
          onPress={() => step(STEP)}
          style={styles.stepButton}
          hitSlop={6}
          accessibilityLabel={`${label} louder`}
        >
          <Text style={styles.stepText}>+</Text>
        </Pressable>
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
  autoChip: { alignSelf: "flex-start" },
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
  tryText: {
    color: C.primaryLight,
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  makeButton: {
    flex: 1,
    paddingHorizontal: 10,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 11,
    borderRadius: 10,
    backgroundColor: C.primary,
  },
  makeText: {
    color: "#fff",
    fontSize: 14,
    fontWeight: "700",
    textAlign: "center",
  },
  changesButton: {
    alignItems: "center",
    paddingVertical: 10,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: "#16A34A",
    gap: 2,
  },
  changesHint: {
    color: "rgba(255,255,255,0.85)",
    fontSize: 12,
    textAlign: "center",
  },
  busyRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  busyText: { flex: 1, color: C.text, fontSize: 13 },
  link: { color: C.primaryLight, fontSize: 14, fontWeight: "700" },
  error: { color: "#F87171", fontSize: 13 },
  meta: { color: C.secondaryText, fontSize: 12 },
  slider: { gap: 4 },
  sliderLabelRow: { flexDirection: "row", justifyContent: "space-between" },
  sliderLabel: { color: C.text, fontSize: 13, fontWeight: "600" },
  sliderValue: { color: C.secondaryText, fontSize: 13, fontWeight: "700" },
  sliderRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  sliderTouch: { flex: 1, height: 36, justifyContent: "center" },
  stepButton: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: C.elevated,
  },
  stepText: { color: C.text, fontSize: 20, fontWeight: "700", lineHeight: 22 },
  appliedRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 10,
  },
  appliedText: { flex: 1, color: "#4ADE80", fontSize: 13, fontWeight: "600" },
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
