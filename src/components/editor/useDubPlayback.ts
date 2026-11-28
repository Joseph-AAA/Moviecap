/* eslint-disable react-hooks/immutability -- expo-video players are controlled by setting their properties. */
import { useVideoPlayer, type VideoPlayer } from "expo-video";
import { useEffect } from "react";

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
  },
) {
  const { trackUri, isPlaying, currentTime, originalVolume, voiceVolume } =
    options;
  const voice = useVideoPlayer(trackUri ?? null, (p) => {
    p.loop = false;
  });

  // Volumes (the original track is the video player's own sound).
  useEffect(() => {
    player.volume = trackUri ? Math.max(0, Math.min(1, originalVolume)) : 1;
  }, [player, trackUri, originalVolume]);
  useEffect(() => {
    voice.volume = Math.max(0, Math.min(1, voiceVolume));
  }, [voice, voiceVolume]);

  // Play / pause together.
  useEffect(() => {
    if (!trackUri) return;
    if (isPlaying) {
      voice.currentTime = player.currentTime;
      voice.play();
    } else {
      voice.pause();
      voice.currentTime = player.currentTime;
    }
  }, [voice, player, trackUri, isPlaying]);

  // Stay in step (seeks, scrubbing, small drift while playing).
  useEffect(() => {
    if (!trackUri) return;
    if (Math.abs(voice.currentTime - currentTime) > MAX_DRIFT) {
      voice.currentTime = currentTime;
    }
  }, [voice, trackUri, currentTime]);

  // Without a voice track the video's sound is back to normal.
  useEffect(() => {
    if (!trackUri) voice.pause();
  }, [voice, trackUri]);
}
