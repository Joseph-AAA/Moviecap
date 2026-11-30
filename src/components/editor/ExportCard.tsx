import { useRef, useState } from "react";
import { deleteTemporaryFile } from "@/services/storage";
import { ActivityIndicator, Alert, Pressable, Text, View } from "react-native";

import { MovieCapColors as C } from "@/constants/theme";
import { keepExportAlive } from "../../../modules/moviecap-ffmpeg";
import { exportTrimmedRange } from "@/services/render/exportTrim";
import { saveClipToGallery, shareClip } from "@/services/shareClip";

import {
  isRenderingAvailable,
  RenderCancelledError,
  renderProjectEdit,
  type RenderHandle,
  type LayerImageInput,
  type SubtitleImageInput,
} from "@/services/render/renderProject";
import { hasEditEffects } from "@/services/timeline/editTimeline";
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
  const renderRef = useRef<RenderHandle | null>(null);

  const speed = config?.speed ?? 1;
  const withEffects = config !== null && hasEditEffects(config);
  const canRender = isRenderingAvailable();
  const isWhole =
    range.start <= WHOLE_VIDEO_TOLERANCE &&
    range.end >= videoDuration - WHOLE_VIDEO_TOLERANCE;
  const length = range.end - range.start;
  const isBusy = progress !== null || isTrimming;

  const rangeText = isWhole
    ? "whole video"
    : `${formatClipDuration(range.start)}–${formatClipDuration(range.end)}`;
  const summary = withEffects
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

  const exportQuick = async () => {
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
    if (length < MIN_EXPORT_SECONDS) {
      Alert.alert("Selection too short", "Please select at least 0.5 seconds.");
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
            {isTrimming ? "Exporting…" : "Export"}
          </Text>
        </Pressable>
      )}
    </View>
  );
}
