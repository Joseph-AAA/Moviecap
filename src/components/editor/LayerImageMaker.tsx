import {
  useImperativeHandle,
  useRef,
  useState,
  type ComponentRef,
  type Ref,
} from "react";
import { StyleSheet, View } from "react-native";
import { captureRef } from "react-native-view-shot";

import { TEXT_REF_WIDTH, TextLayerBox } from "@/components/editor/layerText";
import type { TextLayer } from "@/types/edit";

/** A layer drawn as a transparent PNG, placed by FFmpeg in the export. */
export interface LayerImage {
  /** Source times (seconds). */
  start: number;
  end: number;
  /** Top-left corner and width, as fractions of the picture. */
  x: number;
  y: number;
  width: number;
  /** file:// URI of the PNG. */
  uri: string;
  /** Made only for this export (deleted after it). */
  temporary?: boolean;
}

export interface LayerImageMakerHandle {
  /** Draw each text exactly as on the preview. */
  makeTexts: (texts: TextLayer[]) => Promise<LayerImage[]>;
}

const nextFrame = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

/**
 * Off-screen drawing board for text layers: the phone draws the text (any
 * font, Burmese included), it is captured with a transparent background,
 * and FFmpeg overlays it on the video.
 */
export default function LayerImageMaker({
  ref,
}: {
  ref?: Ref<LayerImageMakerHandle>;
}) {
  const viewRef = useRef<ComponentRef<typeof View>>(null);
  const [layer, setLayer] = useState<TextLayer | null>(null);
  const [drawKey, setDrawKey] = useState(0);
  const drawnRef = useRef<(() => void) | null>(null);

  const handleLayout = () => {
    const resolve = drawnRef.current;
    if (!resolve) return;
    drawnRef.current = null;
    void nextFrame().then(nextFrame).then(resolve);
  };

  useImperativeHandle(ref, () => ({
    makeTexts: async (texts) => {
      const images: LayerImage[] = [];
      for (const t of texts) {
        if (!t.text.trim()) continue;
        await new Promise<void>((resolve) => {
          drawnRef.current = resolve;
          setLayer(t);
          setDrawKey((k) => k + 1);
          // Backup in case no new layout is reported.
          setTimeout(() => {
            if (drawnRef.current === resolve) handleLayout();
          }, 400);
        });
        const uri = await captureRef(viewRef, {
          format: "png",
          result: "tmpfile",
        });
        images.push({
          start: t.start,
          end: t.end,
          x: t.x,
          y: t.y,
          width: t.width,
          uri: uri.startsWith("file://") ? uri : `file://${uri}`,
          temporary: true,
        });
      }
      setLayer(null);
      return images;
    },
  }));

  return (
    <View pointerEvents="none" style={styles.offscreen}>
      <View ref={viewRef} collapsable={false} style={styles.area}>
        {layer ? (
          <TextLayerBox key={drawKey} layer={layer} onLayout={handleLayout} />
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Far off-screen: laid out and drawable, but never seen.
  offscreen: { position: "absolute", left: -TEXT_REF_WIDTH * 3, top: 0 },
  area: { alignSelf: "flex-start", backgroundColor: "transparent" },
});
