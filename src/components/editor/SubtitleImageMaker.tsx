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
import type { DubSegment } from "@/types/edit";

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
    lines: DubSegment[],
    onProgress?: (done: number, total: number) => void,
  ) => Promise<SubtitleImage[]>;
}

/**
 * The subtitle area is drawn this wide (dp); the export scales the image
 * to 94% of the video width, so the text keeps the same size relative to
 * the picture as in the preview (font = 5.85% of the area width).
 */
const AREA_WIDTH = 600;
const FONT_SIZE = Math.round(AREA_WIDTH * 0.0585);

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
  const drawnRef = useRef<(() => void) | null>(null);

  // Resolve the waiting capture once the new text is fitted and drawn.
  const handleFitted = () => {
    const resolve = drawnRef.current;
    if (!resolve) return;
    drawnRef.current = null;
    void nextFrame().then(resolve);
  };

  useImperativeHandle(ref, () => ({
    make: async (lines, onProgress) => {
      const images: SubtitleImage[] = [];
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (!line.text.trim()) continue;
        await new Promise<void>((resolve) => {
          drawnRef.current = resolve;
          // A tiny change forces a redraw even when two lines share the same text.
          setText(`${line.text}${i % 2 ? "​" : ""}`);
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
            text={text}
            baseSize={FONT_SIZE}
            style={styles.subtitle}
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
  area: {
    width: AREA_WIDTH,
    alignItems: "center",
    backgroundColor: "transparent",
  },
  subtitle: {
    color: "#FFFFFF",
    fontSize: FONT_SIZE,
    lineHeight: FONT_SIZE * 1.65,
    fontWeight: "800",
    textAlign: "center",
    paddingHorizontal: 10,
    paddingVertical: 2,
    borderRadius: 6,
    overflow: "hidden",
    backgroundColor: "rgba(0,0,0,0.45)",
    textShadowColor: "#000000",
    textShadowOffset: { width: 0, height: 0 },
    textShadowRadius: 4,
  },
});
