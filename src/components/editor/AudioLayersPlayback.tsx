/* eslint-disable react-hooks/immutability -- expo-video players are controlled by setting their properties. */
import { useVideoPlayer } from "expo-video";
import { useEffect } from "react";

import { clipTime, type SlowPart } from "@/services/timeline/stretch";
import type { AudioLayer } from "@/types/edit";

/**
 * How far a sound may drift before it is snapped back: tight when paused,
 * loose while playing (constant re-seeking makes it stutter).
 */
const MAX_DRIFT = 0.3;
const MAX_DRIFT_PLAYING = 1.0;

/**
 * Plays your own audio clips with the video preview (nothing is drawn):
 * each one starts, stops and seeks with the video and is heard only during
 * its time on LAYERS.
 */
export default function AudioLayersPlayback({
  audios,
  currentTime,
  isPlaying,
  speed = 1,
  slowParts,
}: {
  audios: AudioLayer[];
  currentTime: number;
  isPlaying: boolean;
  /** Whole-video speed (1 = normal). */
  speed?: number;
  /** ✂ Cut to voice: the sound plays on over the cuts. */
  slowParts?: SlowPart[];
}) {
  return (
    <>
      {audios.map((a) => (
        <OneAudio
          key={`${a.id}-${a.uri}`}
          layer={a}
          currentTime={currentTime}
          isPlaying={isPlaying}
          speed={speed}
          slowParts={slowParts}
        />
      ))}
    </>
  );
}

function OneAudio({
  layer,
  currentTime,
  isPlaying,
  speed,
  slowParts,
}: {
  layer: AudioLayer;
  currentTime: number;
  isPlaying: boolean;
  speed: number;
  slowParts?: SlowPart[];
}) {
  const player = useVideoPlayer(layer.uri, (p) => {
    p.loop = false;
  });
  const inside = currentTime >= layer.start && currentTime < layer.end;
  // Where the file should be for this video time.
  const fileTime = layer.offset + clipTime(slowParts, layer.start, currentTime);

  useEffect(() => {
    player.volume = Math.max(0, Math.min(1, layer.volume));
  }, [player, layer.volume]);
  useEffect(() => {
    player.preservesPitch = true;
    player.playbackRate = speed;
  }, [player, speed]);

  // Heard only while playing inside its time.
  const shouldPlay = isPlaying && inside;
  useEffect(() => {
    if (shouldPlay) {
      player.currentTime = Math.max(0, fileTime);
      player.play();
    } else {
      player.pause();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, shouldPlay]);

  // Stay in step (seeks, scrubbing, drift).
  useEffect(() => {
    if (!inside) return;
    const limit = shouldPlay ? MAX_DRIFT_PLAYING : MAX_DRIFT;
    if (Math.abs(player.currentTime - fileTime) > limit) {
      player.currentTime = Math.max(0, fileTime);
    }
  }, [player, inside, fileTime, shouldPlay]);

  return null;
}
