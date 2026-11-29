import { useEffect, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import type { VideoContentRect } from "@/components/editor/VideoPreview";
import { frameRect, GOLD, NEON_COLORS } from "@/services/timeline/frame";
import type { FrameSettings } from "@/types/edit";

/**
 * The chosen frame drawn on the preview picture (same place and thickness
 * as the export). Neon: rainbow stripes turning slowly, seen only through
 * the four sides of the frame, so the colours flow around it.
 */
export default function FrameOverlay({
  frame,
  rect,
}: {
  frame: FrameSettings | null | undefined;
  rect: VideoContentRect;
}) {
  if (!frame || rect.width <= 0) return null;
  // Work in screen points: the export's pixel sizes scaled to the picture.
  const { x, y, w, h, t } = frameRect(frame, rect.width, rect.height);
  const box = { left: rect.x + x, top: rect.y + y, width: w, height: h };

  if (frame.style === "gold") {
    const gap = Math.max(2, Math.round(t * 0.8));
    const inner = Math.max(1, Math.round(t / 3));
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <View
          style={[
            styles.abs,
            box,
            { borderWidth: Math.max(1, t), borderColor: GOLD },
          ]}
        />
        <View
          style={[
            styles.abs,
            {
              left: box.left + t + gap,
              top: box.top + t + gap,
              width: w - 2 * (t + gap),
              height: h - 2 * (t + gap),
              borderWidth: inner,
              borderColor: "rgba(212,175,55,0.85)",
            },
          ]}
        />
      </View>
    );
  }
  return <NeonFrame box={box} t={Math.max(1, t)} />;
}

function NeonFrame({
  box,
  t,
}: {
  box: { left: number; top: number; width: number; height: number };
  t: number;
}) {
  const [spin] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(spin, {
        toValue: 1,
        duration: 6000,
        easing: Easing.linear,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [spin]);
  const rotate = spin.interpolate({
    inputRange: [0, 1],
    outputRange: ["0deg", "360deg"],
  });

  // One big turning rainbow (in frame coordinates), seen through each side.
  const size = Math.hypot(box.width, box.height) * 1.2;
  const stripes = [...NEON_COLORS, NEON_COLORS[0]];
  const rainbow = (offsetX: number, offsetY: number) => (
    <Animated.View
      style={{
        position: "absolute",
        width: size,
        height: size,
        left: box.width / 2 - size / 2 - offsetX,
        top: box.height / 2 - size / 2 - offsetY,
        transform: [{ rotate }],
      }}
    >
      {stripes.map((color, i) => (
        <View key={i} style={{ flex: 1, backgroundColor: color }} />
      ))}
    </Animated.View>
  );
  const glow = Math.max(2, Math.round(t * 1.2));
  const sides = [
    { left: 0, top: 0, width: box.width, height: t },
    { left: 0, top: box.height - t, width: box.width, height: t },
    { left: 0, top: 0, width: t, height: box.height },
    { left: box.width - t, top: 0, width: t, height: box.height },
  ];

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[styles.abs, box]}>
        {/* Soft glow just inside the line. */}
        <View
          style={[
            StyleSheet.absoluteFill,
            {
              borderWidth: t + glow,
              borderColor: "rgba(255,255,255,0.12)",
            },
          ]}
        />
        {sides.map((side, i) => (
          <View key={i} style={[styles.abs, styles.clip, side]}>
            {rainbow(side.left, side.top)}
          </View>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  abs: { position: "absolute" },
  clip: { overflow: "hidden" },
});
