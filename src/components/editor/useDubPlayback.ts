/* eslint-disable react-hooks/immutability -- expo-video players are controlled by setting their properties. */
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
 * While playing, a small gap is normal (the voice takes ~0.25 s longer to
 * start sounding); jumping for it skips words. Only fix bigger gaps.
 */
const MAX_PLAY_DRIFT = 0.6;
/** After jumping the voice, wait this long before checking it again. */
const JUMP_SETTLE_MS = 1500;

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

  // When the voice was last jumped (it needs a moment to start again).
  const lastJumpRef = useRef(0);
  // playTogether is starting the voice first: leave it alone meanwhile.
  const startingRef = useRef(false);

  // Play / pause together.
  useEffect(() => {
    if (!trackUri) return;
    if (isPlaying) {
      // Jump only when out of step: a jump makes the voice load again and
      // start late (playTogether already put it in the right place).
      const at = voiceTimeFor(player.currentTime);
      if (Math.abs(voice.currentTime - at) > MAX_PLAY_DRIFT) {
        voice.currentTime = at;
        lastJumpRef.current = Date.now();
      }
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
    if (!trackUri || hold || voice.status === "loading") return;
    // The video's real time (the screen's time can be a moment old, e.g.
    // just after tapping a subtitle line).
    const expected = voiceTimeFor(player.currentTime);
    if (startingRef.current) return;
    const allowed = voice.playing || isPlaying ? MAX_PLAY_DRIFT : MAX_DRIFT;
    if (Math.abs(voice.currentTime - expected) <= allowed) return;
    // After a start or jump the voice needs a moment to sound again, so
    // don't judge it (and jump again) straight away — that skipped words.
    const now = Date.now();
    if (now - lastJumpRef.current < JUMP_SETTLE_MS) return;
    lastJumpRef.current = now;
    voice.currentTime = expected;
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
  // be lost: the voice then keeps talking after ⏸. Re-check twice a second
  // that the voice does what the video does.
  const shouldPlayRef = useRef(false);
  const voiceTimeRef = useRef(voiceTimeFor);
  useEffect(() => {
    shouldPlayRef.current = Boolean(trackUri) && isPlaying;
    voiceTimeRef.current = voiceTimeFor;
  });
  const syncVoice = () => {
    if (startingRef.current) return;
    // Still loading (after a jump): wait, or every check jumps again and
    // the voice never gets to play.
    if (voice.status === "loading") return;
    if (shouldPlayRef.current) {
      if (voice.playing) return;
      const at = voiceTimeRef.current(player.currentTime);
      // Not past its end (a voice that finished stays finished).
      if (voice.duration > 0 && at >= voice.duration - 0.2) return;
      // Jump only when really out of step (a jump makes it load again).
      if (Math.abs(voice.currentTime - at) > MAX_DRIFT) voice.currentTime = at;
      voice.play();
    } else if (voice.playing) {
      voice.pause();
    }
  };
  useEffect(() => {
    const timer = setInterval(syncVoice, 500);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice, player]);

  // ▶ / tapping a subtitle line: put the voice at the same place, wait
  // until video AND voice are ready there, then start them together — so
  // the line is read from its first word (no late start, no skipped words).
  const startTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const cancelStart = () => {
    if (startTimerRef.current) clearInterval(startTimerRef.current);
    startTimerRef.current = null;
    if (startingRef.current) {
      startingRef.current = false;
      voice.pause();
    }
  };
  const playTogether = () => {
    cancelStart();
    if (!trackUri) {
      player.play();
      return;
    }
    player.pause();
    voice.pause();
    voice.currentTime = voiceTimeFor(player.currentTime);
    const began = Date.now();
    startTimerRef.current = setInterval(() => {
      const waited = Date.now() - began;
      const ready = player.status !== "loading" && voice.status !== "loading";
      // At least a moment (a jump reports "loading" a little later), at
      // most 2 s (never stuck waiting).
      if ((ready && waited >= 150) || waited > 2000) {
        cancelStart();
        // Voice first: it takes a moment longer to really start sounding.
        startingRef.current = true;
        voice.play();
        const voiceBegan = Date.now();
        startTimerRef.current = setInterval(() => {
          const voiceWaited = Date.now() - voiceBegan;
          if (!voice.playing && voiceWaited < 600) return;
          if (startTimerRef.current) clearInterval(startTimerRef.current);
          startTimerRef.current = null;
          startingRef.current = false;
          lastJumpRef.current = Date.now();
          player.play();
        }, 20);
      }
    }, 50);
  };
  // On leaving: stop a start that is still waiting.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => cancelStart, []);

  // Without a voice track the video's sound is back to normal.
  useEffect(() => {
    if (!trackUri) voice.pause();
  }, [voice, trackUri]);
  return {
    isPlaying,
    holding: hold !== null,
    stopHold,
    onVideoTime,
    playTogether,
    cancelStart,
  };
}
