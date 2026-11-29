/* eslint-disable react-hooks/immutability -- expo-video players are controlled by setting their properties. */
import { useVideoPlayer, type VideoPlayer } from "expo-video";
import { useEffect } from "react";

import {
  sourceToOutput,
  speedAt,
  type SlowPart,
} from "@/services/timeline/stretch";

/** How far the voice may drift from the video before it is snapped back. */
const MAX_DRIFT = 0.25;

/**
 * Plays the Burmese voice track alongside the video (same timeline):
 * starts, stops and seeks with it, and applies both volumes live, so
 * slider changes are heard immediately without rendering anything.
 */
export function useDubPlayback(
  player: VideoPlayer,
  options: {
    trackUri: string | null | undefined;
    isPlaying: boolean;
    currentTime: number;
    /** 0-1 */
    originalVolume: number;
    /** 0-1 */
    voiceVolume: number;
    /**
     * Parts of the video played slower (source times). The video slows
     * there, and the voice track — made for the longer timeline — follows.
     */
    slowParts?: SlowPart[];
    /** Your own audio is mixed in: the original volume applies even without a voice. */
    mixing?: boolean;
  },
) {
  const { trackUri, isPlaying, currentTime, originalVolume, voiceVolume } =
    options;
  const parts = trackUri ? (options.slowParts ?? []) : [];
  const partsKey = JSON.stringify(parts);
  // Where the voice track should be for a given video (source) time.
  const voiceTimeFor = (t: number) => sourceToOutput(t, parts);
  const voice = useVideoPlayer(trackUri ?? null, (p) => {
    p.loop = false;
  });

  // Volumes (the original track is the video player's own sound).
  useEffect(() => {
    player.volume =
      trackUri || options.mixing ? Math.max(0, Math.min(1, originalVolume)) : 1;
  }, [player, trackUri, originalVolume, options.mixing]);
  useEffect(() => {
    voice.volume = Math.max(0, Math.min(1, voiceVolume));
  }, [voice, voiceVolume]);

  // Play / pause together.
  useEffect(() => {
    if (!trackUri) return;
    if (isPlaying) {
      voice.currentTime = voiceTimeFor(player.currentTime);
      voice.play();
    } else {
      voice.pause();
      voice.currentTime = voiceTimeFor(player.currentTime);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice, player, trackUri, isPlaying, partsKey]);

  // Stay in step (seeks, scrubbing, small drift while playing).
  useEffect(() => {
    if (!trackUri) return;
    const expected = voiceTimeFor(currentTime);
    if (Math.abs(voice.currentTime - expected) > MAX_DRIFT) {
      voice.currentTime = expected;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice, trackUri, currentTime, partsKey]);

  // Slowed parts: the video plays slower there (sound keeps its pitch).
  const rate = speedAt(currentTime, parts);
  useEffect(() => {
    player.preservesPitch = true;
    if (Math.abs(player.playbackRate - rate) > 0.001)
      player.playbackRate = rate;
  }, [player, rate]);

  // Without a voice track the video's sound is back to normal.
  useEffect(() => {
    if (!trackUri) voice.pause();
  }, [voice, trackUri]);
}
