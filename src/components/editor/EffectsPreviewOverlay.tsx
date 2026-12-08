import { useEventListener } from "expo";
import { Image } from "expo-image";
import type { VideoPlayer, VideoThumbnail } from "expo-video";
import { useEffect, useRef, useState } from "react";
import { Animated, Easing, StyleSheet, View } from "react-native";

import { freezeStillTime } from "@/services/timeline/editTimeline";
import type { FreezeEffect } from "@/types/edit";

export interface PreviewTransition {
  sourceTime: number;
  duration: number;
}

interface EffectsPreviewOverlayProps {
  player: VideoPlayer;
  /**
   * The app wrote this video itself (a moved part, a joined clip): it has a
   * key frame every second, and between them some phones give green
   * pictures. The held picture is then the next whole second (the finished
   * preview and the export show the exact one).
   */
  wholeSeconds: boolean;
  freezes: FreezeEffect[];
  transitions: PreviewTransition[];
}

/** Only treat small forward steps as normal playback (not seeks). */
const MAX_PLAYBACK_STEP = 0.6;
/** Matches the player's timeUpdateEventInterval set in VideoPreview. */
const TICK_SECONDS = 0.1;

function easeInOut(p: number): number {
  const x = Math.min(1, Math.max(0, p));
  return x * x * (3 - 2 * x); // smoothstep, same curve as the renderer
}

function zoomAt(freeze: FreezeEffect, time: number): number {
  const progress = (time - freeze.sourceTime) / freeze.duration;
  return (
    freeze.zoomFrom + (freeze.zoomTo - freeze.zoomFrom) * easeInOut(progress)
  );
}

/**
 * Approximate, live preview of timeline effects on top of the editor's
 * player. Nothing here affects the source video or the export.
 * - Freeze: while the playhead is inside a freeze's stretch, the real frame
 *   at its start is shown on top, zooming as playback advances. The video
 *   (and its AUDIO) keeps playing underneath, exactly like the export.
 * - Transition: a brief dip at each cut, approximating the dissolve.
 */
export default function EffectsPreviewOverlay({
  player,
  wholeSeconds,
  freezes,
  transitions,
}: EffectsPreviewOverlayProps) {
  const [frames, setFrames] = useState<Record<string, VideoThumbnail>>({});
  const [activeFreeze, setActiveFreeze] = useState<FreezeEffect | null>(null);

  // Stable animated values, created once.
  const [scale] = useState(() => new Animated.Value(1));
  const [dip] = useState(() => new Animated.Value(0));
  const lastTimeRef = useRef(0);
  const activeFreezeIdRef = useRef<string | null>(null);

  // Pre-capture the real frames for each freeze (sharp, aspect preserved).
  const freezeKey = freezes.map((f) => `${f.id}@${f.sourceTime}`).join("|");
  useEffect(() => {
    // Frames are keyed by freeze id, so stale ones are simply never used.
    if (freezes.length === 0) return;

    let isActive = true;

    player
      .generateThumbnailsAsync(
        freezes.map((f) => {
          const time = freezeStillTime(f);
          if (!wholeSeconds) return time;
          const next = Math.ceil(time);
          return next < player.duration - 0.1 ? next : Math.floor(time);
        }),
        { maxWidth: 1080 },
      )
      .then((thumbs) => {
        if (!isActive) return;
        const next: Record<string, VideoThumbnail> = {};
        freezes.forEach((f, i) => {
          if (thumbs[i]) next[f.id] = thumbs[i];
        });
        setFrames(next);
      })
      .catch((error) => console.warn("Freeze preview frames failed:", error));

    return () => {
      isActive = false;
    };
    // freezeKey captures the meaningful freeze changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [freezeKey, player, wholeSeconds]);

  const playDip = (duration: number) => {
    dip.setValue(0);
    Animated.sequence([
      Animated.timing(dip, {
        toValue: 0.55,
        duration: (duration * 1000) / 2,
        useNativeDriver: true,
      }),
      Animated.timing(dip, {
        toValue: 0,
        duration: (duration * 1000) / 2,
        useNativeDriver: true,
      }),
    ]).start();
  };

  useEventListener(player, "timeUpdate", ({ currentTime }) => {
    const previous = lastTimeRef.current;
    lastTimeRef.current = currentTime;

    // Which freeze (if any) covers the playhead right now.
    const freeze =
      freezes.find(
        (f) =>
          currentTime >= f.sourceTime &&
          currentTime < f.sourceTime + f.duration,
      ) ?? null;

    if ((freeze?.id ?? null) !== activeFreezeIdRef.current) {
      activeFreezeIdRef.current = freeze?.id ?? null;
      setActiveFreeze(freeze);
      if (freeze) scale.setValue(zoomAt(freeze, currentTime));
    }

    if (freeze) {
      // Glide to where the zoom will be at the next tick: smooth while
      // playing, and correct immediately when paused or scrubbed.
      const target = player.playing ? currentTime + TICK_SECONDS : currentTime;
      Animated.timing(scale, {
        toValue: zoomAt(freeze, target),
        duration: player.playing ? TICK_SECONDS * 1000 : 0,
        easing: Easing.linear,
        useNativeDriver: true,
      }).start();
      return;
    }

    // Transition dip only during normal playback, not when seeking.
    const step = currentTime - previous;
    if (step <= 0 || step > MAX_PLAYBACK_STEP || !player.playing) return;

    const transition = transitions.find(
      (t) => previous < t.sourceTime && currentTime >= t.sourceTime,
    );
    if (transition) playDip(transition.duration);
  });

  const frame = activeFreeze ? frames[activeFreeze.id] : null;

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { backgroundColor: "#000", opacity: dip },
        ]}
      />

      {activeFreeze && frame && (
        <View style={[StyleSheet.absoluteFill, styles.freezeContainer]}>
          <Animated.View
            style={[StyleSheet.absoluteFill, { transform: [{ scale }] }]}
          >
            <Image
              source={frame}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
            />
          </Animated.View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  freezeContainer: {
    backgroundColor: "#000",
    overflow: "hidden",
  },
});
