import { useEffect, useRef, useState } from "react";
import {
  PanResponder,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import {
  centredBox,
  DEFAULT_VIDEO_SCALE,
  defaultBackground,
  defaultBackgroundSource,
  FULL_BOX,
  loopPart,
} from "@/services/timeline/background";
import type { BackgroundSettings, BackgroundSource } from "@/types/edit";

export const BG_MAIN_ID = "bg-main";
export const BG_BACK_ID = "bg-back";
export const BG_MAIN_COLOR = "#38BDF8";
export const BG_BACK_COLOR = "#4ADE80";

/**
 * Background card: on/off, what is behind the video (default video, your
 * image or video, or black), resize the video or the background on the
 * preview, choose the part of a background video, save for new videos.
 */
export default function BackgroundPanel({
  background,
  videoDuration,
  disabled,
  busy,
  selectedId,
  onSelect,
  onChange,
  onPick,
  onSetDefault,
  onDraggingChange,
}: {
  background: BackgroundSettings | null | undefined;
  videoDuration: number;
  disabled?: boolean;
  busy?: boolean;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (background: BackgroundSettings) => void;
  onPick: (kind: "image" | "video") => void;
  onSetDefault: () => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const on = Boolean(background?.enabled);
  const bg = background ?? defaultBackground(videoDuration);
  const source = bg.source;

  const setSource = (next: BackgroundSource | null) =>
    onChange({ ...bg, enabled: true, source: next });

  const chips: {
    key: string;
    label: string;
    active: boolean;
    onPress: () => void;
  }[] = [
    {
      key: "default",
      label: "🌿 Default",
      active: source?.kind === "default",
      onPress: () => setSource(defaultBackgroundSource(videoDuration)),
    },
    {
      key: "image",
      label: "🖼 My image",
      active: source?.kind === "image",
      onPress: () => onPick("image"),
    },
    {
      key: "video",
      label: "🎞 My video",
      active: source?.kind === "video",
      onPress: () => onPick("video"),
    },
    {
      key: "none",
      label: "⬛ Black",
      active: source === null,
      onPress: () => setSource(null),
    },
  ];

  return (
    <View style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>BACKGROUND</Text>
        <Switch
          value={on}
          disabled={disabled}
          onValueChange={(value) => {
            if (!value && selectedId?.startsWith("bg-")) onSelect(null);
            onChange({ ...bg, enabled: value });
          }}
        />
      </View>

      {!on ? (
        <Text style={styles.hint}>
          Off: the video fills the whole picture. Turn on to make it smaller
          (cut {bg.cut} px on each side) with a background behind it.
        </Text>
      ) : (
        <>
          <View style={styles.row}>
            {chips.map((c) => (
              <Pressable
                key={c.key}
                onPress={c.onPress}
                disabled={disabled || busy}
                style={[styles.chip, c.active && styles.chipOn]}
              >
                <Text style={[styles.chipText, c.active && styles.chipTextOn]}>
                  {c.label}
                </Text>
              </Pressable>
            ))}
          </View>
          {busy && <Text style={styles.hint}>Adding…</Text>}
          {source && source.kind !== "default" && (
            <Text style={styles.hint} numberOfLines={1}>
              {source.kind === "image" ? "Image" : "Video"}:{" "}
              {source.name || "yours"}
            </Text>
          )}

          <Text style={styles.label}>✋ Resize on the video</Text>
          <View style={styles.row}>
            <Pressable
              onPress={() =>
                onSelect(selectedId === BG_MAIN_ID ? null : BG_MAIN_ID)
              }
              style={[
                styles.chip,
                selectedId === BG_MAIN_ID && {
                  borderColor: BG_MAIN_COLOR,
                  backgroundColor: "rgba(56,189,248,0.15)",
                },
              ]}
            >
              <Text style={[styles.chipText, styles.chipTextOn]}>
                🎬 Main video
              </Text>
            </Pressable>
            {source && (
              <Pressable
                onPress={() =>
                  onSelect(selectedId === BG_BACK_ID ? null : BG_BACK_ID)
                }
                style={[
                  styles.chip,
                  selectedId === BG_BACK_ID && {
                    borderColor: BG_BACK_COLOR,
                    backgroundColor: "rgba(74,222,128,0.15)",
                  },
                ]}
              >
                <Text style={[styles.chipText, styles.chipTextOn]}>
                  🌿 Background
                </Text>
              </Pressable>
            )}
          </View>
          <Text style={styles.hint}>
            Pick one, then drag its edges on the video: each edge changes only
            its own side (width or height). Drag the middle to move it.
          </Text>
          <Pressable
            onPress={() =>
              onChange({
                ...bg,
                videoBox: centredBox(DEFAULT_VIDEO_SCALE),
                backgroundBox: { ...FULL_BOX },
              })
            }
            hitSlop={6}
          >
            <Text style={styles.link}>Reset sizes (80%, centred)</Text>
          </Pressable>

          {source && source.kind !== "image" && source.fileDuration > 0 && (
            <TrimStrip
              source={source}
              videoDuration={videoDuration}
              onChange={(offset, offsetEnd) =>
                setSource({ ...source, offset, offsetEnd })
              }
              onDraggingChange={onDraggingChange}
            />
          )}

          <Pressable
            onPress={onSetDefault}
            style={styles.starButton}
            accessibilityLabel="Set this background as default for new videos"
          >
            <Text style={styles.starText}>⭐ Set as default (new videos)</Text>
          </Pressable>
        </>
      )}
    </View>
  );
}

const MIN_PART = 0.5;
const fmt = (s: number) => {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};

/**
 * The background video's whole length (even when longer than your video),
 * with left/right handles choosing the part that is used (it loops when
 * shorter than your video).
 */
function TrimStrip({
  source,
  videoDuration,
  onChange,
  onDraggingChange,
}: {
  source: BackgroundSource;
  videoDuration: number;
  onChange: (offset: number, offsetEnd: number) => void;
  onDraggingChange?: (dragging: boolean) => void;
}) {
  const [width, setWidth] = useState(0);
  const file = source.fileDuration;
  const part = loopPart(source);
  const saved = {
    from: part.from,
    to: Number.isFinite(part.to) ? part.to : file,
  };
  const [drag, setDrag] = useState<{ from: number; to: number } | null>(null);
  const shown = drag ?? saved;
  const scale = Math.max(file, videoDuration, 0.1);

  const latest = useRef({
    saved,
    width,
    scale,
    file,
    onChange,
    onDraggingChange,
  });
  useEffect(() => {
    latest.current = { saved, width, scale, file, onChange, onDraggingChange };
  });
  const startRef = useRef(saved);
  const currentRef = useRef(saved);

  const makeResponder = (end: "from" | "to") =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        startRef.current = latest.current.saved;
        currentRef.current = startRef.current;
        latest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const { width: w, scale: sc, file: f } = latest.current;
        const dt = (g.dx / Math.max(1, w)) * sc;
        const s = startRef.current;
        const next =
          end === "from"
            ? {
                from: Math.max(0, Math.min(s.from + dt, s.to - MIN_PART)),
                to: s.to,
              }
            : {
                from: s.from,
                to: Math.min(f, Math.max(s.to + dt, s.from + MIN_PART)),
              };
        currentRef.current = next;
        setDrag(next);
      },
      onPanResponderRelease: () => {
        const c = currentRef.current;
        latest.current.onChange(
          Math.round(c.from * 100) / 100,
          Math.round(c.to * 100) / 100,
        );
        setDrag(null);
        latest.current.onDraggingChange?.(false);
      },
      onPanResponderTerminate: () => {
        setDrag(null);
        latest.current.onDraggingChange?.(false);
      },
    });
  // eslint-disable-next-line react-hooks/refs
  const [responders] = useState(() => ({
    from: makeResponder("from"),
    to: makeResponder("to"),
  }));

  const x = (t: number) => (t / scale) * width;
  const loops = shown.to - shown.from < videoDuration - 0.05;

  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>🎞 Part of the background used</Text>
      <View
        style={styles.strip}
        onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      >
        {width > 0 && (
          <>
            {/* Your video's length, for comparison. */}
            <View style={[styles.videoBar, { width: x(videoDuration) }]}>
              <Text
                style={[styles.barText, { color: C.text }]}
                numberOfLines={1}
              >
                Your video {fmt(videoDuration)}
              </Text>
            </View>
            {/* The whole background file; the used part is bright. */}
            <View style={[styles.fileBar, { width: x(file) }]} />
            <View
              style={[
                styles.partBar,
                { left: x(shown.from), width: x(shown.to) - x(shown.from) },
              ]}
            >
              <Text style={styles.barText} numberOfLines={1}>
                {fmt(shown.from)}–{fmt(shown.to)}
              </Text>
            </View>
            <View
              {...responders.from.panHandlers}
              style={[styles.gripTouch, { left: x(shown.from) - 14 }]}
            >
              <View style={styles.grip} />
            </View>
            <View
              {...responders.to.panHandlers}
              style={[styles.gripTouch, { left: x(shown.to) - 14 }]}
            >
              <View style={styles.grip} />
            </View>
          </>
        )}
      </View>
      <Text style={styles.hint}>
        Background {fmt(file)} · uses {fmt(shown.from)}–{fmt(shown.to)}
        {loops ? " · repeats to fill your video" : ""}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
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
  label: { color: C.text, fontSize: 13, fontWeight: "700" },
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: C.border,
  },
  chipOn: { borderColor: "#4ADE80", backgroundColor: "rgba(74,222,128,0.15)" },
  chipText: { color: C.secondaryText, fontSize: 13 },
  chipTextOn: { color: C.text },
  hint: { color: C.secondaryText, fontSize: 12 },
  link: { color: C.primaryLight, fontSize: 13, fontWeight: "600" },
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
  strip: { height: 64, marginHorizontal: 14 },
  videoBar: {
    position: "absolute",
    top: 0,
    height: 22,
    borderRadius: 5,
    backgroundColor: C.elevated,
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  fileBar: {
    position: "absolute",
    top: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: "rgba(74,222,128,0.25)",
  },
  partBar: {
    position: "absolute",
    top: 30,
    height: 30,
    borderRadius: 6,
    backgroundColor: BG_BACK_COLOR,
    justifyContent: "center",
    paddingHorizontal: 8,
  },
  barText: { color: "#000", fontSize: 11, fontWeight: "800" },
  gripTouch: {
    position: "absolute",
    top: 24,
    width: 28,
    height: 42,
    alignItems: "center",
    justifyContent: "center",
  },
  grip: {
    width: 8,
    height: 30,
    borderRadius: 4,
    backgroundColor: "#fff",
    borderWidth: 1,
    borderColor: "#000",
  },
});
