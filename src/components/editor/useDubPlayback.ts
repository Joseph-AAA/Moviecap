/* eslint-disable react-hooks/immutability -- expo-video players are controlled by setting their properties. */
import { useEventListener } from "expo";
import { useVideoPlayer, type VideoPlayer } from "expo-video";
import { useEffect, useRef, useState } from "react";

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
    /** Whole-video speed (1 = normal): video and voice play faster/slower together. */
    speed?: number;
  },
) {
  const { trackUri, currentTime, originalVolume, voiceVolume } = options;
  const parts = trackUri ? (options.slowParts ?? []) : [];
  const speed = options.speed ?? 1;

  // Commentary freezes: while playing, the video HOLDS on that frame for
  // the freeze length (the narrator comments), then continues. During a
  // hold it still counts as "playing" (the voice and music go on).
  const [hold, setHold] = useState<SlowPart | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTimeRef = useRef(0);
  const isPlaying = options.isPlaying || hold !== null;
  const stopHold = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = null;
    setHold(null);
  };
  /** Call on every time update of the video (from its event). */
  const onVideoTime = (time: number) => {
    const last = lastTimeRef.current;
    lastTimeRef.current = time;
    if (hold || !options.isPlaying) return;
    const part = parts.find(
      (p) =>
        p.pause &&
        last <= p.start + 0.001 &&
        time >= p.start &&
        time - last < 1,
    );
    if (!part) return;
    setHold(part);
    player.pause();
    player.currentTime = part.start;
    const seconds = (part.end - part.start) / part.speed / speed;
    holdTimerRef.current = setTimeout(() => {
      holdTimerRef.current = null;
      setHold(null);
      player.currentTime = part.end;
      player.play();
    }, seconds * 1000);
  };
  useEffect(
    () => () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    },
    [],
  );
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

  // Stay in step (seeks, scrubbing, small drift while playing). Not
  // during a hold: the voice goes on while the picture stands still.
  useEffect(() => {
    if (!trackUri || hold) return;
    const expected = voiceTimeFor(currentTime);
    if (Math.abs(voice.currentTime - expected) > MAX_DRIFT) {
      voice.currentTime = expected;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice, trackUri, currentTime, partsKey, hold]);

  // Slowed parts: the video plays slower there (sound keeps its pitch);
  // the whole-video speed applies on top, to the voice too. (Freezes are
  // holds, not a slower rate.)
  const rate =
    speedAt(
      currentTime,
      parts.filter((p) => !p.pause),
    ) * speed;
  const appliedRateRef = useRef<number | null>(null);
  useEffect(() => {
    if (
      appliedRateRef.current !== null &&
      Math.abs(appliedRateRef.current - rate) < 0.001
    )
      return;
    // Applied just AFTER this update (not in the middle of it): changing
    // the rate makes the player report the time again, which must not
    // start a new update while this one is still running (endless loop).
    const timer = setTimeout(() => {
      appliedRateRef.current = rate;
      player.preservesPitch = true;
      player.playbackRate = rate;
    }, 0);
    return () => clearTimeout(timer);
  }, [player, rate]);
  useEffect(() => {
    voice.preservesPitch = true;
    if (Math.abs(voice.playbackRate - speed) > 0.001)
      voice.playbackRate = speed;
  }, [voice, speed]);

  // Safety net: when the voice file changes (AI voice being applied) the
  // player loads it in the background, and a play/pause sent meanwhile can
  // be lost: the voice then keeps talking after ⏸. Re-check when the new
  // file is ready and twice a second that the voice does what the video does.
  const shouldPlayRef = useRef(false);
  const voiceTimeRef = useRef(voiceTimeFor);
  useEffect(() => {
    shouldPlayRef.current = Boolean(trackUri) && isPlaying;
    voiceTimeRef.current = voiceTimeFor;
  });
  const syncVoice = () => {
    if (shouldPlayRef.current) {
      if (voice.playing) return;
      const at = voiceTimeRef.current(player.currentTime);
      // Not past its end (a voice that finished stays finished).
      if (voice.duration > 0 && at >= voice.duration - 0.2) return;
      voice.currentTime = at;
      voice.play();
    } else if (voice.playing) {
      voice.pause();
    }
  };
  useEventListener(voice, "statusChange", ({ status }) => {
    if (status === "readyToPlay") syncVoice();
  });
  useEffect(() => {
    const timer = setInterval(syncVoice, 500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice, player]);

  // Without a voice track the video's sound is back to normal.
  useEffect(() => {
    if (!trackUri) voice.pause();
  }, [voice, trackUri]);
  return { isPlaying, holding: hold !== null, stopHold, onVideoTime };
}
