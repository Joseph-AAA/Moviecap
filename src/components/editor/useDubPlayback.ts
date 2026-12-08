/* eslint-disable react-hooks/immutability -- expo-video players are controlled by setting their properties. */
import { useEventListener } from "expo";
import { useVideoPlayer, type VideoPlayer } from "expo-video";

import { liveVolume } from "@/components/editor/liveVolume";
import { useEffect, useRef, useState } from "react";

import {
  heldTime,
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
/** At least this long between two speed changes of the video (ms). */
const RATE_GAP_MS = 250;
/** Check this long after a speed change that the player took it (ms). */
const RATE_CHECK_MS = 300;
/** Time now (ms), for timers and callbacks. */
const nowMs = () => Date.now();
/** Gentle catch-up: start above this gap (s), stop below NUDGE_STOP. */
const NUDGE_START = 0.08;
const NUDGE_STOP = 0.03;
/** How much faster/slower the voice plays while catching up (8%). */
const NUDGE = 0.08;
/** How often the original sound's volume is checked (it can bounce back). */
const VOLUME_CHECK_MS = 500;
/** No check this long after a slider moved it. */
const VOLUME_SETTLE_MS = 1500;
/** ✂ A jump over a cut is first expected to take this long (s)... */
const FIRST_JUMP_SECONDS = 0.15;
/** ...is never made up for by more than this (s)... */
const MAX_JUMP_SECONDS = 0.6;
/** ...and is given up after this long (ms). */
const JUMP_TIMEOUT_MS = 1500;
/** A freeze starting this soon (s) after a jump starts at once. */
const HOLD_AFTER_JUMP = 0.12;
/** How often subtitles and layers move on during a freeze (ms). */
const HOLD_TICK_MS = 100;
const EMPTY_VOLUMES: { start: number; end: number; volume: number | null }[] =
  [];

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
    /** The white ball is being dragged: the voice waits until it is let go. */
    dragging?: boolean;
    /**
     * 🔊 Original sound per part (source times): 0 = silent there, null =
     * the main original volume.
     */
    partVolumes?: { start: number; end: number; volume: number | null }[];
    /** A freeze ended and everything after it is cut: the video is over. */
    onEnd?: () => void;
  },
) {
  const { trackUri, currentTime, originalVolume, voiceVolume } = options;
  const partVolumes = options.partVolumes ?? EMPTY_VOLUMES;
  const parts = trackUri ? (options.slowParts ?? []) : [];
  const speed = options.speed ?? 1;

  // Commentary freezes: while playing, the video HOLDS on that frame for
  // the freeze length (the narrator comments), then continues. During a
  // hold it still counts as "playing" (the voice and music go on).
  const [hold, setHold] = useState<SlowPart | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTimeRef = useRef(0);
  // The time subtitles and layers follow during a freeze (see heldTime).
  const [holdTime, setHoldTime] = useState<number | null>(null);
  const holdTickRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const clearHoldTimers = () => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    if (holdTickRef.current) clearInterval(holdTickRef.current);
    holdTimerRef.current = null;
    holdTickRef.current = null;
  };
  // ✂ Cut to voice: the video jumps over the cuts while the voice simply
  // goes on. A jump takes the phone a moment (measured, `jumpSeconds`), so
  // the video lands that much further and is in step with the voice again.
  const cuts = parts.filter((p) => p.cut);
  const [jumping, setJumping] = useState(false);
  const jumpRef = useRef<{ at: number; to: number; rate: number } | null>(null);
  const jumpSecondsRef = useRef(FIRST_JUMP_SECONDS);
  const jumpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onEndRef = useRef(options.onEnd);
  useEffect(() => {
    onEndRef.current = options.onEnd;
  });
  const stopJump = () => {
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = null;
    jumpRef.current = null;
    setJumping(false);
  };
  const cutAt = (time: number) =>
    cuts.find((c) => time >= c.start - 0.02 && time < c.end - 0.02);
  /** Nothing is left after source time `time`. */
  const isOver = (time: number) =>
    player.duration > 0 && time >= player.duration - 0.15;
  /**
   * Jump to source time `from`, `late` s later than it should have been. A
   * freeze right there starts at once (landing after it would skip its line).
   */
  const jumpTo = (from: number, late: number) => {
    const freeze = parts.find(
      (p) =>
        p.pause && p.start >= from - 0.001 && p.start <= from + HOLD_AFTER_JUMP,
    );
    if (freeze) {
      startHold(freeze, late);
      return freeze.start;
    }
    const rate =
      speedAt(
        from,
        parts.filter((p) => !p.pause),
      ) * speed;
    // Never past the next freeze or cut.
    const next = parts
      .filter((p) => (p.pause || p.cut) && p.start > from)
      .reduce((t, p) => Math.min(t, p.start), from + 2);
    const to = from + Math.min((next - from) / 2, late * rate);
    jumpRef.current = { at: nowMs(), to, rate };
    setJumping(true);
    if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    jumpTimerRef.current = setTimeout(stopJump, JUMP_TIMEOUT_MS);
    player.currentTime = to;
    return to;
  };
  /**
   * ✂ While playing: the place to go when `time` is in a cut (the jump is
   * made here), or null. `over`: the rest of the video is cut.
   */
  const jumpOverCut = (time: number): { to: number; over: boolean } | null => {
    if (jumpRef.current) return null;
    const cut = cutAt(time);
    if (!cut) return null;
    if (isOver(cut.end)) return { to: cut.end, over: true };
    const late = Math.max(0, time - cut.start) + jumpSecondsRef.current;
    return { to: jumpTo(cut.end, late), over: false };
  };
  const isPlaying = options.isPlaying || hold !== null || jumping;
  const stopHold = () => {
    clearHoldTimers();
    setHold(null);
    setHoldTime(null);
  };
  // The freeze that has just ended (a late time report must not start it
  // again).
  const doneHoldRef = useRef<{ start: number; at: number } | null>(null);
  /** Hold the picture for a freeze that should have started `late` s ago. */
  const startHold = (part: SlowPart, late = 0) => {
    clearHoldTimers();
    stopJump();
    const length = (part.end - part.start) / part.speed;
    const seconds = Math.max(0.1, length / speed - late);
    const began = nowMs();
    setHold(part);
    setHoldTime(heldTime(part, late * speed));
    player.pause();
    player.currentTime = part.start;
    holdTickRef.current = setInterval(
      () =>
        setHoldTime(heldTime(part, (late + (nowMs() - began) / 1000) * speed)),
      HOLD_TICK_MS,
    );
    // ✂ The next scene follows: go there a moment early, so it shows when
    // the freeze is over.
    const cut = cutAt(part.end);
    const early = cut && !isOver(cut.end) ? jumpSecondsRef.current : 0;
    holdTimerRef.current = setTimeout(
      () => {
        stopHold();
        doneHoldRef.current = { start: part.start, at: nowMs() };
        if (cut && isOver(cut.end)) {
          onEndRef.current?.();
          return;
        }
        if (!cut) {
          player.currentTime = part.end;
          player.play();
          return;
        }
        jumpTo(cut.end, 0);
        // (Not when the next scene is a freeze too.)
        if (jumpRef.current) player.play();
      },
      Math.max(0, seconds - early) * 1000,
    );
  };
  /**
   * Call on every time update of the video (from its event). True: the
   * video is being held (nothing else should move it now).
   */
  const onVideoTime = (time: number): boolean => {
    const jump = jumpRef.current;
    // Still the place before the jump: not where the video is going.
    if (jump && Math.abs(time - jump.to) > 1) return false;
    const last = jump ? Math.min(jump.to, time) : lastTimeRef.current;
    lastTimeRef.current = time;
    if (jump && time > jump.to + 0.01 && time < jump.to + 1) {
      // The video runs again: how long did the jump take?
      const took = (nowMs() - jump.at) / 1000 - (time - jump.to) / jump.rate;
      jumpSecondsRef.current = Math.max(
        0,
        Math.min(MAX_JUMP_SECONDS, jumpSecondsRef.current * 0.6 + took * 0.4),
      );
      stopJump();
    }
    if (hold) return true;
    if (!options.isPlaying) return false;
    const done = doneHoldRef.current;
    const part = parts.find(
      (p) =>
        p.pause &&
        !(done && done.start === p.start && nowMs() - done.at < 1000) &&
        last <= p.start + 0.001 &&
        time >= p.start &&
        time - last < 1,
    );
    if (!part) return false;
    startHold(part);
    return true;
  };
  useEffect(
    () => () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      if (holdTickRef.current) clearInterval(holdTickRef.current);
      if (jumpTimerRef.current) clearTimeout(jumpTimerRef.current);
    },
    [],
  );
  const partsKey = JSON.stringify(parts);
  // Where the voice track should be for a given video (source) time.
  const voiceTimeFor = (t: number) => sourceToOutput(t, parts);
  const voice = useVideoPlayer(trackUri ?? null, (p) => {
    p.loop = false;
  });

  // Volumes (the original track is the video player's own sound). A part
  // with 🔊 Sound off (while another part has it on) is silent.
  const mainVolume =
    trackUri || options.mixing ? Math.max(0, Math.min(1, originalVolume)) : 1;
  const ownVolume = partVolumes.find(
    (r) => currentTime >= r.start && currentTime < r.end,
  );
  const silentHere = ownVolume != null && ownVolume.volume === 0;
  const targetVolume = silentHere ? 0 : mainVolume;
  // A silent part stays silent while the main slider is dragged.
  const wantedVolumeRef = useRef(targetVolume);
  const liveVolumeAtRef = useRef(0);
  const wantedVoiceRef = useRef(1);
  const silentHereRef = useRef(false);
  // Silent: the player's MUTE switch, not volume 0. expo-video copies the
  // volume back and forth after quick changes (the 0 didn't hold); while
  // muted it ignores those copies and stays truly silent.
  useEffect(() => {
    silentHereRef.current = silentHere;
    wantedVolumeRef.current = targetVolume;
    if (silentHere) {
      player.muted = true;
    } else {
      player.volume = targetVolume;
      player.muted = false;
    }
  }, [player, targetVolume, silentHere]);
  // expo-video copies the volume back when the player confirms it, so quick
  // changes (a slider, then Mute) can bounce back to an old value. Check
  // now and then and set it again (not while a slider is being dragged).
  useEffect(() => {
    const timer = setInterval(() => {
      if (nowMs() - liveVolumeAtRef.current < VOLUME_SETTLE_MS) return;
      if (silentHereRef.current) {
        if (!player.muted) player.muted = true;
      } else {
        const wanted = wantedVolumeRef.current;
        if (player.muted) player.muted = false;
        if (Math.abs(player.volume - wanted) > 0.005) player.volume = wanted;
      }
      const wantedVoice = wantedVoiceRef.current;
      if (Math.abs(voice.volume - wantedVoice) > 0.005) {
        voice.volume = wantedVoice;
      }
    }, VOLUME_CHECK_MS);
    return () => clearInterval(timer);
  }, [player, voice]);
  useEffect(() => {
    wantedVoiceRef.current = Math.max(0, Math.min(1, voiceVolume));
    voice.volume = wantedVoiceRef.current;
  }, [voice, voiceVolume]);

  // Original sound at 0: switch its track off completely. Muted sound was
  // still processed, and on some phones that got stuck when the speed
  // changed (slowed parts): the video hung, "loading" for ever.
  const originalOff =
    (Boolean(trackUri) || Boolean(options.mixing)) && originalVolume <= 0;
  const [tracksVersion, setTracksVersion] = useState(0);
  useEventListener(player, "sourceLoad", () => setTracksVersion((v) => v + 1));
  // (The player reports no chosen track until one is set, so remember
  // what was set here instead of reading it back.)
  const audioOffRef = useRef(false);
  useEffect(() => {
    try {
      if (originalOff) {
        player.audioTrack = null;
        audioOffRef.current = true;
      } else if (audioOffRef.current) {
        const first = player.availableAudioTracks[0];
        if (first) {
          player.audioTrack = first;
          audioOffRef.current = false;
        }
      }
    } catch (error) {
      console.warn("Could not switch the original sound:", error);
    }
  }, [player, originalOff, tracksVersion]);

  // A volume slider being dragged: straight to the players.
  useEffect(
    () =>
      liveVolume.subscribe((kind, value) => {
        const v = Math.max(0, Math.min(1, value));
        liveVolumeAtRef.current = nowMs();
        if (kind === "voice") {
          voice.volume = v;
          return;
        }
        // A part with 🔊 Sound off stays silent.
        if (silentHereRef.current) return;
        player.volume = v;
        // The original's track was switched off at 0: on again to hear it.
        if (v > 0 && audioOffRef.current) {
          const first = player.availableAudioTracks[0];
          if (first) {
            player.audioTrack = first;
            audioOffRef.current = false;
          }
        }
      }),
    [player, voice],
  );

  // When the voice was last jumped (it needs a moment to start again).
  const lastJumpRef = useRef(0);
  // playTogether is starting the voice first: leave it alone meanwhile.
  const startingRef = useRef(false);

  // Play / pause together.
  useEffect(() => {
    if (!trackUri) return;
    // playTogether starts the voice itself, when the picture moves.
    if (isPlaying && startingRef.current) return;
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

  // The gentle catch-up rate now applied to the voice (1 = none).
  const nudgeRef = useRef(1);
  // Stay in step (seeks, scrubbing, small drift while playing). Not
  // during a hold: the voice goes on while the picture stands still.
  useEffect(() => {
    if (
      !trackUri ||
      hold ||
      jumpRef.current ||
      options.dragging ||
      voice.status === "loading"
    )
      return;
    // The video's real time (the screen's time can be a moment old, e.g.
    // just after tapping a subtitle line).
    const expected = voiceTimeFor(player.currentTime);
    if (startingRef.current) return;
    const playing = voice.playing || isPlaying;
    const gap = voice.currentTime - expected;
    if (playing) {
      // Small gap: catch up gently — the voice plays a little slower (it
      // is ahead) or faster (behind) until it is back in step. No jump,
      // so no skipped words; the subtitles match the voice again.
      const nudge =
        Math.abs(gap) < NUDGE_STOP
          ? 1
          : Math.abs(gap) > NUDGE_START
            ? gap > 0
              ? 1 - NUDGE
              : 1 + NUDGE
            : nudgeRef.current;
      if (nudge !== nudgeRef.current) {
        nudgeRef.current = nudge;
        voice.playbackRate = speed * nudge;
      }
    }
    const allowed = playing ? MAX_PLAY_DRIFT : MAX_DRIFT;
    if (Math.abs(gap) <= allowed) return;
    // After a start or jump the voice needs a moment to sound again, so
    // don't judge it (and jump again) straight away — that skipped words.
    const now = Date.now();
    if (now - lastJumpRef.current < JUMP_SETTLE_MS) return;
    lastJumpRef.current = now;
    voice.currentTime = expected;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voice, trackUri, currentTime, partsKey, hold, options.dragging]);

  // Slowed parts: the video plays slower there (sound keeps its pitch);
  // the whole-video speed applies on top, to the voice too. (Freezes are
  // holds, not a slower rate.)
  const rate =
    speedAt(
      currentTime,
      parts.filter((p) => !p.pause),
    ) * speed;
  // The video's speed. expo-video sends a new speed to the player in the
  // background and, when the player confirms a speed, sets it again — a
  // late confirmation of the OLD speed can overwrite the new one (and they
  // bounce): the video hung, still at the old speed. So: one change at a
  // time, a gap between changes, and a check that the new speed was taken.
  const appliedRateRef = useRef<number | null>(null);
  const wantedRateRef = useRef(rate);
  const lastRateSetRef = useRef(0);
  const rateTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rateTriesRef = useRef(0);
  useEffect(() => {
    // Once (setting it again with every speed sent an extra change).
    player.preservesPitch = true;
  }, [player]);
  const applyRate = () => {
    rateTimerRef.current = null;
    const want = wantedRateRef.current;
    const wait = RATE_GAP_MS - (nowMs() - lastRateSetRef.current);
    if (wait > 0) {
      rateTimerRef.current = setTimeout(applyRate, wait);
      return;
    }
    lastRateSetRef.current = nowMs();
    appliedRateRef.current = want;
    player.playbackRate = want;
    rateTimerRef.current = setTimeout(() => {
      rateTimerRef.current = null;
      const wanted = wantedRateRef.current;
      if (Math.abs(player.playbackRate - wanted) <= 0.001) {
        rateTriesRef.current = 0;
        return;
      }
      if (rateTriesRef.current++ < 5) applyRate();
    }, RATE_CHECK_MS);
  };
  /** Set the speed again (after the video got stuck). */
  const reapplyRate = () => {
    if (rateTimerRef.current) clearTimeout(rateTimerRef.current);
    rateTriesRef.current = 0;
    lastRateSetRef.current = 0;
    applyRate();
  };
  useEffect(() => {
    wantedRateRef.current = rate;
    if (
      appliedRateRef.current !== null &&
      Math.abs(appliedRateRef.current - rate) < 0.001
    )
      return;
    // Applied just AFTER this update (not in the middle of it): changing
    // the rate makes the player report the time again, which must not
    // start a new update while this one is still running (endless loop).
    if (rateTimerRef.current) clearTimeout(rateTimerRef.current);
    rateTriesRef.current = 0;
    rateTimerRef.current = setTimeout(applyRate, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [player, rate]);
  useEffect(
    () => () => {
      if (rateTimerRef.current) clearTimeout(rateTimerRef.current);
    },
    [],
  );
  useEffect(() => {
    voice.preservesPitch = true;
    nudgeRef.current = 1;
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
    // A freeze or jump still going on must not move the video later.
    stopHold();
    stopJump();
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
    // Nothing else starts the voice until both are ready.
    startingRef.current = true;
    // ✂ Not from inside a cut: start at the scene after it.
    const cut = cutAt(player.currentTime);
    if (cut && !isOver(cut.end)) player.currentTime = cut.end;
    // A freeze right where it starts is not missed.
    lastTimeRef.current = player.currentTime - 0.001;
    doneHoldRef.current = null;
    voice.currentTime = voiceTimeFor(player.currentTime);
    const began = Date.now();
    startTimerRef.current = setInterval(() => {
      const waited = Date.now() - began;
      // The video player failed and is being loaded again (see
      // usePlayerRepair): never start the voice without the picture.
      const broken = player.status === "error";
      if (broken && waited > 2000) {
        cancelStart();
        return;
      }
      const ready =
        !broken && player.status !== "loading" && voice.status !== "loading";
      // At least a moment (a jump reports "loading" a little later), at
      // most 2 s (never stuck waiting).
      if ((ready && waited >= 150) || waited > 2000) {
        cancelStart();
        // Nothing to jump over or slow (smooth preview, no slowed parts):
        // the voice starts when the picture really moves. After a jump a
        // small phone needs up to a second for that.
        if (parts.length === 0) {
          startingRef.current = true;
          const from = player.currentTime;
          player.play();
          const pictureBegan = Date.now();
          startTimerRef.current = setInterval(() => {
            const pictureWaited = Date.now() - pictureBegan;
            if (player.currentTime - from < 0.02 && pictureWaited < 2000)
              return;
            if (startTimerRef.current) clearInterval(startTimerRef.current);
            startTimerRef.current = null;
            startingRef.current = false;
            if (!player.playing) return;
            lastJumpRef.current = Date.now();
            voice.play();
          }, 30);
          return;
        }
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
  // (The touch handlers keep the first one of these: only refs and the
  // voice player, which stays the same, are used.)
  const pauseVoice = () => voice.pause();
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
    /** Seconds the current freeze lasts (null: none). */
    holdSeconds: hold ? (hold.end - hold.start) / hold.speed / speed : null,
    /** During a freeze: the time subtitles and layers are shown for. */
    holdTime,
    stopHold,
    onVideoTime,
    jumpOverCut,
    playTogether,
    cancelStart,
    pauseVoice,
    reapplyRate,
  };
}
