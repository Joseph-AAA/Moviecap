import { useRef, useState } from "react";
import { File, Paths } from "expo-file-system";
import { deleteTemporaryFile } from "@/services/storage";
import {
  ActivityIndicator,
  Alert,
  Pressable,
  Share,
  Text,
  View,
} from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import { keepExportAlive } from "../../../modules/moviecap-ffmpeg";
import {
  exportStarted,
  isExportRunning,
} from "@/services/render/activeRenders";
import { exportTrimmedRange } from "@/services/render/exportTrim";
import {
  saveClipToGallery,
  saveFileToFolder,
  shareClip,
} from "@/services/shareClip";

import {
  isRenderingAvailable,
  RenderCancelledError,
  renderProjectAudio,
  renderProjectEdit,
  type RenderHandle,
  type LayerImageInput,
  type SubtitleImageInput,
} from "@/services/render/renderProject";
import { exportNeedsRender } from "@/services/timeline/editTimeline";
import { removedRanges } from "@/services/timeline/parts";
import { subtitlesAsText } from "@/services/dub/lines";
import type { EditConfig } from "@/types/edit";
import { formatClipDuration } from "@/utils/exportFormat";

const showShareError = (error: unknown) =>
  Alert.alert(
    "Could not do that",
    error instanceof Error ? error.message : String(error),
  );

interface ExportCardProps {
  projectId: string;
  /** The video being edited (original or clip). */
  sourceUri: string;
  /** Edit settings with effects, or null (clips / nothing applied). */
  config: EditConfig | null;
  /** Current trim selection in seconds. */
  range: { start: number; end: number };
  videoDuration: number;
  onExported?: () => void;
  /** Called right before exporting (e.g. to pause the background preview). */
  onExportStart?: () => void;
  /** Called when exporting ends, whatever the result. */
  onExportEnd?: () => void;
  /** Draws the Burmese subtitle images to burn in (or undefined: none). */
  prepareSubtitles?: () => Promise<SubtitleImageInput[]>;
  /** Text layers drawn as images for this export. */
  prepareLayers?: () => Promise<LayerImageInput[]>;
  /** Choose the speed of the whole finished video. */
  onSpeedChange?: (speed: number) => void;
}

/** Speeds offered for the whole finished video. */
const SPEEDS = [0.5, 0.75, 1, 1.1, 1.25, 1.5, 2];

const MIN_EXPORT_SECONDS = 0.5;
const WHOLE_VIDEO_TOLERANCE = 0.25;

/**
 * The ONE Export button. Always exports the trim selection as a new clip:
 * - with effects (cuts, transitions, freezes) when any are applied, via the
 *   FFmpeg renderer, with progress and Cancel;
 * - otherwise a quick trim.
 * The original video is never changed.
 */
export default function ExportCard({
  projectId,
  sourceUri,
  config,
  range,
  videoDuration,
  onExported,
  onExportStart,
  onExportEnd,
  prepareSubtitles,
  prepareLayers,
  onSpeedChange,
}: ExportCardProps) {
  const [progress, setProgress] = useState<number | null>(null);
  const [isTrimming, setIsTrimming] = useState(false);
  // What to export: the video (picture + sound) or only its sound (.m4a).
  const [kind, setKind] = useState<"video" | "audio" | "text">("video");
  const renderRef = useRef<RenderHandle | null>(null);

  const speed = config?.speed ?? 1;
  const withEffects = config !== null && exportNeedsRender(config);
  const canRender = isRenderingAvailable();
  const isWhole =
    range.start <= WHOLE_VIDEO_TOLERANCE &&
    range.end >= videoDuration - WHOLE_VIDEO_TOLERANCE;
  // Without the pieces removed with ✂ parts (handles / 🗑 Delete).
  const length =
    range.end -
    range.start -
    (config ? removedRanges(config) : []).reduce(
      (sum, r) =>
        sum +
        Math.max(
          0,
          Math.min(r.end, range.end) - Math.max(r.start, range.start),
        ),
      0,
    );
  const isBusy = progress !== null || isTrimming;
  // Audio only needs the edit (voice, music...) and the app's FFmpeg.
  const canAudio = config !== null && canRender;
  const audioOnly = kind === "audio" && canAudio;
  // Subtitles as plain text (only when there are Burmese lines).
  const lineCount = config?.dub?.segments.length ?? 0;
  const textOnly = kind === "text" && lineCount > 0;

  const rangeText = isWhole
    ? "whole video"
    : `${formatClipDuration(range.start)}–${formatClipDuration(range.end)}`;
  const summary = textOnly
    ? `Export ${rangeText} · subtitles as text (.txt)`
    : audioOnly
      ? `Export ${rangeText} · audio only (.m4a)`
      : withEffects
        ? canRender
          ? `Export ${rangeText} · with effects`
          : `Export ${rangeText} · effects need the latest app build`
        : `Export ${rangeText} · no effects`;

  const done = (uri: string) => {
    onExported?.();
    Alert.alert(
      "Export saved",
      "It is in MovieCap under Recent Clips. Save it to your Gallery or share it now?",
      [
        { text: "Later", style: "cancel" },
        {
          text: "📤 Share",
          onPress: () => void shareClip(uri).catch(showShareError),
        },
        {
          text: "💾 Save to Gallery",
          onPress: () =>
            void saveClipToGallery(uri)
              .then((ok) =>
                Alert.alert(
                  ok ? "Saved to Gallery" : "Not saved",
                  ok
                    ? "Find it in your phone's Gallery / Photos."
                    : "Please allow MovieCap to save to your photos and try again.",
                ),
              )
              .catch(showShareError),
        },
      ],
    );
  };

  // Audio only: share it, or save it to Files (not the Gallery: it has no
  // picture).
  const audioDone = (uri: string) => {
    const name = `M-Recap-audio-${new Date()
      .toISOString()
      .slice(0, 16)
      .replace(/[-:T]/g, "")}.m4a`;
    Alert.alert(
      "Audio ready",
      "Share it, or save it to a folder on your phone (Files, Downloads, Music…).",
      [
        { text: "Later", style: "cancel" },
        {
          text: "📤 Share",
          onPress: () => void shareClip(uri).catch(showShareError),
        },
        {
          text: "📁 Save to Files",
          onPress: () =>
            void saveFileToFolder(uri, name, "audio/mp4")
              .then((ok) => {
                if (ok)
                  Alert.alert("Saved", `${name} is in the folder you picked.`);
              })
              .catch(showShareError),
        },
      ],
    );
  };

  // Subtitles (.txt): the Burmese lines, one each, to copy into CapCut etc.
  const exportText = () => {
    const text = subtitlesAsText(config?.dub?.segments ?? [], range);
    if (!text) {
      Alert.alert("No subtitles", "There are no Burmese lines in this part.");
      return;
    }
    const name = `M-Recap-subtitles-${new Date()
      .toISOString()
      .slice(0, 16)
      .replace(/[-:T]/g, "")}.txt`;
    const lines = text.split("\n").length;
    Alert.alert(
      "Subtitles ready",
      `${lines} lines. Share them (the menu has Copy), or save a .txt file.`,
      [
        { text: "Later", style: "cancel" },
        {
          text: "📤 Share / Copy",
          onPress: () =>
            void Share.share({ message: text }).catch(showShareError),
        },
        {
          text: "📁 Save to Files",
          onPress: () => {
            void (async () => {
              const file = new File(Paths.cache, name);
              file.create({ overwrite: true });
              await file.write(text);
              const ok = await saveFileToFolder(file.uri, name, "text/plain");
              deleteTemporaryFile(file.uri);
              if (ok)
                Alert.alert("Saved", `${name} is in the folder you picked.`);
            })().catch(showShareError);
          },
        },
      ],
    );
  };

  const exportAudio = async () => {
    if (!config) return;
    setProgress(0);
    try {
      const handle = renderProjectAudio(projectId, config, setProgress, range);
      renderRef.current = handle;
      audioDone(await handle.done);
    } catch (error) {
      if (!(error instanceof RenderCancelledError)) {
        console.error("Audio export failed:", error);
        Alert.alert(
          "Export failed",
          error instanceof Error
            ? error.message.slice(0, 300)
            : "Could not export the audio.",
        );
      }
    } finally {
      renderRef.current = null;
      setProgress(null);
    }
  };

  const exportQuick = async () => {
    const ended = exportStarted();
    try {
      setIsTrimming(true);
      keepExportAlive(true);
      done(
        await exportTrimmedRange(sourceUri, projectId, range.start, range.end),
      );
    } catch (error) {
      console.error("Export failed:", error);
      Alert.alert(
        "Export failed",
        error instanceof Error ? error.message : "Could not export your video.",
      );
    } finally {
      ended();
      keepExportAlive(false);
      setIsTrimming(false);
    }
  };

  const exportWithEffects = async () => {
    if (!config) return;
    setProgress(0);
    // Burmese subtitles: drawn by the phone as images, burned in on top.
    let subtitles: SubtitleImageInput[] | undefined;
    let layers: LayerImageInput[] | undefined;
    try {
      if (prepareLayers) {
        try {
          layers = await prepareLayers();
        } catch (error) {
          console.warn("Text images failed:", error);
          throw new Error("Could not draw the text layers. Please try again.");
        }
      }
      if (prepareSubtitles) {
        try {
          subtitles = await prepareSubtitles();
        } catch (error) {
          console.warn("Subtitle images failed:", error);
          throw new Error(
            "Could not draw the Burmese subtitles. Please try again.",
          );
        }
      }
      const handle = renderProjectEdit(
        projectId,
        config,
        setProgress,
        range,
        subtitles,
        layers,
      );
      renderRef.current = handle;
      done(await handle.done);
    } catch (error) {
      if (!(error instanceof RenderCancelledError)) {
        console.error("Render failed:", error);
        Alert.alert(
          "Export failed",
          error instanceof Error
            ? error.message.slice(0, 300)
            : "Could not render the video.",
        );
      }
    } finally {
      renderRef.current = null;
      setProgress(null);
      // The subtitle pictures were only needed for this export.
      subtitles?.forEach((s) => deleteTemporaryFile(s.uri));
      // Text pictures were made for this export; images are the project's own.
      layers?.forEach((l) => {
        if (l.temporary) deleteTemporaryFile(l.uri);
      });
    }
  };

  const onExport = () => {
    if (isBusy) return;
    // An export started earlier (e.g. before leaving this page) still runs.
    if (isExportRunning()) {
      Alert.alert(
        "Another export is running",
        "Wait until it has finished (see the notification), then export again.",
      );
      return;
    }
    if (length < MIN_EXPORT_SECONDS) {
      Alert.alert("Selection too short", "Please select at least 0.5 seconds.");
      return;
    }
    if (textOnly) {
      exportText();
      return;
    }
    if (audioOnly) {
      onExportStart?.();
      void exportAudio().finally(() => onExportEnd?.());
      return;
    }
    if (withEffects && !canRender) {
      Alert.alert(
        "Effects can't be exported yet",
        "Install the latest app build to export effects. Export this part without effects instead?",
        [
          { text: "Cancel", style: "cancel" },
          { text: "Export without effects", onPress: () => void exportQuick() },
        ],
      );
      return;
    }
    onExportStart?.();
    void (withEffects ? exportWithEffects() : exportQuick()).finally(() =>
      onExportEnd?.(),
    );
  };

  return (
    <View
      style={{
        backgroundColor: C.card,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: C.border,
        padding: 14,
        gap: 10,
      }}
    >
      <Text style={{ color: C.secondaryText, fontSize: 12 }}>
        {summary} · {formatClipDuration(length)}
        {speed !== 1 ? ` → ${formatClipDuration(length / speed)}` : ""}
      </Text>

      {/* What to export: the video, or only its sound. */}
      {(canAudio || lineCount > 0) && (
        <View style={{ flexDirection: "row", gap: 6 }}>
          {(
            [
              ["video", "🎬 Video"],
              ...(canAudio ? [["audio", "🎵 Audio"]] : []),
              ...(lineCount > 0 ? [["text", "📝 Subtitles"]] : []),
            ] as ["video" | "audio" | "text", string][]
          ).map(([value, label]) => {
            const on = kind === value;
            return (
              <Pressable
                key={value}
                onPress={() => setKind(value)}
                disabled={isBusy}
                accessibilityState={{ selected: on }}
                style={{
                  flex: 1,
                  alignItems: "center",
                  paddingVertical: 8,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: on ? C.primaryLight : C.border,
                  backgroundColor: on ? "rgba(139,92,246,0.18)" : "transparent",
                }}
              >
                <Text
                  style={{
                    color: on ? C.text : C.secondaryText,
                    fontSize: 13,
                    fontWeight: on ? "700" : "500",
                  }}
                >
                  {label}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}

      {/* Speed of the whole finished video (picture and all sound). */}
      {onSpeedChange && (
        <View style={{ gap: 6 }}>
          <Text style={{ color: C.text, fontSize: 13, fontWeight: "600" }}>
            ⏩ Speed
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {SPEEDS.map((s) => {
              const on = Math.abs(s - speed) < 0.001;
              return (
                <Pressable
                  key={s}
                  onPress={() => onSpeedChange(s)}
                  disabled={isBusy}
                  style={{
                    paddingHorizontal: 11,
                    paddingVertical: 6,
                    borderRadius: 14,
                    borderWidth: 1,
                    borderColor: on ? C.primaryLight : C.border,
                    backgroundColor: on
                      ? "rgba(139,92,246,0.18)"
                      : "transparent",
                  }}
                >
                  <Text
                    style={{
                      color: on ? C.text : C.secondaryText,
                      fontSize: 13,
                      fontWeight: on ? "700" : "500",
                    }}
                  >
                    {s}×
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {speed !== 1 && (
            <Text style={{ color: C.secondaryText, fontSize: 12 }}>
              The preview plays at {speed}× too. Voices keep their normal pitch.
            </Text>
          )}
        </View>
      )}

      {progress !== null ? (
        <View style={{ gap: 8 }}>
          <View
            style={{
              height: 8,
              borderRadius: 4,
              backgroundColor: C.elevated,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                width: `${Math.round(progress * 100)}%`,
                height: "100%",
                backgroundColor: C.primary,
              }}
            />
          </View>
          <View
            style={{
              flexDirection: "row",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <Text style={{ color: C.text, fontSize: 13 }}>
              Rendering… {Math.round(progress * 100)}%
            </Text>
            <Pressable onPress={() => renderRef.current?.cancel()} hitSlop={8}>
              <Text
                style={{ color: C.danger, fontSize: 14, fontWeight: "600" }}
              >
                Cancel
              </Text>
            </Pressable>
          </View>
          <Text style={{ color: C.secondaryText, fontSize: 11 }}>
            Keep MovieCap open while rendering.
          </Text>
        </View>
      ) : (
        <Pressable
          onPress={onExport}
          disabled={isBusy || length < MIN_EXPORT_SECONDS}
          style={{
            minHeight: 48,
            borderRadius: 10,
            backgroundColor: C.primary,
            alignItems: "center",
            justifyContent: "center",
            flexDirection: "row",
            gap: 8,
            opacity: isBusy || length < MIN_EXPORT_SECONDS ? 0.6 : 1,
          }}
        >
          {isTrimming && <ActivityIndicator color="#fff" />}
          <Text
            style={{
              color: "#fff",
              fontSize: 16,
              fontWeight: "700",
              textAlign: "center",
            }}
          >
            {isTrimming
              ? "Exporting…"
              : textOnly
                ? "Export subtitles (.txt)"
                : audioOnly
                  ? "Export audio"
                  : "Export"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
