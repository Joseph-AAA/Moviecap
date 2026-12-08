import { Pressable, StyleSheet, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import { DEFAULT_CLIP_SECONDS } from "@/services/timeline/cutPlan";
import { outputDuration } from "@/services/timeline/stretch";
import type { CutSettings, DubVoice } from "@/types/edit";

type Mode = "off" | CutSettings["mode"];

const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "off", label: "Off", hint: "The whole video stays." },
  {
    id: "smart",
    label: "🧠 Smart",
    hint: "When a line ends, the video goes to the next one. Scenes without speech longer than 3 seconds stay.",
  },
  {
    id: "speech",
    label: "🗣 Speech only",
    hint: "Only video with a voice stays. Everything else is cut.",
  },
  {
    id: "clips",
    label: "🎬 Short clips",
    hint: "Recap style: each line shows short clips of its scene, a little slowed, then a freeze that zooms in.",
  },
];
const CLIP_LENGTHS = [2, 3, 4];

const clock = (seconds: number) => {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
};

/**
 * ✂ Cut to voice: the video follows the Burmese voice (see cutPlan). Only
 * the voice track is placed again: the original video is never changed.
 */
export default function CutToVoice({
  cut,
  voice,
  duration,
  waiting,
  onChange,
}: {
  cut: CutSettings | null;
  voice: DubVoice;
  duration: number;
  /** Chosen, but edited lines need "Apply changes" first. */
  waiting: boolean;
  onChange: (cut: CutSettings | null) => void;
}) {
  const mode: Mode = cut?.mode ?? "off";
  const clip = cut?.clip ?? DEFAULT_CLIP_SECONDS;
  const chosen = MODES.find((m) => m.id === mode) ?? MODES[0];
  return (
    <View style={styles.box}>
      <Text style={styles.title}>✂ CUT TO VOICE</Text>
      <View style={styles.row}>
        {MODES.map((m) => (
          <Pressable
            key={m.id}
            onPress={() => {
              if (m.id === mode) return;
              onChange(
                m.id === "off"
                  ? null
                  : m.id === "clips"
                    ? { mode: m.id, clip }
                    : { mode: m.id },
              );
            }}
            style={[styles.chip, m.id === mode && styles.chipOn]}
            accessibilityState={{ selected: m.id === mode }}
          >
            <Text style={[styles.chipText, m.id === mode && styles.chipTextOn]}>
              {m.label}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.hint}>{chosen.hint}</Text>
      {mode === "clips" && (
        <View style={styles.row}>
          <Text style={styles.label}>Longest clip</Text>
          {CLIP_LENGTHS.map((seconds) => (
            <Pressable
              key={seconds}
              onPress={() =>
                seconds !== clip && onChange({ mode: "clips", clip: seconds })
              }
              style={[styles.chip, seconds === clip && styles.chipOn]}
              accessibilityState={{ selected: seconds === clip }}
            >
              <Text
                style={[styles.chipText, seconds === clip && styles.chipTextOn]}
              >
                {seconds} s
              </Text>
            </Pressable>
          ))}
        </View>
      )}
      {waiting ? (
        <Text style={styles.hint}>
          Tap “Apply changes” below to use it (some lines need a new voice).
        </Text>
      ) : voice.cut && duration > 0 ? (
        <Text style={styles.result}>
          Video {clock(duration)} →{" "}
          {clock(outputDuration(duration, voice.slowParts ?? []))}. Your
          original video is not changed.
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { gap: 8, marginVertical: 4 },
  title: {
    color: C.secondaryText,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 0.5,
  },
  row: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
    alignItems: "center",
  },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: { borderColor: C.primary, backgroundColor: C.primary },
  chipText: { color: C.secondaryText, fontSize: 13 },
  chipTextOn: { color: "#FFFFFF", fontWeight: "700" },
  label: { color: C.secondaryText, fontSize: 13 },
  hint: { color: C.secondaryText, fontSize: 12, lineHeight: 17 },
  result: { color: C.primaryLight, fontSize: 12, lineHeight: 17 },
});
