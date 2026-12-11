import {
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
  type Ref,
} from "react";
import { StyleSheet, View } from "react-native";
import { captureRef } from "react-native-view-shot";

import FitSubtitleText from "@/components/editor/FitSubtitleText";
import {
  subtitleFontSize,
  SUBTITLE_REF_WIDTH,
  subtitleTextStyle,
  DEFAULT_SUBTITLE_LOOK,
  type SubtitleLook,
} from "@/components/editor/subtitleText";
import {
  SECOND_SUBTITLE_SCALE,
  type SubtitleCue,
} from "@/services/dub/subtitleStyle";

/** A subtitle line drawn as a transparent PNG, for burning into the export. */
export interface SubtitleImage {
  /** Source times (seconds). */
  start: number;
  end: number;
  /** file:// URI of the PNG. */
  uri: string;
}

export interface SubtitleImageMakerHandle {
  /** Draw every line as an image (same look as the preview). */
  make: (
    lines: SubtitleCue[],
    look: SubtitleLook,
    onProgress?: (done: number, total: number) => void,
  ) => Promise<SubtitleImage[]>;
}

/**
 * The subtitle area is drawn this wide (dp); the export scales the image
 * to 94% of the video width, so the text keeps the same size relative to
 * the picture as in the preview (font = 5.3% of the area width at Medium).
 */
const AREA_WIDTH = SUBTITLE_REF_WIDTH;

const nextFrame = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

/**
 * Off-screen drawing board: Burmese text is shaped by the phone itself
 * (FFmpeg on the phone can't draw text), captured as a PNG with a
 * transparent background, and later overlaid by FFmpeg.
 */
export default function SubtitleImageMaker({
  ref,
}: {
  ref?: Ref<SubtitleImageMakerHandle>;
}) {
  const viewRef = useRef<ComponentRef<typeof View>>(null);
  const [text, setText] = useState("");
  // The 2nd language under it ("" = none).
  const [second, setSecond] = useState("");
  // Texts still being fitted before the capture (1, or 2 with a 2nd one).
  const waitingRef = useRef(0);
  const [look, setLook] = useState<SubtitleLook>(DEFAULT_SUBTITLE_LOOK);
  const drawnRef = useRef<(() => void) | null>(null);

  // Resolve the waiting capture once the new text is fitted and drawn.
  const handleFitted = () => {
    const resolve = drawnRef.current;
    if (!resolve) return;
    // Both texts must be fitted before the picture is taken.
    waitingRef.current -= 1;
    if (waitingRef.current > 0) return;
    drawnRef.current = null;
    // Two more frames: the fitted text becomes visible (opacity 1) first.
    void nextFrame().then(nextFrame).then(resolve);
  };

  useImperativeHandle(ref, () => ({
    make: async (lines, chosenLook, onProgress) => {
      setLook(chosenLook);
      const images: SubtitleImage[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.text.trim()) continue;
        await new Promise<void>((resolve) => {
          drawnRef.current = resolve;
          waitingRef.current = line.second ? 2 : 1;
          // A tiny change forces a redraw even when two lines share the same text.
          setText(`${line.text}${i % 2 ? "​" : ""}`);
          setSecond(line.second ?? "");
        });
        const uri = await captureRef(viewRef, {
          format: "png",
          result: "tmpfile",
        });
        images.push({
          start: line.start,
          end: line.end,
          uri: uri.startsWith("file://") ? uri : `file://${uri}`,
        });
        onProgress?.(i + 1, lines.length);
      }
      return images;
    },
  }));

  return (
    <View pointerEvents="none" style={styles.offscreen}>
      <View ref={viewRef} collapsable={false} style={styles.area}>
        {text ? (
          <FitSubtitleText
            key={text}
            text={text}
            baseSize={subtitleFontSize(look)}
            style={subtitleTextStyle(look)}
            onFitted={handleFitted}
          />
        ) : null}
        {text && second ? (
          <FitSubtitleText
            key={`2|${text}|${second}`}
            text={second}
            baseSize={subtitleFontSize(look) * SECOND_SUBTITLE_SCALE}
            style={[subtitleTextStyle(look), styles.second]}
            onFitted={handleFitted}
          />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Far off-screen: laid out and drawable, but never seen.
  offscreen: { position: "absolute", left: -AREA_WIDTH * 3, top: 0 },
  // The 2nd subtitle: a small gap under the main one (as in the preview).
  second: { marginTop: 4 },
  area: {
    width: AREA_WIDTH,
    alignItems: "center",
    backgroundColor: "transparent",
  },
});
