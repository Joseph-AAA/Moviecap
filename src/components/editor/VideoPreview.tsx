/* eslint-disable react-hooks/immutability -- expo-video players are controlled by setting their properties (currentTime, timeUpdateEventInterval). */
import { useEventListener } from "expo";
import { Image } from "expo-image";
import {
  useVideoPlayer,
  VideoView,
  type VideoThumbnail,
  type VideoTrack,
} from "expo-video";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
  type RefObject,
} from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  PanResponder,
  Pressable,
  StyleSheet,
  Text,
  Vibration,
  View,
  type TextStyle,
} from "react-native";

import BackgroundLayer from "@/components/editor/BackgroundLayer";
import { liveBlur } from "@/components/editor/liveBlur";
import { useDubPlayback } from "@/components/editor/useDubPlayback";
import { usePlayerRepair } from "@/components/editor/usePlayerRepair";
import EffectsPreviewOverlay, {
  type PreviewTransition,
} from "@/components/editor/EffectsPreviewOverlay";
import { MovieCapColors as C } from "@/constants/theme";
import {
  keptSpan,
  MIN_PART_LENGTH,
  partIndexAt,
  removedFromParts,
  sourceToStrip,
  stripMap,
  stripToSource,
  type StripMap,
} from "@/services/timeline/parts";
import {
  outputDuration,
  outputToSource,
  sourceToOutput,
  type SlowPart,
} from "@/services/timeline/stretch";
import { isExportRunning } from "@/services/render/activeRenders";
import type { BackgroundSettings, FreezeEffect, VideoPart } from "@/types/edit";
import { playableUri } from "@/utils/playableUri";

interface VideoPreviewProps {
  uri: string;
  /** Reports the trim selection (seconds) whenever the handles move. */
  onTrimChange?: (start: number, end: number) => void;
  /** Lets a parent ScrollView disable scrolling while a handle is dragged. */
  onDraggingChange?: (isDragging: boolean) => void;
  /** Reports the real video duration (seconds) once the source loads. */
  onDurationLoaded?: (duration: number) => void;
  /** Reports the playhead position (seconds) as it changes. */
  onPlayheadChange?: (time: number) => void;
  /** Jump to `time` and play; a new `key` triggers a new seek. */
  seekRequest?: { time: number; key: number } | null;
  /**
   * ✂ `uri` is a smooth preview: the cuts, slowed parts and freezes are
   * already in it, so it just plays on. Its own clock is the OUTPUT time;
   * everything else here stays in source times. `duration`: the original's.
   */
  smooth?: { parts: SlowPart[]; duration: number } | null;
  /** The smooth preview is being made (0-1): ▶ waits for it. null: no. */
  preparing?: number | null;
  /** A preview is being made, playing goes on meanwhile. null: no. */
  updating?: { title: string; progress: number } | null;
  /** An export, join or move runs: nothing plays. */
  locked?: boolean;
  /** Approximate live preview of timeline effects; null/undefined = none. */
  effectsPreview?: {
    freezes: FreezeEffect[];
    transitions: PreviewTransition[];
  } | null;
  /** Drawn ON the video (e.g. blur boxes). `rect` is where the picture is. */
  videoOverlay?: (info: VideoOverlayInfo) => ReactNode;
  /** Drawn between the playback controls and the TRIM VIDEO timeline. */
  aboveTimeline?: (info: {
    currentTime: number;
    duration: number;
    /**
     * While the white ball is dragged: where it is, as a share of the
     * whole finished video (0-1), moved directly (the page isn't redrawn then).
     */
    dragFraction: Animated.Value | null;
  }) => ReactNode;
  /**
   * True while zoomed in. The page should stop scrolling then, so every
   * drag on the picture moves the video (Android's scroll view would
   * otherwise take the drag).
   */
  onZoomChange?: (zoomed: boolean) => void;
  /**
   * Background: the main video is shown cut and smaller over it (live; the
   * export draws the same). null/off: the video fills the picture.
   */
  background?: BackgroundSettings | null;
  /**
   * ✂ Split parts: a line at each split, the part under the playhead
   * outlined with its blue handles; removed pieces are dark and skipped.
   */
  parts?: VideoPart[];
  /** A part's blue handle was moved to source time `time` (on release). */
  onPartEdge?: (partId: string, side: "start" | "end", time: number) => void;
  /**
   * ✋ A part was long-pressed on the strip and dropped at place `toIndex`
   * (0 = first) among the parts.
   */
  onMovePart?: (partId: string, toIndex: number) => void;
  /**
   * ⇋ Mirror: parts shown flipped left <-> right (source times). Only the
   * main picture flips; the background and everything on top stay normal.
   */
  mirrored?: { start: number; end: number }[];
  /** 🔊 Original sound per part (source times; 0 = silent, null = main). */
  partVolumes?: { start: number; end: number; volume: number | null }[];
  /** Drawn right under the TRIM VIDEO timeline (e.g. Split / Mirror). */
  belowTimeline?: (info: {
    currentTime: number;
    duration: number;
  }) => ReactNode;
  /** Fixed picture height (landscape: smaller, so the timelines fit). */
  videoHeight?: number;
  /** The page is being measured (just turned): the picture is hidden. */
  measuring?: boolean;
  /**
   * The video's upright shape saved with the project (e.g. 720 × 1280), used
   * until the player knows it: without a shape the picture filled the whole
   * width for a moment after opening.
   */
  pictureSize?: { width: number; height: number } | null;
  /** Whole-video speed for the preview (1 = normal). */
  playbackSpeed?: number;
  /** AI Dub: Burmese voice track played with the video, and both volumes (0-1). */
  dubAudio?: {
    /** null: no Burmese voice (only your own audio is mixed in). */
    trackUri: string | null;
    originalVolume: number;
    voiceVolume: number;
    /** Parts played slower so long Burmese lines fit (source times). */
    slowParts?: SlowPart[];
  } | null;
}

/** Where the picture sits inside the player area (black bars excluded). */
const ZOOM_STEP = 0.5;
const MAX_ZOOM = 4;

export interface VideoOverlayInfo {
  currentTime: number;
  /** The whole picture (text, images, frame, subtitles use it). */
  rect: VideoContentRect;
  /**
   * Where the main video's own (uncut) picture is: smaller with a
   * background (blur boxes follow it); otherwise the same as `rect`.
   */
  mainRect: VideoContentRect;
  isPlaying: boolean;
  /** The video's view, for live blur boxes (null in builds without expo-blur). */
  blurTarget: RefObject<ComponentRef<typeof View> | null> | null;
}

export interface VideoContentRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const MIN_TRIM_DURATION = 0.5;
/** Seconds before the end that count as "at the end" for play/restart. */
/** Playing but the time hasn't moved for this long (ms): un-stick it. */
const STALL_MS = 700;
/** The player stops this much before the real end of the video (s). */
const END_MARGIN = 0.1;
/** Fling of the zoomed picture: glide distance = speed x this (ms)... */
const FLING_MS = 220;
/** ...over this long, slowing down. */
const FLING_DURATION_MS = 450;
/** While dragging the white ball, the video jumps at most this often (ms). */
const DRAG_SEEK_MS = 80;
/** Time now (ms), for touch handlers. */
const clockMs = () => Date.now();
/** A line in the development server's log (nothing in the real app). */
const trace = (text: string) => {
  if (__DEV__) console.log(`[player] ${text}`);
};
const END_TOLERANCE = 0.15;
const NO_SLOW_PARTS: SlowPart[] = [];
/** A smooth preview is never sent closer to its end than this (s). */
const SMOOTH_END_MARGIN = 0.25;
/** After a drag a slow phone may report the old place for this long (ms). */
const DRAG_SETTLE_MS = 1500;
/** Another file is being loaded: its times count again after this (ms). */
const SWITCH_TIMEOUT_MS = 3000;
const HANDLE_TOUCH_WIDTH = 44;
const PLAYHEAD_TOUCH_WIDTH = 40;
const PART_HANDLE_TOUCH_WIDTH = 30;
/** While playing the page is redrawn this often at most. */
const REDRAW_MS = 240;
/** ✂ Split parts on the strip: rounded corners, a dark gap between them. */
const PART_RADIUS = 10;
const PART_GAP = 4;
const EDGE_BORDER = 20;
/** Finger movement (px) still counted as a tap on a strip handle. */
const TAP_SLOP = 6;
/** Hold a finger this long on a part (without sliding) to pick it up. */
const LONG_PRESS_MS = 450;
/** A picked-up part is drawn at least this wide (pixels), even a tiny one. */
const LIFTED_MIN_WIDTH = 64;
/** No length from the player after this long: the video can't be opened. */
const LOAD_TIMEOUT_MS = 20000;

export default function VideoPreview({
  uri,
  onTrimChange,
  onDraggingChange,
  onDurationLoaded,
  onPlayheadChange,
  seekRequest,
  smooth = null,
  preparing = null,
  updating = null,
  locked = false,
  effectsPreview,
  videoOverlay,
  aboveTimeline,
  parts,
  onPartEdge,
  onMovePart,
  mirrored,
  partVolumes,
  belowTimeline,
  videoHeight,
  measuring = false,
  pictureSize,
  playbackSpeed = 1,
  onZoomChange,
  dubAudio,
  background,
}: VideoPreviewProps) {
  const videoUri = useMemo(() => playableUri(uri), [uri]);
  const player = useVideoPlayer(videoUri);

  // The touch handlers are made once: they must use the player of now (a
  // file that could not be loaded gives a new player).
  const playerRef = useRef(player);
  useEffect(() => {
    playerRef.current = player;
  }, [player]);
  // ▶ starts as soon as the (smooth) preview is made and loaded.
  const [waitingToPlay, setWaitingToPlay] = useState(false);
  const isPreparing = preparing !== null;
  const isPlayingRef = useRef(false);
  // Which file is really loaded (a new one needs a moment).
  const [loadedUri, setLoadedUri] = useState<string | null>(null);
  // Source time <-> the time inside the file that is playing (the same,
  // except for a smooth preview).
  const smoothRef = useRef(smooth);
  useEffect(() => {
    smoothRef.current = smooth;
  }, [smooth]);
  const toPlayer = (time: number) =>
    smoothRef.current ? sourceToOutput(time, smoothRef.current.parts) : time;
  /** Where to send the player for a source time: never after the last
   * picture of a smooth preview (the player then showed nothing). */
  const seekPlace = (time: number) =>
    smoothRef.current
      ? Math.max(
          0,
          Math.min(
            toPlayer(time),
            toPlayer(smoothRef.current.duration) - SMOOTH_END_MARGIN,
          ),
        )
      : time;
  const fromPlayer = (time: number) =>
    smoothRef.current ? outputToSource(time, smoothRef.current.parts) : time;
  // Another file was chosen: until it is loaded the player still reports
  // times of the old one, which can have another clock.
  const switchUntilRef = useRef(0);
  const shownUriRef = useRef(videoUri);
  useEffect(() => {
    if (shownUriRef.current === videoUri) return;
    shownUriRef.current = videoUri;
    switchUntilRef.current = clockMs() + SWITCH_TIMEOUT_MS;
    // Playing (an updated preview is ready): go on in the new file.
    if (!isPlayingRef.current) return;
    playerRef.current.pause();
    const timer = setTimeout(() => setWaitingToPlay(true), 0);
    return () => clearTimeout(timer);
  }, [videoUri]);

  const blurTargetRef = useRef<ComponentRef<typeof View> | null>(null);
  const [playerPlaying, setPlayerPlaying] = useState(player.playing);
  useEventListener(player, "playingChange", ({ isPlaying: now }) =>
    setPlayerPlaying(now),
  );
  // Safety net: a play/pause event can be missed while files are swapped
  // (e.g. while the AI voice is being applied), and then ▶/Ⅱ and the voice
  // no longer follow the video. Check the real player twice a second.
  useEffect(() => {
    const timer = setInterval(() => setPlayerPlaying(player.playing), 500);
    return () => clearInterval(timer);
  }, [player]);

  const [currentTime, setCurrentTime] = useState(0);
  // "Playing" also covers a commentary freeze (the video holds on a frame
  // while the narrator comments).
  const [isDragging, setIsDragging] = useState(false);
  const stopAtEndRef = useRef(() => {});
  // The newest "play" and "is it playing" (also during a freeze): the touch
  // handlers are made only once, when the page opens, before there is a voice.
  const startPlayingRef = useRef(() => {});
  // Set when playback runs off the end of the video (see startPlaying).
  const endedRef = useRef(false);
  const playback = useDubPlayback(player, {
    trackUri: dubAudio?.trackUri,
    isPlaying: playerPlaying,
    currentTime,
    originalVolume: dubAudio?.originalVolume ?? 1,
    voiceVolume: dubAudio?.voiceVolume ?? 1,
    // Already in a smooth preview: video and voice simply play on.
    slowParts: smooth ? undefined : dubAudio?.slowParts,
    mixing: dubAudio != null,
    speed: playbackSpeed,
    dragging: isDragging,
    partVolumes,
    onEnd: () => stopAtEndRef.current(),
  });
  // ❄ A held picture slowly zooms in (like the export).
  const hasFreezes = Boolean(dubAudio?.slowParts?.some((p) => p.pause));
  const [holdZoom] = useState(() => new Animated.Value(1));
  const holdSeconds = playback.holdSeconds;
  useEffect(() => {
    if (holdSeconds === null) {
      // The next picture needs a moment: no jump back to the small one.
      const timer = setTimeout(() => holdZoom.setValue(1), 150);
      return () => clearTimeout(timer);
    }
    holdZoom.setValue(1);
    const zooming = Animated.timing(holdZoom, {
      toValue: 1.12,
      duration: holdSeconds * 1000,
      easing: Easing.linear,
      useNativeDriver: true,
    });
    zooming.start();
    return () => zooming.stop();
  }, [holdZoom, holdSeconds]);
  const isPlaying = playback.isPlaying;
  const [duration, setDuration] = useState(0);
  // The player never opened the video (error, or no length after a while):
  // say so instead of a page that waits forever.
  // (Which file: another one gets its own chance.)
  const [failedUri, setFailedUri] = useState<string | null>(null);
  useEventListener(player, "statusChange", ({ status, error }) => {
    if (status === "error") trace(`player error: ${error?.message}`);
    if (status === "error" && durationRef.current <= 0) {
      console.warn("The video could not be opened:", error?.message);
      setFailedUri(videoUri);
    }
  });
  useEffect(() => {
    // While a preview is being made the phone is busy: no hurry.
    if (duration > 0 || isPreparing) return;
    const timer = setTimeout(() => {
      if (durationRef.current <= 0) setFailedUri(videoUri);
    }, LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [duration, isPreparing, videoUri]);

  const [timelineFrames, setTimelineFrames] = useState<VideoThumbnail[]>([]);
  // Player area size and the video's picture size, to locate the picture
  // inside the area ("contain": black bars on the sides or top/bottom).
  const [areaSize, setAreaSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const zoomLatest = useRef({
    zoom: 1,
    pan: { x: 0, y: 0 },
    clampPan: (_z: number, p: { x: number; y: number }) => p,
    onDraggingChange: onDraggingChange,
  });
  const panStartRef = useRef({ x: 0, y: 0 });
  // The zoomed picture's place, moved directly while dragging.
  const [panAnim] = useState(() => new Animated.ValueXY({ x: 0, y: 0 }));
  const panNowRef = useRef({ x: 0, y: 0 });
  useEffect(() => {
    panAnim.setValue(pan);
    panNowRef.current = pan;
  }, [panAnim, pan]);
  // The zoom as an animated value too: a plain number mixed into an
  // animated transform was not applied (only the boxes grew).
  const [zoomAnim] = useState(() => new Animated.Value(1));
  useEffect(() => {
    zoomAnim.setValue(zoom);
  }, [zoomAnim, zoom]);
  useEffect(() => {
    onZoomChange?.(zoom > 1);
  }, [zoom, onZoomChange]);
  // Drag the zoomed video to look around. Taken only once the finger
  // moves (taps still reach the blur boxes), and never from a blur box
  // that is being dragged (those refuse to hand over).
  // eslint-disable-next-line react-hooks/refs
  const [zoomPan] = useState(() =>
    PanResponder.create({
      // Zoomed: a touch on the picture (not on a box or button, which
      // claim it first) belongs to the video, so the page doesn't scroll.
      onStartShouldSetPanResponder: () => zoomLatest.current.zoom > 1,
      onPanResponderTerminationRequest: () => false,
      // Taken as soon as the finger moves a little (before the page can
      // start scrolling).
      onMoveShouldSetPanResponderCapture: (_, g) =>
        zoomLatest.current.zoom > 1 && Math.abs(g.dx) + Math.abs(g.dy) > 2,
      onPanResponderGrant: () => {
        // A finger on a gliding picture stops it where it is.
        panAnim.stopAnimation();
        panStartRef.current = panNowRef.current;
        zoomLatest.current.onDraggingChange?.(true);
      },
      onPanResponderMove: (_, g) => {
        const { zoom: z, clampPan: clamp } = zoomLatest.current;
        const start = panStartRef.current;
        // The picture (and the boxes on it) move directly; the page is
        // redrawn once on letting go.
        const next = clamp(z, { x: start.x + g.dx, y: start.y + g.dy });
        panNowRef.current = next;
        panAnim.setValue(next);
      },
      onPanResponderRelease: (_, g) => {
        zoomLatest.current.onDraggingChange?.(false);
        // Let go while moving: the picture glides on and slows down (like
        // scrolling a page), never past the frame's edge.
        const { zoom: z, clampPan: clamp } = zoomLatest.current;
        const from = panNowRef.current;
        const to = clamp(z, {
          x: from.x + g.vx * FLING_MS,
          y: from.y + g.vy * FLING_MS,
        });
        if (Math.abs(to.x - from.x) + Math.abs(to.y - from.y) < 4) {
          setPan(from);
          return;
        }
        panAnim.stopAnimation();
        const id = panAnim.addListener((value) => {
          panNowRef.current = value;
        });
        Animated.timing(panAnim, {
          toValue: to,
          duration: FLING_DURATION_MS,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: false,
        }).start(({ finished }) => {
          panAnim.removeListener(id);
          // Stopped by a new touch: that drag saves its own place.
          if (finished) {
            panNowRef.current = to;
            setPan(to);
          }
        });
      },
      onPanResponderTerminate: () => {
        setPan(panNowRef.current);
        zoomLatest.current.onDraggingChange?.(false);
      },
    }),
  );
  const touchLockRef = useRef(false);
  const releaseTouchLock = () => {
    if (!touchLockRef.current) return;
    touchLockRef.current = false;
    zoomLatest.current.onDraggingChange?.(false);
  };
  const [trackSize, setTrackSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  // The original video's pixel size (the background's cut is in its pixels).
  const [originalSize, setOriginalSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [isGeneratingFrames, setIsGeneratingFrames] = useState(false);
  const [framesFailed, setFramesFailed] = useState(false);

  const [trimStart, setTrimStart] = useState(0);
  const [trimEnd, setTrimEnd] = useState(0);

  const trimStartRef = useRef(0);
  const trimEndRef = useRef(0);
  const currentTimeRef = useRef(0);
  const durationRef = useRef(0);
  const timelineWidthRef = useRef(0);
  const wasPlayingRef = useRef(false);
  const leftDragStartTimeRef = useRef(0);
  const rightDragStartTimeRef = useRef(0);
  const playheadDragStartTimeRef = useRef(0);

  // ✂ Parts: while a blue handle is dragged it follows the finger here
  // (saved on release); removed pieces are skipped while playing.
  const [edgeDrag, setEdgeDrag] = useState<{
    id: string;
    side: "start" | "end";
    time: number;
  } | null>(null);
  const shownParts = useMemo(() => {
    const list = parts ?? [];
    if (!edgeDrag) return list;
    return list.map((p) =>
      p.id !== edgeDrag.id
        ? p
        : edgeDrag.side === "start"
          ? { ...p, cutStart: edgeDrag.time - p.start }
          : { ...p, cutEnd: p.end - edgeDrag.time },
    );
  }, [parts, edgeDrag]);
  const removed = useMemo(() => removedFromParts(shownParts), [shownParts]);
  // The strip shows only kept video (CapCut style): removed pieces take no
  // space. Places on it are "strip seconds"; StripMap converts. With a
  // voice they are the finished video's seconds (freezes and slowed parts
  // count, cuts don't), like on the progress bar and the layers timeline.
  const slowParts = dubAudio?.slowParts ?? NO_SLOW_PARTS;
  const strip = useMemo(
    () => stripMap(shownParts, duration, slowParts),
    [shownParts, duration, slowParts],
  );
  const slowPartsRef = useRef(slowParts);
  const partsRef = useRef<VideoPart[]>([]);
  const removedRef = useRef<{ start: number; end: number }[]>([]);
  const stripRef = useRef<StripMap>({ spans: [], total: 0 });
  const onPartEdgeRef = useRef(onPartEdge);
  const onMovePartRef = useRef(onMovePart);
  useEffect(() => {
    partsRef.current = parts ?? [];
    removedRef.current = removed;
    stripRef.current = strip;
    slowPartsRef.current = slowParts;
    onPartEdgeRef.current = onPartEdge;
    onMovePartRef.current = onMovePart;
  });
  const edgeDragRef = useRef<{
    part: VideoPart;
    side: "start" | "end";
    startTime: number;
    time: number;
    secondsPerWidth: number;
  } | null>(null);
  // Trim / playhead drags: the strip as it was when the finger went down.
  const dragStripRef = useRef<{ map: StripMap; place: number } | null>(null);
  const beginStripDrag = (time: number) => {
    const map = stripRef.current;
    dragStripRef.current = { map, place: sourceToStrip(map, time) };
  };
  const stripDragTime = (dx: number) => {
    const drag = dragStripRef.current;
    if (!drag) return 0;
    const place =
      drag.place +
      (dx / Math.max(timelineWidthRef.current, 1)) * drag.map.total;
    return stripToSource(
      drag.map,
      Math.max(0, Math.min(place, drag.map.total)),
    );
  };

  // Export now lives on the Edit screen (one Export button for trim and
  // effects); this component only reports the selection.
  useEffect(() => {
    if (trimEnd > trimStart) onTrimChange?.(trimStart, trimEnd);
  }, [trimStart, trimEnd, onTrimChange]);

  useEffect(() => {
    onDraggingChange?.(isDragging);
  }, [isDragging, onDraggingChange]);

  useEffect(() => {
    onPlayheadChange?.(currentTime);
  }, [currentTime, onPlayheadChange]);

  /** For the development log: the ball's and the player's place. */
  const where = () => {
    try {
      const p = playerRef.current;
      return (
        `ball ${toPlayer(currentTimeRef.current).toFixed(2)} (source ${currentTimeRef.current.toFixed(2)}), ` +
        `player ${p.currentTime.toFixed(2)} ${p.status}${p.playing ? " playing" : ""}${smoothRef.current ? " smooth" : " live"}`
      );
    } catch (error) {
      return `no player: ${String(error)}`;
    }
  };

  // A drag is going on (a ref: read in player events without waiting for
  // a redraw).
  const draggingRef = useRef(false);
  const settleUntilRef = useRef(0);
  const lastDragSeekRef = useRef(0);
  /**
   * While dragging the white ball: it follows the finger at once, but the
   * video jumps only every DRAG_SEEK_MS (each jump is work for the phone).
   */
  // The white ball while it is dragged: moved directly (Animated), bigger.
  const [ballX] = useState(() => new Animated.Value(0));
  // The same for the progress bar under the video (its white ball).
  const [barX] = useState(() => new Animated.Value(0));
  // ...and for the white line on the layers timeline (source time / length).
  const [layerFraction] = useState(() => new Animated.Value(0));
  const barWidthRef = useRef(0);
  const [ballDragging, setBallDragging] = useState(false);
  const ballDragRef = useRef(false);
  // Sets the small time label under the video during a drag (see LiveTime).
  const liveTimeRef = useRef<((seconds: number | null) => void) | null>(null);
  const dragPlayheadTo = (time: number) => {
    const safeTime = Math.max(
      trimStartRef.current,
      Math.min(time, trimEndRef.current || durationRef.current),
    );
    currentTimeRef.current = safeTime;
    endedRef.current = false;
    // The ball moves straight away (no page redraw, which is slow on
    // small phones); the time, the picture and the page follow a few
    // times a second.
    const map = stripRef.current;
    const total = map.total || durationRef.current;
    if (total > 0) {
      const fraction = sourceToStrip(map, safeTime) / total;
      ballX.setValue(fraction * timelineWidthRef.current);
      barX.setValue(fraction * barWidthRef.current);
    }
    if (durationRef.current > 0) {
      const slow = slowPartsRef.current;
      layerFraction.setValue(
        sourceToOutput(safeTime, slow) /
          outputDuration(durationRef.current, slow),
      );
    }
    if (!ballDragRef.current) {
      ballDragRef.current = true;
      setBallDragging(true);
    }
    // Only the picture and the small time label follow while dragging; the
    // rest of the page (subtitles, layers...) is redrawn once on letting go
    // — redrawing it during the drag made the ball stutter.
    const now = clockMs();
    if (now - lastDragSeekRef.current >= DRAG_SEEK_MS) {
      lastDragSeekRef.current = now;
      playerRef.current.currentTime = seekPlace(safeTime);
      liveTimeRef.current?.(
        total > 0 ? sourceToStrip(map, safeTime) : safeTime,
      );
    }
  };

  const setPlayheadTime = (time: number) => {
    const safeTime = Math.max(
      trimStartRef.current,
      Math.min(time, trimEndRef.current || durationRef.current),
    );

    currentTimeRef.current = safeTime;
    // Moved away from the end: ▶ plays from here, not from the start.
    endedRef.current = false;
    setCurrentTime(safeTime);
    playerRef.current.currentTime = seekPlace(safeTime);
  };

  const pauseForDrag = () => {
    wasPlayingRef.current = playerRef.current.playing || isPlayingRef.current;
    draggingRef.current = true;
    trace(`touch at ${where()}, was playing: ${wasPlayingRef.current}`);
    playback.cancelStart();
    playerRef.current.pause();
    // At once (the page notices the pause only a moment later).
    playback.pauseVoice();
    setIsDragging(true);
  };

  const finishDrag = () => {
    draggingRef.current = false;
    if (ballDragRef.current) {
      ballDragRef.current = false;
      setBallDragging(false);
      liveTimeRef.current?.(null);
    }
    // The player needs a moment to finish the last jump; until then it may
    // still report the old place (the white ball would jump back).
    settleUntilRef.current = clockMs() + DRAG_SETTLE_MS;
    setIsDragging(false);
    trace(`let go at ${where()}`);
    if (__DEV__)
      [700, 1500, 3000].forEach((ms) =>
        setTimeout(() => trace(`${ms} ms after letting go: ${where()}`), ms),
      );

    if (wasPlayingRef.current) {
      // Video and voice wait for each other at the new place, then start
      // together (the video alone ran ahead of its voice).
      startPlayingRef.current();
    }
  };

  // ✂ ▶ was tapped while the smooth preview is still being made.
  useEffect(() => {
    if (!isPreparing) return;
    playback.cancelStart();
    player.pause();
    playback.pauseVoice();
    // Only when the making starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPreparing]);
  useEffect(() => {
    if (!locked) return;
    playback.cancelStart();
    playback.stopHold();
    player.pause();
    playback.pauseVoice();
    // (Not suddenly playing after a long export.)
    const timer = setTimeout(() => setWaitingToPlay(false), 0);
    return () => clearTimeout(timer);
    // Only when the lock begins.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locked]);
  useEffect(() => {
    if (!waitingToPlay || isPreparing) return;
    const began = clockMs();
    const timer = setInterval(() => {
      const waited = clockMs() - began;
      const ready =
        player.status === "readyToPlay" && clockMs() > switchUntilRef.current;
      if (waited < 200 || (!ready && waited < 5000)) return;
      clearInterval(timer);
      setWaitingToPlay(false);
      startPlayingRef.current();
    }, 100);
    return () => clearInterval(timer);
  }, [waitingToPlay, isPreparing, player]);

  // Parent-requested seek (e.g. "Watch this cut"): jump there and play.
  useEffect(() => {
    if (!seekRequest) return;
    setPlayheadTime(seekRequest.time);
    if (isPreparing) {
      const timer = setTimeout(() => setWaitingToPlay(true), 0);
      return () => clearTimeout(timer);
    }
    playback.playTogether();
    // Only a new request key should trigger a seek.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekRequest?.key]);

  // The playhead in a piece that was just removed (deleted part, shorter
  // part): move it to the next kept video (or the end of the last).
  useEffect(() => {
    if (isDragging) return;
    const time = currentTimeRef.current;
    const gap = removed.find((r) => time >= r.start && time < r.end);
    if (!gap) return;
    const next = stripRef.current.spans.find((sp) => sp.from >= gap.end);
    setPlayheadTime(next ? next.from : Math.max(0, gap.start - 0.05));
    // Only when what is removed changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [removed]);

  useEffect(() => {
    return () => {
      player.pause();
    };
  }, [player]);
  // A smooth preview has nothing to catch (freezes, cuts): fewer reports,
  // less drawing for a small phone.
  const isSmooth = smooth !== null;
  useEffect(() => {
    player.timeUpdateEventInterval = isSmooth ? 0.2 : 0.1;
  }, [player, isSmooth]);

  // The phone took the video chip away (e.g. for an export): the player is
  // loaded again at the same place. Until then it reports 0: ignored.
  const reloadingRef = useRef(false);
  const playerRepair = usePlayerRepair(player, videoUri, {
    onReload: () => {
      reloadingRef.current = true;
    },
    onReady: () => {
      reloadingRef.current = false;
      settleUntilRef.current = clockMs() + 500;
      player.currentTime = seekPlace(currentTimeRef.current);
    },
  });

  // Watchdog: after a speed change (slowed parts) Android's player can stay
  // "playing" while its time stands still. Time not moving for a while
  // while playing: a tiny jump to the same place gets it going again.
  const stallRef = useRef({ time: -1, since: 0, seen: 0 });
  const drawnAtRef = useRef(0);
  useEventListener(player, "timeUpdate", ({ currentTime: playerTime }) => {
    if (reloadingRef.current || player.status === "error") return;
    if (clockMs() < switchUntilRef.current) return;
    // A busy phone delivers old reports late (seconds after a jump). One that
    // is far from the ball counts only if the player is really there.
    if (
      !draggingRef.current &&
      Math.abs(playerTime - toPlayer(currentTimeRef.current)) > 0.7 &&
      Math.abs(player.currentTime - playerTime) > 0.5
    )
      return;
    const time = fromPlayer(playerTime);
    // Being dragged, or just after it: the player may still report the OLD
    // place. That is not a video that got stuck: "waking it up" there sent
    // it (and the white ball) back to the old place.
    const oldPlace =
      isDragging ||
      draggingRef.current ||
      (clockMs() < settleUntilRef.current &&
        Math.abs(playerTime - toPlayer(currentTimeRef.current)) > 0.3);
    if (
      oldPlace ||
      !player.playing ||
      clockMs() - stallRef.current.seen > STALL_MS
    ) {
      // Count only time spent really playing (not a pause before ▶).
      stallRef.current.time = -1;
    }
    stallRef.current.seen = clockMs();
    if (!oldPlace && player.playing && player.status === "readyToPlay") {
      const now = Date.now();
      const stall = stallRef.current;
      if (Math.abs(playerTime - stall.time) > 0.001) {
        stall.time = playerTime;
        stall.since = now;
      } else if (now - stall.since > STALL_MS) {
        stall.since = now + 2000;
        // In the server log: did the picture really stop, and where?
        if (__DEV__)
          trace(
            `Video stood still at ${playerTime.toFixed(2)} s (source ${time.toFixed(2)} s, smooth: ${smooth !== null})`,
          );
        // Speed first (a lost speed change is the usual cause), then
        // pause, jump to the same place, wait until ready, play again.
        playback.reapplyRate();
        player.pause();
        player.currentTime = playerTime + 0.02;
        const began = clockMs();
        const timer = setInterval(() => {
          const waited = clockMs() - began;
          if (
            (player.status === "readyToPlay" && waited >= 150) ||
            waited > 2000
          ) {
            clearInterval(timer);
            if (draggingRef.current) return;
            // The speed may not have been taken: set it again, then play
            // (still loading: it starts when ready).
            playback.reapplyRate();
            player.play();
          }
        }, 50);
      }
    }
    const held = playback.onVideoTime(time);
    if (oldPlace) return;

    // (Smooth preview: a start inside a cut is the same place as the cut's
    // beginning, so compare the file's own times.)
    if (
      smooth
        ? playerTime < toPlayer(trimStartRef.current) - 0.05
        : time < trimStartRef.current
    ) {
      setPlayheadTime(trimStartRef.current);
      return;
    }

    // Stop at the end of the selection — and a moment before the real end
    // of the video: a player that runs off the end gets stuck at the next
    // speed change after playing again (slowed parts).
    const stopAt =
      durationRef.current > 0
        ? Math.min(
            toPlayer(trimEndRef.current),
            toPlayer(durationRef.current) - END_MARGIN,
          )
        : toPlayer(trimEndRef.current);
    if (trimEndRef.current > 0 && playerTime >= stopAt) {
      currentTimeRef.current = trimEndRef.current;
      setCurrentTime(trimEndRef.current);
      player.pause();
      endedRef.current = true;
      // Shown at the end, but the player itself stays just before it. (A
      // smooth preview stays where it stopped: a jump there lost the picture.)
      if (!smooth) player.currentTime = stopAt;
      return;
    }

    // ✂ Cut to voice: jump to the next line's scene (the voice goes on).
    if (player.playing && !held) {
      const jump = playback.jumpOverCut(time);
      if (jump?.over) {
        stopAtEndRef.current();
        return;
      }
      if (jump) {
        // Until it is there the player may still report the old place.
        settleUntilRef.current = clockMs() + 600;
        currentTimeRef.current = jump.to;
        setCurrentTime(jump.to);
        return;
      }
    }

    // ✂ A removed piece: jump over it (at the end of the selection: stop).
    if (player.playing && !held) {
      const gap = removedRef.current.find(
        (r) => time >= r.start - 0.02 && time < r.end - 0.05,
      );
      const to = gap ? Math.min(gap.end, trimEndRef.current || gap.end) : 0;
      // (Smooth preview: not when that place is where it already is.)
      if (gap && (!smooth || toPlayer(to) > playerTime + 0.03)) {
        currentTimeRef.current = to;
        setCurrentTime(to);
        if (trimEndRef.current > 0 && to >= trimEndRef.current - 0.05) {
          player.pause();
        }
        player.currentTime = toPlayer(to);
        return;
      }
    }

    // Paused on the original video: it reports the nearest frame, and in a
    // freeze one frame is several seconds on the bars. Stay where it was put.
    if (
      !smooth &&
      !player.playing &&
      !held &&
      Math.abs(time - currentTimeRef.current) < 0.06
    )
      return;

    // The same time again (e.g. reported while the play speed changes):
    // nothing to redraw. Prevents an endless update loop.
    // (In the file's own time: in a freeze the source time hardly moves,
    // but subtitles go on.)
    if (Math.abs(playerTime - toPlayer(currentTimeRef.current)) < 0.005) return;
    const step = playerTime - toPlayer(currentTimeRef.current);
    if (Math.abs(step) > 0.7) trace(`JUMP of ${step.toFixed(2)} s: ${where()}`);
    const before = currentTimeRef.current;
    currentTimeRef.current = time;
    // Every redraw costs a small phone a lot (10 a second kept it so busy
    // that a tapped change waited for many seconds): while playing only a few
    // a second, and right away where a mirrored part begins or ends.
    const crossed = mirrored?.some(
      (r) =>
        (r.start > before && r.start <= time) ||
        (r.end > before && r.end <= time),
    );
    if (
      player.playing &&
      !smooth && // (reports less often anyway)
      !crossed &&
      Math.abs(step) < 0.7 &&
      clockMs() - drawnAtRef.current < REDRAW_MS
    )
      return;
    drawnAtRef.current = clockMs();
    setCurrentTime(time);
  });
  // Stopped: the bars at the exact place.
  useEventListener(player, "playingChange", ({ isPlaying: on }) => {
    if (!on && !draggingRef.current) setCurrentTime(currentTimeRef.current);
  });

  // ✂ The rest of the video is cut: stop as at the end.
  useEffect(() => {
    stopAtEndRef.current = () => {
      player.pause();
      playback.cancelStart();
      endedRef.current = true;
      currentTimeRef.current = trimEndRef.current;
      setCurrentTime(trimEndRef.current);
      player.currentTime = Math.max(
        0,
        Math.min(trimEndRef.current, durationRef.current - END_MARGIN),
      );
    };
  });
  useEventListener(player, "playToEnd", () => {
    endedRef.current = true;
  });

  const handleLoaded = (
    fileDuration: number,
    availableVideoTracks: VideoTrack[] | undefined,
  ) => {
    switchUntilRef.current = 0;
    setLoadedUri(videoUri);
    trace(
      `loaded ${videoUri.split("/").pop()} ${fileDuration.toFixed(2)} s, smooth: ${smoothRef.current !== null}, original ${smoothRef.current?.duration}`,
    );
    // A smooth preview has another length; the page keeps the original's.
    const videoDuration = smoothRef.current?.duration || fileDuration;
    const size = availableVideoTracks?.[0]?.size;
    if (size && size.width > 0 && size.height > 0) {
      trace(`track size ${size.width}x${size.height}`);
      setTrackSize(size);
      // The original is the biggest (the edited preview is smaller).
      setOriginalSize((old) =>
        old && old.width * old.height >= size.width * size.height ? old : size,
      );
    }

    // Switching between the original and the edited preview: same length
    // (effects never change timing), so keep the trim and the playhead.
    const sameLength =
      durationRef.current > 0 &&
      Math.abs(durationRef.current - videoDuration) < 0.5;
    if (sameLength) {
      // It starts at 0: ignored until it is at the ball's place.
      settleUntilRef.current = clockMs() + DRAG_SETTLE_MS;
      player.currentTime = seekPlace(currentTimeRef.current);
      endedRef.current = false;
      // The strip pictures stay: effects never move anything in time, so
      // the original's pictures are right for the edited preview too.
      return;
    }

    durationRef.current = videoDuration;
    trimStartRef.current = 0;
    trimEndRef.current = videoDuration;

    setDuration(videoDuration);
    onDurationLoaded?.(videoDuration);
    setTrimStart(0);
    setTrimEnd(videoDuration);
    currentTimeRef.current = 0;
    setCurrentTime(0);
  };
  useEventListener(
    player,
    "sourceLoad",
    ({ duration: fileDuration, availableVideoTracks }) =>
      handleLoaded(fileDuration, availableVideoTracks),
  );
  // "Loaded" is told only once. On a busy phone (after moving a part) it came
  // before this page was listening, and the page waited forever: so ask too.
  const handleLoadedRef = useRef(handleLoaded);
  useEffect(() => {
    handleLoadedRef.current = handleLoaded;
  });
  useEffect(() => {
    if (duration > 0) return;
    const timer = setInterval(() => {
      if (durationRef.current > 0 || !(player.duration > 0)) return;
      trace("loaded, but the event was missed");
      handleLoadedRef.current(player.duration, player.availableVideoTracks);
    }, 300);
    return () => clearInterval(timer);
  }, [player, duration]);

  // Which video the strip shows: a split alone changes nothing (parts that
  // touch count as one), so its pictures aren't made again.
  const stripKey =
    strip.spans
      .map((s, i) => {
        const before = strip.spans[i - 1];
        const after = strip.spans[i + 1];
        const touches = (a?: number, b?: number) =>
          a !== undefined && b !== undefined && Math.abs(a - b) < 0.005;
        return (
          (touches(before?.to, s.from) ? "" : `,${s.from.toFixed(2)}-`) +
          (touches(s.to, after?.from) ? "" : s.to.toFixed(2))
        );
      })
      .join("") + JSON.stringify(slowParts);

  // Generate timeline thumbnail frames.
  useEffect(() => {
    if (!duration || !Number.isFinite(duration)) return;

    let isActive = true;

    const generateTimelineFrames = async () => {
      try {
        setIsGeneratingFrames(true);

        // Pictures of the KEPT video only (removed pieces take no space).
        const map = stripRef.current.total > 0 ? stripRef.current : null;
        const total = map ? map.total : duration;
        const frameCount = Math.min(10, Math.max(2, Math.ceil(total / 3)));
        const times = Array.from({ length: frameCount }, (_, index) => {
          const place = (total * index) / frameCount;
          const time = map ? stripToSource(map, place) : place;
          const parts = smoothRef.current?.parts;
          // Whole seconds: videos this app wrote (a moved part, a joined
          // clip) have a key frame there. Between key frames some phones
          // give green pictures for them.
          return Math.floor(parts ? sourceToOutput(time, parts) : time);
        });

        const frames = await player.generateThumbnailsAsync(times, {
          maxWidth: 120,
        });

        if (isActive) {
          setTimelineFrames(frames);
          setFramesFailed(frames.length === 0);
        }
      } catch (error) {
        if (isActive) setFramesFailed(true);
        console.warn("Timeline thumbnail generation failed:", error);
      } finally {
        if (isActive) {
          setIsGeneratingFrames(false);
        }
      }
    };

    void generateTimelineFrames();

    return () => {
      isActive = false;
    };
  }, [duration, player, stripKey]);

  const formatTime = (seconds: number) => {
    if (!Number.isFinite(seconds) || seconds < 0) return "00:00";

    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);

    return `${String(minutes).padStart(2, "0")}:${String(
      remainingSeconds,
    ).padStart(2, "0")}`;
  };

  // Places on the closed-up strip, 0..1.
  const stripTotal = strip.total > 0 ? strip.total : duration;
  const onStrip = (time: number) =>
    stripTotal > 0
      ? Math.min(1, Math.max(0, sourceToStrip(strip, time) / stripTotal))
      : 0;
  // (In a live freeze the held time goes on.)
  const shownTime = playback.holdTime ?? currentTime;
  const progress = onStrip(shownTime);
  const trimStartProgress = duration > 0 ? onStrip(trimStart) : 0;
  const trimEndProgress = duration > 0 ? onStrip(trimEnd) : 1;
  const keptInTrim =
    sourceToStrip(strip, trimEnd) - sourceToStrip(strip, trimStart);

  const timeFromTimelineX = (x: number) => {
    const width = timelineWidthRef.current;
    const map = stripRef.current;

    if (!width || !map.total) return 0;

    const position = Math.max(0, Math.min(x / width, 1));
    return stripToSource(map, position * map.total);
  };

  // ✋ Long-press a part on the strip (finger still), then drag it: it
  // lifts, a yellow line shows where it will go, and letting go there
  // moves it (onMovePart). Reads only refs (used by the strip responder).
  const [partMove, setPartMove] = useState<{
    id: string;
    from: number;
    to: number;
    /** Finger place on the strip (0..1). */
    x: number;
  } | null>(null);
  const partMoveRef = useRef<typeof partMove>(null);
  // The strip's width in pixels (the picked-up part is drawn in pixels).
  const [stripWidth, setStripWidth] = useState(0);
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopLongPress = () => {
    if (longPressRef.current) clearTimeout(longPressRef.current);
    longPressRef.current = null;
  };
  const updatePartMove = (next: typeof partMove) => {
    partMoveRef.current = next;
    setPartMove(next);
  };
  /** Where a part dropped at finger place `x` (0..1) goes: its new index. */
  const dropIndexAt = (id: string, x: number) => {
    const map = stripRef.current;
    const place = x * map.total;
    const others = partsRef.current.filter((p) => p.id !== id);
    return others.filter((p) => {
      const span = keptSpan(p);
      const middle =
        (sourceToStrip(map, span.from) + sourceToStrip(map, span.to)) / 2;
      return middle < place;
    }).length;
  };
  /** Finger page X -> place on the strip (0..1). */
  const stripFraction = (pageX: number) =>
    Math.max(
      0,
      Math.min(
        1,
        (pageX - stripPageXRef.current) / Math.max(timelineWidthRef.current, 1),
      ),
    );
  /** Pick up part `index` (finger at page X `pageX`). */
  const startPartMove = (index: number, pageX: number) => {
    const list = partsRef.current;
    if (!timelineWidthRef.current || list.length < 2 || !onMovePartRef.current)
      return;
    const part = list[index];
    if (!part || part.deleted) return;
    // The touch was a scrub or a handle drag until now: stop it (and stay
    // paused). A handle that moved a little goes back.
    edgeDragRef.current = null;
    setEdgeDrag(null);
    wasPlayingRef.current = false;
    if (draggingRef.current) finishDrag();
    Vibration.vibrate(30);
    const x = stripFraction(pageX);
    updatePartMove({
      id: part.id,
      from: index,
      to: dropIndexAt(part.id, x),
      x,
    });
  };
  /**
   * Hold the finger still for LONG_PRESS_MS to pick up a part. `which`
   * says which part (asked when the time is up).
   */
  const armLongPress = (which: () => number, pageX: number) => {
    stopLongPress();
    if (partsRef.current.length < 2 || !onMovePartRef.current) return;
    longPressRef.current = setTimeout(() => {
      longPressRef.current = null;
      startPartMove(which(), pageX);
    }, LONG_PRESS_MS);
  };
  /** The part's selected part = the one under the playhead. */
  const selectedPartIndex = () =>
    partIndexAt(partsRef.current, currentTimeRef.current);
  /**
   * While a part is picked up: follow the finger. True = this touch is
   * moving a part (the responder does nothing else).
   */
  const followPartMove = (moveX: number) => {
    const moving = partMoveRef.current;
    if (!moving) return false;
    const x = stripFraction(moveX);
    updatePartMove({ ...moving, x, to: dropIndexAt(moving.id, x) });
    return true;
  };
  /** Finger up: drop the picked-up part. True = a part was being moved. */
  const dropPartMove = () => {
    stopLongPress();
    const moving = partMoveRef.current;
    if (!moving) return false;
    updatePartMove(null);
    if (moving.to !== moving.from)
      onMovePartRef.current?.(moving.id, moving.to);
    return true;
  };
  const cancelPartMove = () => {
    stopLongPress();
    updatePartMove(null);
  };

  // Touch the thumbnail strip anywhere and slide: the white ball follows
  // the finger at once (a tap alone jumps there). Hold the finger still on
  // a part to pick it up and move it. Created once; the handlers read the
  // latest values from refs.
  const stripTouchXRef = useRef(0);
  // eslint-disable-next-line react-hooks/refs
  const [stripResponder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        if (!durationRef.current || !timelineWidthRef.current) return;
        stripTouchXRef.current = event.nativeEvent.locationX;
        pauseForDrag();
        lastDragSeekRef.current = 0;
        const time = timeFromTimelineX(stripTouchXRef.current);
        dragPlayheadTo(time);
        armLongPress(
          () => partIndexAt(partsRef.current, time),
          event.nativeEvent.pageX,
        );
      },
      onPanResponderMove: (_, gesture) => {
        if (followPartMove(gesture.moveX)) return;
        // The finger slides: a scrub, not a long-press.
        if (!isTap(gesture)) stopLongPress();
        if (!draggingRef.current) return;
        dragPlayheadTo(timeFromTimelineX(stripTouchXRef.current + gesture.dx));
      },
      onPanResponderRelease: (_, gesture) => {
        if (dropPartMove()) return;
        if (!draggingRef.current) return;
        setPlayheadTime(timeFromTimelineX(stripTouchXRef.current + gesture.dx));
        finishDrag();
      },
      onPanResponderTerminate: () => {
        cancelPartMove();
        if (draggingRef.current) finishDrag();
      },
    }),
  );
  useEffect(() => () => stopLongPress(), []);

  const updateTrimStart = (time: number) => {
    const maxStart = Math.max(0, trimEndRef.current - MIN_TRIM_DURATION);
    const nextStart = Math.max(0, Math.min(time, maxStart));

    trimStartRef.current = nextStart;
    setTrimStart(nextStart);

    if (currentTimeRef.current < nextStart) {
      setPlayheadTime(nextStart);
    }
  };

  const updateTrimEnd = (time: number) => {
    const minEnd = trimStartRef.current + MIN_TRIM_DURATION;
    const nextEnd = Math.min(durationRef.current, Math.max(time, minEnd));

    trimEndRef.current = nextEnd;
    setTrimEnd(nextEnd);

    if (currentTimeRef.current > nextEnd) {
      setPlayheadTime(nextEnd);
    }
  };

  // The progress bar under the video: touch and slide its white ball (or
  // anywhere on the bar); the ball follows the finger at once.
  const barTimeFromX = (x: number) => {
    const width = barWidthRef.current;
    const map = stripRef.current;
    const total = map.total || durationRef.current;
    if (!width || !total) return 0;
    const position = Math.max(0, Math.min(x / width, 1));
    return stripToSource(map, position * total);
  };
  const barTouchXRef = useRef(0);
  // eslint-disable-next-line react-hooks/refs
  const [barResponder] = useState(() =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        if (!durationRef.current || !barWidthRef.current) return;
        barTouchXRef.current = event.nativeEvent.locationX;
        pauseForDrag();
        lastDragSeekRef.current = 0;
        dragPlayheadTo(barTimeFromX(barTouchXRef.current));
      },
      onPanResponderMove: (_, gesture) => {
        if (!draggingRef.current) return;
        dragPlayheadTo(barTimeFromX(barTouchXRef.current + gesture.dx));
      },
      onPanResponderRelease: (_, gesture) => {
        if (!draggingRef.current) return;
        setPlayheadTime(barTimeFromX(barTouchXRef.current + gesture.dx));
        finishDrag();
      },
      onPanResponderTerminate: () => {
        if (draggingRef.current) finishDrag();
      },
    }),
  );

  const seekBy = (seconds: number) => {
    // During a freeze: end it, and play on from the new place.
    const held = playback.holding;
    if (held) playback.stopHold();
    // 5 s of the FINISHED video (5 s further can be inside a cut).
    const map = stripRef.current;
    setPlayheadTime(
      stripToSource(
        map,
        Math.max(0, sourceToStrip(map, currentTimeRef.current) + seconds),
      ),
    );
    if (held) playback.playTogether();
  };

  // A quick tap on a handle (no slide) selects the place under the finger,
  // like a tap on the strip: short parts next to handles stay reachable.
  const stripPageXRef = useRef(0);
  const viewportRef = useRef<ComponentRef<typeof View>>(null);
  const handleTouchXRef = useRef(0);
  const isTap = (gesture: { dx: number; dy: number }) =>
    Math.abs(gesture.dx) < TAP_SLOP && Math.abs(gesture.dy) < TAP_SLOP;
  const seekToTouch = () => {
    setPlayheadTime(
      timeFromTimelineX(handleTouchXRef.current - stripPageXRef.current),
    );
  };

  // Each trim handle has its own responder. Drag distance is calculated
  // from the handle's starting time, not from the touch target's local X.
  // Created once; the handlers read the latest values from refs.
  const leftHandlePanResponder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- refs are read only inside the touch handlers
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          handleTouchXRef.current = event.nativeEvent.pageX;
          pauseForDrag();
          leftDragStartTimeRef.current = trimStartRef.current;
          beginStripDrag(trimStartRef.current);
        },
        onPanResponderMove: (_, gestureState) => {
          updateTrimStart(stripDragTime(gestureState.dx));
        },
        onPanResponderRelease: (_, gestureState) => {
          const tap = isTap(gestureState);
          updateTrimStart(stripDragTime(tap ? 0 : gestureState.dx));
          if (tap) seekToTouch();
          finishDrag();
        },
        onPanResponderTerminate: finishDrag,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Created once; the handlers read the latest values from refs.
  const rightHandlePanResponder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- refs are read only inside the touch handlers
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          handleTouchXRef.current = event.nativeEvent.pageX;
          pauseForDrag();
          rightDragStartTimeRef.current = trimEndRef.current;
          beginStripDrag(trimEndRef.current);
        },
        onPanResponderMove: (_, gestureState) => {
          updateTrimEnd(stripDragTime(gestureState.dx));
        },
        onPanResponderRelease: (_, gestureState) => {
          const tap = isTap(gestureState);
          updateTrimEnd(stripDragTime(tap ? 0 : gestureState.dx));
          if (tap) seekToTouch();
          finishDrag();
        },
        onPanResponderTerminate: finishDrag,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // Created once; the handlers read the latest values from refs.
  const playheadPanResponder = useMemo(
    () =>
      // eslint-disable-next-line react-hooks/refs -- refs are read only inside the touch handlers
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (event) => {
          pauseForDrag();
          playheadDragStartTimeRef.current = currentTimeRef.current;
          beginStripDrag(currentTimeRef.current);
          // Hold still on the white line: pick up the selected part.
          armLongPress(selectedPartIndex, event.nativeEvent.pageX);
        },
        onPanResponderMove: (_, gestureState) => {
          if (followPartMove(gestureState.moveX)) return;
          if (!isTap(gestureState)) stopLongPress();
          dragPlayheadTo(stripDragTime(gestureState.dx));
        },
        onPanResponderRelease: (_, gestureState) => {
          if (dropPartMove()) return;
          setPlayheadTime(stripDragTime(gestureState.dx));
          finishDrag();
        },
        onPanResponderTerminate: () => {
          cancelPartMove();
          finishDrag();
        },
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  // The selected part's blue handles: drag to shorten it from either side.
  const makeEdgeResponder = (side: "start" | "end") =>
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (event) => {
        handleTouchXRef.current = event.nativeEvent.pageX;
        const list = partsRef.current;
        const part = list[partIndexAt(list, currentTimeRef.current)];
        if (!part) return;
        const span = keptSpan(part);
        const startTime = side === "start" ? span.from : span.to;
        edgeDragRef.current = {
          part,
          side,
          startTime,
          time: startTime,
          secondsPerWidth: stripRef.current.total || durationRef.current,
        };
        pauseForDrag();
        // Hold still on a blue handle: pick up the selected part.
        armLongPress(selectedPartIndex, event.nativeEvent.pageX);
      },
      onPanResponderMove: (_, gestureState) => {
        if (followPartMove(gestureState.moveX)) return;
        if (!isTap(gestureState)) stopLongPress();
        const drag = edgeDragRef.current;
        if (!drag) return;
        const span = keptSpan(drag.part);
        const slow = slowPartsRef.current;
        const wanted = outputToSource(
          sourceToOutput(drag.startTime, slow) +
            (gestureState.dx / Math.max(timelineWidthRef.current, 1)) *
              drag.secondsPerWidth,
          slow,
        );
        const time =
          side === "start"
            ? Math.min(
                Math.max(wanted, drag.part.start),
                span.to - MIN_PART_LENGTH,
              )
            : Math.max(
                Math.min(wanted, drag.part.end),
                span.from + MIN_PART_LENGTH,
              );
        drag.time = time;
        setEdgeDrag({ id: drag.part.id, side, time });
        // Show the picture at the handle (just inside the part).
        setPlayheadTime(
          side === "end" ? Math.min(time, drag.part.end - 0.05) : time,
        );
      },
      onPanResponderRelease: (_, gestureState) => {
        if (dropPartMove()) return;
        const drag = edgeDragRef.current;
        edgeDragRef.current = null;
        const tap = isTap(gestureState);
        if (!tap && drag && Math.abs(drag.time - drag.startTime) > 0.01) {
          onPartEdgeRef.current?.(drag.part.id, side, drag.time);
        }
        setEdgeDrag(null);
        if (tap) seekToTouch();
        finishDrag();
      },
      onPanResponderTerminate: () => {
        cancelPartMove();
        edgeDragRef.current = null;
        setEdgeDrag(null);
        finishDrag();
      },
    });
  // Created once; the handlers read the latest values from refs.
  // eslint-disable-next-line react-hooks/refs
  const [partStartResponder] = useState(() => makeEdgeResponder("start"));
  // eslint-disable-next-line react-hooks/refs
  const [partEndResponder] = useState(() => makeEdgeResponder("end"));

  const handlePlayPause = () => {
    if (playback.holding) {
      playback.stopHold();
      return;
    }
    // The real player decides (the screen state can be a moment behind).
    if (isPlaying || player.playing) {
      playback.cancelStart();
      player.pause();
      setPlayerPlaying(false);
      return;
    }

    if (isPreparing) {
      // ▶ again: no longer waiting.
      setWaitingToPlay((waiting) => !waiting);
      return;
    }
    startPlaying();
  };

  const startPlaying = () => {
    // Another file is still being loaded: play when it is there.
    if (clockMs() < switchUntilRef.current) {
      setWaitingToPlay(true);
      return;
    }
    // At the end (of the video or of the trim selection): start again from
    // the trim start. The player can stop a few ms before its reported
    // duration, so also treat "very close to the end" as the end.
    const atEnd =
      endedRef.current ||
      // (On the finished video's clock: a long freeze on the last frame is
      // not the end yet.)
      sourceToOutput(currentTimeRef.current, slowParts) >=
        sourceToOutput(trimEndRef.current, slowParts) -
          (smooth ? SMOOTH_END_MARGIN + 0.1 : END_TOLERANCE);
    if (atEnd) {
      endedRef.current = false;
      setPlayheadTime(trimStartRef.current);
    }

    // The player failed: load it again, or wait for the export to finish.
    if (player.status === "error") {
      playerRepair.repair();
      if (isExportRunning()) return;
    }
    trace(`play from ${where()}`);
    playback.playTogether();
  };

  useEffect(() => {
    startPlayingRef.current = startPlaying;
    isPlayingRef.current = isPlaying;
  });

  const leftHandleLeft = `${trimStartProgress * 100}%`;
  const rightHandleLeft = `${trimEndProgress * 100}%`;
  const playheadLeft = `${progress * 100}%`;

  // Thumbnails are always upright (rotation applied); the track size may not
  // be for portrait phone videos, so prefer the thumbnail's shape.
  const frame = timelineFrames[0];
  const picture =
    frame && frame.width > 0
      ? { width: frame.width, height: frame.height }
      : (trackSize ??
        (pictureSize && pictureSize.width > 0 && pictureSize.height > 0
          ? pictureSize
          : null));
  // Its size on screen and its shape are both known (else it is hidden).
  const pictureReady = areaSize.width > 0 && picture !== null;
  const contentRect: VideoContentRect = (() => {
    const { width: aw, height: ah } = areaSize;
    if (!picture || aw === 0 || ah === 0)
      return { x: 0, y: 0, width: aw, height: ah };
    const scale = Math.min(aw / picture.width, ah / picture.height);
    const width = picture.width * scale;
    const height = picture.height * scale;
    return { x: (aw - width) / 2, y: (ah - height) / 2, width, height };
  })();

  // ---- Zoom & pan (view only). Pan is in screen points, applied after the
  // scale (which is around the centre), so a picture point p appears at
  // centre + zoom * (p - centre) + pan.
  // The zoomed picture may move only as far as it still fills the frame
  // (a picture narrower than the frame stays centred that way).
  const panLimit = (z: number, picture: number, frame: number) =>
    Math.max(0, (z * picture - frame) / 2);
  const clampPan = (z: number, p: { x: number; y: number }) => {
    const lx = panLimit(z, contentRect.width, areaSize.width);
    const ly = panLimit(z, contentRect.height, areaSize.height);
    return {
      x: Math.max(-lx, Math.min(lx, p.x)),
      y: Math.max(-ly, Math.min(ly, p.y)),
    };
  };
  const changeZoom = (delta: number) => {
    const next =
      Math.round(Math.max(1, Math.min(MAX_ZOOM, zoom + delta)) * 100) / 100;
    setZoom(next);
    setPan((p) =>
      clampPan(next, { x: (p.x * next) / zoom, y: (p.y * next) / zoom }),
    );
  };
  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };
  const zoomTransform = {
    transform: [
      { translateX: panAnim.x },
      { translateY: panAnim.y },
      { scale: zoomAnim },
    ],
  };
  // Boxes on the picture are placed for the zoom only, and the whole layer
  // moves with the picture's own place (the same value). Nothing switches
  // over when a drag ends, so they never blink in the wrong place.
  const overlayShift = { transform: panAnim.getTranslateTransform() };
  const zoomedRect: VideoContentRect = {
    x: areaSize.width / 2 + zoom * (contentRect.x - areaSize.width / 2),
    y: areaSize.height / 2 + zoom * (contentRect.y - areaSize.height / 2),
    width: contentRect.width * zoom,
    height: contentRect.height * zoom,
  };
  useEffect(() => {
    zoomLatest.current = { zoom, pan, clampPan, onDraggingChange };
  });

  // ---- Background: the main video cut by a few px on every side and
  // placed in its box (inside the zoom layer, so it zooms with the rest).
  const bg = background?.enabled ? background : null;
  // The video's real pixel size, upright (the track may be stored turned).
  const pixels =
    originalSize && picture
      ? picture.width < picture.height ===
        originalSize.width < originalSize.height
        ? originalSize
        : { width: originalSize.height, height: originalSize.width }
      : picture;
  const mainBox = (() => {
    if (!bg || contentRect.width === 0) return null;
    const cutX = pixels ? Math.min(0.24, bg.cut / pixels.width) : 0;
    const cutY = pixels ? Math.min(0.24, bg.cut / pixels.height) : 0;
    const box = {
      x: contentRect.x + bg.videoBox.x * contentRect.width,
      y: contentRect.y + bg.videoBox.y * contentRect.height,
      width: bg.videoBox.width * contentRect.width,
      height: bg.videoBox.height * contentRect.height,
    };
    // The whole (uncut) picture, so its cut edges fall outside the box.
    const innerWidth = box.width / (1 - 2 * cutX);
    const innerHeight = box.height / (1 - 2 * cutY);
    return {
      box,
      inner: {
        x: -cutX * innerWidth,
        y: -cutY * innerHeight,
        width: innerWidth,
        height: innerHeight,
      },
    };
  })();
  const toZoomed = (r: VideoContentRect): VideoContentRect => ({
    x: areaSize.width / 2 + zoom * (r.x - areaSize.width / 2),
    y: areaSize.height / 2 + zoom * (r.y - areaSize.height / 2),
    width: r.width * zoom,
    height: r.height * zoom,
  });
  const zoomedMainRect = mainBox
    ? toZoomed({
        x: mainBox.box.x + mainBox.inner.x,
        y: mainBox.box.y + mainBox.inner.y,
        width: mainBox.inner.width,
        height: mainBox.inner.height,
      })
    : zoomedRect;

  // ⇋ Mirror: is the picture at the playhead flipped?
  const hasMirror = Boolean(mirrored && mirrored.length > 0);
  const isMirrored = Boolean(
    mirrored?.some(
      (r) =>
        currentTime >= r.start &&
        // The very end belongs to the last part.
        (currentTime < r.end || r.end >= duration - 0.05),
    ),
  );

  // The small card on the video while a preview is being made.
  const card =
    preparing !== null
      ? { title: "Making a smooth preview", progress: preparing }
      : updating;

  const mainPicture = (textureView: boolean) => {
    // The flip covers the freeze/transition preview too.
    const video = (
      <View
        // Kept as a real view: when Android merged it away (the mirror going
        // off), the paused picture was lost.
        collapsable={false}
        style={[styles.video, isMirrored && styles.mirrored]}
      >
        <Animated.View
          style={[styles.video, { transform: [{ scale: holdZoom }] }]}
        >
          <VideoView
            player={player}
            style={styles.video}
            contentFit={mainBox ? "fill" : "contain"}
            nativeControls={false}
            allowsPictureInPicture={false}
            // Over a background video both must be TextureViews (two
            // SurfaceViews don't stack reliably). A flipped (mirrored) picture
            // needs one too: Android ignores transforms on a SurfaceView.
            surfaceType={
              textureView || mainBox || hasMirror || hasFreezes
                ? "textureView"
                : undefined
            }
          />
        </Animated.View>
        {effectsPreview && loadedUri === videoUri && (
          <EffectsPreviewOverlay
            player={player}
            // (A joined or moved video: see joinVideo.ts.)
            wholeSeconds={/original\.[a-z]\d+\.mp4$/.test(uri)}
            freezes={effectsPreview.freezes}
            transitions={effectsPreview.transitions}
          />
        )}
      </View>
    );
    // Not measured yet (just opened or turned): hidden for that moment. It
    // showed the plain video over the whole area, without its background
    // box, frame and layers, and then jumped into place.
    if (measuring || !pictureReady || (bg && !mainBox))
      return <View style={[styles.video, styles.hidden]}>{video}</View>;
    if (!bg || !mainBox) return video;
    return (
      <>
        <BackgroundLayer
          settings={bg}
          rect={contentRect}
          currentTime={currentTime}
          isPlaying={isPlaying}
          speed={playbackSpeed}
          slowParts={dubAudio?.slowParts}
        />
        <View
          style={{
            position: "absolute",
            left: mainBox.box.x,
            top: mainBox.box.y,
            width: mainBox.box.width,
            height: mainBox.box.height,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              position: "absolute",
              left: mainBox.inner.x,
              top: mainBox.inner.y,
              width: mainBox.inner.width,
              height: mainBox.inner.height,
            }}
          >
            {video}
          </View>
        </View>
      </>
    );
  };

  return (
    <View style={styles.container}>
      {/* Video Preview */}
      <View
        style={
          videoHeight
            ? [styles.videoContainerFixed, { height: videoHeight }]
            : styles.videoContainer
        }
        {...zoomPan.panHandlers}
        // Zoomed: a finger on the picture never scrolls the page (locked
        // from the first touch, also when a box on the picture takes it).
        onTouchStart={() => {
          if (zoomLatest.current.zoom > 1) {
            touchLockRef.current = true;
            zoomLatest.current.onDraggingChange?.(true);
          }
        }}
        onTouchEnd={releaseTouchLock}
        onTouchCancel={releaseTouchLock}
        onLayout={(event) =>
          setAreaSize({
            width: event.nativeEvent.layout.width,
            height: event.nativeEvent.layout.height,
          })
        }
      >
        {liveBlur ? (
          // The blur boxes blur this view live. TextureView: a SurfaceView's
          // picture can't be captured for blurring.
          <liveBlur.BlurTargetView ref={blurTargetRef} style={styles.video}>
            <Animated.View
              style={[styles.zoomLayer, zoomTransform]}
              pointerEvents="none"
            >
              {mainPicture(true)}
            </Animated.View>
          </liveBlur.BlurTargetView>
        ) : (
          <Animated.View
            style={[styles.zoomLayer, zoomTransform]}
            pointerEvents="none"
          >
            {mainPicture(false)}
          </Animated.View>
        )}

        {/* The ref object is handed over (read later by the blur view),
            not read here. */}
        <Animated.View
          style={[
            StyleSheet.absoluteFill,
            overlayShift,
            // (Hidden with the picture while its size is not known yet.)
            (measuring || !pictureReady) && styles.hidden,
          ]}
          pointerEvents="box-none"
        >
          {/* eslint-disable-next-line react-hooks/refs */}
          {videoOverlay?.({
            // During a freeze subtitles and layers go on.
            currentTime: playback.holdTime ?? currentTime,
            rect: zoomedRect,
            mainRect: zoomedMainRect,
            isPlaying,
            blurTarget: liveBlur ? blurTargetRef : null,
          })}
        </Animated.View>

        {/* Over the whole player area: inside the picture it was mirrored
            with it (⇋) and squeezed into a narrow video. */}
        {card && !locked && (
          <View style={styles.preparing} pointerEvents="none">
            <View style={styles.preparingRow}>
              <ActivityIndicator color="#38BDF8" size="small" />
              <Text style={styles.preparingTitle}>{card.title}</Text>
              <Text style={styles.preparingTitle}>
                {Math.round(card.progress * 100)}%
              </Text>
            </View>
            <View style={styles.preparingTrack}>
              <View
                style={[
                  styles.preparingFill,
                  { width: `${Math.round(card.progress * 100)}%` },
                ]}
              />
            </View>
            {waitingToPlay && isPreparing && (
              <Text style={styles.preparingText}>
                It plays by itself when it&apos;s ready.
              </Text>
            )}
          </View>
        )}

        {playerRepair.waiting && (
          <View style={styles.loadFailed} pointerEvents="none">
            <Text style={styles.loadFailedTitle}>
              The video comes back when the export is finished
            </Text>
          </View>
        )}
        {failedUri === videoUri && duration <= 0 && !isPreparing && (
          <View style={styles.loadFailed} pointerEvents="none">
            <Text style={styles.loadFailedTitle}>
              This video can&apos;t be played on this phone
            </Text>
            <Text style={styles.loadFailedText}>
              The file may be damaged or in a format the phone can&apos;t read.
              Try saving it again (for example as a normal MP4) and import it
              again.
            </Text>
          </View>
        )}

        {/* Zoom (view only: the exported video is not zoomed). */}
        <View style={styles.zoomBar}>
          <Pressable
            onPress={() => changeZoom(-ZOOM_STEP)}
            style={styles.zoomButton}
            accessibilityLabel="Zoom out"
            hitSlop={4}
          >
            <Text style={styles.zoomButtonText}>−</Text>
          </Pressable>
          <Pressable
            onPress={resetZoom}
            hitSlop={4}
            accessibilityLabel="Reset zoom"
          >
            <Text style={styles.zoomLabel}>{Math.round(zoom * 100)}%</Text>
          </Pressable>
          <Pressable
            onPress={() => changeZoom(ZOOM_STEP)}
            style={styles.zoomButton}
            accessibilityLabel="Zoom in"
            hitSlop={4}
          >
            <Text style={styles.zoomButtonText}>+</Text>
          </Pressable>
        </View>
      </View>

      {/* Playback Controls */}
      <View style={styles.controls}>
        <View
          style={[
            styles.buttonRow,
            videoHeight ? styles.buttonRowCompact : null,
          ]}
        >
          <Pressable onPress={() => seekBy(-5)} style={styles.controlButton}>
            <Text style={styles.skipIcon}>↶</Text>
            <Text style={styles.skipLabel}>5</Text>
          </Pressable>

          <Pressable onPress={handlePlayPause} style={styles.playButton}>
            <Text style={styles.playIcon}>{isPlaying ? "Ⅱ" : "▶"}</Text>
          </Pressable>

          <Pressable onPress={() => seekBy(5)} style={styles.controlButton}>
            <Text style={styles.skipIcon}>↷</Text>
            <Text style={styles.skipLabel}>5</Text>
          </Pressable>
        </View>

        {/* Playback Progress */}
        <View
          style={styles.progressTouchArea}
          onLayout={(event) => {
            barWidthRef.current = event.nativeEvent.layout.width;
          }}
          {...barResponder.panHandlers}
        >
          <View style={styles.progressTrack} pointerEvents="none">
            <Animated.View
              style={[
                styles.progressFill,
                { width: ballDragging ? barX : `${progress * 100}%` },
              ]}
            />
            <Animated.View
              style={[
                styles.progressThumb,
                ballDragging && styles.progressThumbBig,
                { left: ballDragging ? barX : `${progress * 100}%` },
              ]}
            />
          </View>
        </View>

        <View style={styles.timeRow}>
          <LiveTime
            seconds={sourceToStrip(strip, shownTime)}
            setterRef={liveTimeRef}
            format={formatTime}
            style={styles.timeText}
          />
          <Text style={styles.durationText}>{formatTime(stripTotal)}</Text>
        </View>
      </View>

      {aboveTimeline?.({
        currentTime: shownTime,
        duration,
        dragFraction: ballDragging ? layerFraction : null,
      })}

      {/* Trimming Timeline */}
      <View style={styles.timelineContainer}>
        <View style={styles.timelineHeader}>
          <Text style={styles.timelineTitle}>TRIM VIDEO</Text>

          {isDragging && <Text style={styles.loadingText}>Adjusting...</Text>}

          {isGeneratingFrames && (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="small" color={C.primary} />
              <Text style={styles.loadingText}>Generating frames...</Text>
            </View>
          )}
        </View>

        {timelineFrames.length > 0 ? (
          <View
            ref={viewportRef}
            style={styles.timelineViewport}
            onLayout={(event) => {
              const width = event.nativeEvent.layout.width;
              timelineWidthRef.current = width;
              setStripWidth(width);
              viewportRef.current?.measureInWindow((x) => {
                stripPageXRef.current = x;
              });
            }}
          >
            {/* Touch / slide on the thumbnail strip moves the white ball;
                drag controls sit above it. */}
            <View
              style={styles.framesPressable}
              {...stripResponder.panHandlers}
            >
              <View style={styles.framesRow} pointerEvents="none">
                {timelineFrames.map((frame, index) => (
                  <Image
                    key={`${frame.requestedTime}-${index}`}
                    source={frame}
                    style={styles.timelineFrame}
                    contentFit="cover"
                  />
                ))}
              </View>
            </View>

            {/* Dimmed areas outside the selected range */}
            <View
              pointerEvents="none"
              style={[
                styles.trimShade,
                {
                  left: 0,
                  width: `${trimStartProgress * 100}%`,
                },
              ]}
            />

            <View
              pointerEvents="none"
              style={[
                styles.trimShade,
                {
                  left: `${trimEndProgress * 100}%`,
                  right: 0,
                },
              ]}
            />

            {/* Selected range border */}
            <View
              pointerEvents="none"
              style={[
                styles.selectedRange,
                {
                  left: leftHandleLeft,
                  width: `${(trimEndProgress - trimStartProgress) * 100}%`,
                },
              ]}
            />

            {/* ✂ Split parts (the strip shows only kept video): rounded
                parts with a blue border and a dark gap between them; the part
                under the playhead has a yellow border. */}
            {duration > 0 &&
              shownParts
                .filter((p) => !p.deleted)
                .slice(1)
                .map((p) => (
                  <View
                    key={p.id}
                    pointerEvents="none"
                    style={[
                      styles.splitGap,
                      { left: `${onStrip(keptSpan(p).from) * 100}%` },
                    ]}
                  >
                    <View style={styles.gapHalf}>
                      <View style={[styles.partEdge, styles.partEdgeEnd]} />
                    </View>
                    <View style={styles.gapHalf}>
                      <View style={[styles.partEdge, styles.partEdgeStart]} />
                    </View>
                  </View>
                ))}
            {duration > 0 &&
              shownParts.length > 1 &&
              shownParts.map((part, i) => {
                if (part.deleted) return null;
                const span = keptSpan(part);
                const from = onStrip(span.from);
                const to = onStrip(span.to);
                return (
                  <View
                    key={part.id}
                    pointerEvents="none"
                    style={[
                      styles.partOutline,
                      {
                        left: `${from * 100}%`,
                        width: `${(to - from) * 100}%`,
                      },
                    ]}
                  >
                    <View
                      style={[
                        styles.partBorder,
                        i === partIndexAt(shownParts, currentTime) &&
                          styles.partBorderSelected,
                      ]}
                    />
                  </View>
                );
              })}

            {/* ✋ A part being moved: its place dimmed, the part following
                the finger, and a yellow line where it will go. */}
            {partMove &&
              (() => {
                const part = shownParts.find((p) => p.id === partMove.id);
                if (!part) return null;
                const span = keptSpan(part);
                const from = onStrip(span.from);
                const width = Math.max(0.005, onStrip(span.to) - from);
                const others = shownParts.filter((p) => p.id !== part.id);
                const before = others[partMove.to - 1];
                const drop =
                  partMove.to === 0
                    ? 0
                    : before
                      ? onStrip(keptSpan(before).to)
                      : 1;
                // Picked up = zoomed in: at least LIFTED_MIN_WIDTH pixels wide,
                // under the finger, inside the strip.
                const W = Math.max(stripWidth, 1);
                const liftedWidth = Math.min(
                  W,
                  Math.max(LIFTED_MIN_WIDTH, width * W),
                );
                const liftedLeft = Math.max(
                  0,
                  Math.min(W - liftedWidth, partMove.x * W - liftedWidth / 2),
                );
                const number =
                  shownParts.filter((p) => !p.deleted).indexOf(part) + 1;
                return (
                  <>
                    <View
                      pointerEvents="none"
                      style={[
                        styles.moveHole,
                        { left: `${from * 100}%`, width: `${width * 100}%` },
                      ]}
                    />
                    {partMove.to !== partMove.from && (
                      <View
                        pointerEvents="none"
                        style={[styles.dropLine, { left: `${drop * 100}%` }]}
                      />
                    )}
                    <View
                      pointerEvents="none"
                      style={[
                        styles.movingPart,
                        { left: liftedLeft, width: liftedWidth },
                      ]}
                    >
                      <Text style={styles.movingHand}>✋</Text>
                      <Text style={styles.movingLabel} numberOfLines={1}>
                        Part {number}
                      </Text>
                    </View>
                  </>
                );
              })()}

            {/* Left trim handle: independent touch target */}
            <View
              {...leftHandlePanResponder.panHandlers}
              style={[
                styles.handleTouchArea,
                {
                  left: leftHandleLeft,
                  marginLeft: -HANDLE_TOUCH_WIDTH / 2,
                },
              ]}
            >
              <View style={styles.trimHandle}>
                <View style={styles.handleGrip} />
              </View>
            </View>

            {/* Right trim handle: independent touch target */}
            <View
              {...rightHandlePanResponder.panHandlers}
              style={[
                styles.handleTouchArea,
                {
                  left: rightHandleLeft,
                  marginLeft: -HANDLE_TOUCH_WIDTH / 2,
                },
              ]}
            >
              <View style={styles.trimHandle}>
                <View style={styles.handleGrip} />
              </View>
            </View>

            {/* White playhead: independent drag target */}
            <Animated.View
              {...playheadPanResponder.panHandlers}
              style={[
                styles.playheadTouchArea,
                {
                  left: ballDragging ? ballX : playheadLeft,
                  marginLeft: -PLAYHEAD_TOUCH_WIDTH / 2,
                },
              ]}
            >
              <View style={styles.playhead}>
                <View
                  style={[
                    styles.playheadTop,
                    ballDragging && styles.playheadTopBig,
                  ]}
                />
                <View
                  style={[
                    styles.playheadLine,
                    ballDragging && styles.playheadLineBig,
                  ]}
                />
              </View>
            </Animated.View>

            {/* The selected part's blue handles, on both sides. */}
            {duration > 0 &&
              shownParts.length > 1 &&
              (() => {
                const part = shownParts[partIndexAt(shownParts, currentTime)];
                if (!part || part.deleted) return null;
                const span = keptSpan(part);
                return (["start", "end"] as const).map((side) => (
                  <View
                    key={side}
                    {...(side === "start"
                      ? partStartResponder
                      : partEndResponder
                    ).panHandlers}
                    style={[
                      styles.partHandleTouch,
                      {
                        left: `${onStrip(side === "start" ? span.from : span.to) * 100}%`,
                        marginLeft: -PART_HANDLE_TOUCH_WIDTH / 2,
                      },
                    ]}
                  >
                    <View style={styles.partHandle}>
                      <View style={styles.handleGrip} />
                    </View>
                  </View>
                ));
              })()}
          </View>
        ) : (
          // The strip's place, so the page doesn't move when they come.
          <View style={[styles.timelineViewport, styles.emptyViewport]}>
            {(framesFailed || failedUri === videoUri) && !isPreparing && (
              <Text style={styles.emptyTimeline}>
                Timeline previews are not available.
              </Text>
            )}
          </View>
        )}

        <View style={styles.timelineFooter}>
          <View>
            <Text style={styles.trimLabel}>START</Text>
            <Text style={styles.timelineTime}>
              {formatTime(sourceToStrip(strip, trimStart))}
            </Text>
          </View>

          <View style={styles.trimDuration}>
            <Text style={styles.trimLabel}>SELECTED DURATION</Text>
            <Text style={styles.timelineTime}>
              {formatTime(Math.max(0, keptInTrim))}
            </Text>
          </View>

          <View>
            <Text style={styles.trimLabel}>END</Text>
            <Text style={styles.timelineDuration}>
              {formatTime(sourceToStrip(strip, trimEnd))}
            </Text>
          </View>
        </View>
      </View>

      {belowTimeline?.({ currentTime, duration })}
    </View>
  );
}

/**
 * The time under the video. During a drag it is set directly (setterRef),
 * so only this label redraws, not the whole preview.
 */
function LiveTime({
  seconds,
  setterRef,
  format,
  style,
}: {
  seconds: number;
  setterRef: RefObject<((seconds: number | null) => void) | null>;
  format: (seconds: number) => string;
  style: TextStyle;
}) {
  const [dragSeconds, setDragSeconds] = useState<number | null>(null);
  useEffect(() => {
    setterRef.current = setDragSeconds;
    return () => {
      setterRef.current = null;
    };
  }, [setterRef]);
  // A new time from the page (after the drag): show that again.
  const [lastSeconds, setLastSeconds] = useState(seconds);
  if (lastSeconds !== seconds) {
    setLastSeconds(seconds);
    setDragSeconds(null);
  }
  return <Text style={style}>{format(dragSeconds ?? seconds)}</Text>;
}

const styles = StyleSheet.create({
  hidden: { opacity: 0 },
  preparing: {
    position: "absolute",
    bottom: 12,
    alignSelf: "center",
    width: 250,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
    borderRadius: 12,
    backgroundColor: "rgba(16,16,20,0.88)",
  },
  preparingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  preparingTitle: {
    color: "#FFFFFF",
    fontSize: 13,
    fontWeight: "600",
  },
  preparingTrack: {
    height: 4,
    borderRadius: 2,
    overflow: "hidden",
    backgroundColor: "#3F3F46",
  },
  preparingFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: "#38BDF8",
  },
  preparingText: {
    color: "#D4D4D8",
    fontSize: 12,
    textAlign: "center",
  },
  loadFailed: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: "center",
    alignItems: "center",
    padding: 20,
    gap: 8,
    backgroundColor: "rgba(0,0,0,0.75)",
  },
  loadFailedTitle: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
    textAlign: "center",
  },
  loadFailedText: {
    color: "#D4D4D8",
    fontSize: 13,
    textAlign: "center",
  },
  container: {
    width: "100%",
    backgroundColor: "#000000",
    borderRadius: 12,
    overflow: "hidden",
  },
  videoContainerFixed: {
    width: "100%",
    backgroundColor: "#000000",
    overflow: "hidden",
  },
  zoomLayer: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  zoomBar: {
    position: "absolute",
    top: 8,
    right: 8,
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    padding: 4,
    borderRadius: 18,
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  zoomButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(255,255,255,0.15)",
  },
  zoomButtonText: {
    color: "#FFFFFF",
    fontSize: 20,
    fontWeight: "700",
    lineHeight: 22,
  },
  zoomLabel: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
    minWidth: 42,
    textAlign: "center",
  },
  videoContainer: {
    overflow: "hidden",
    width: "100%",
    aspectRatio: 16 / 9,
    backgroundColor: "#000000",
  },
  video: {
    width: "100%",
    height: "100%",
  },
  mirrored: {
    transform: [{ scaleX: -1 }],
  },
  controls: {
    paddingHorizontal: 14,
    paddingBottom: 14,
    backgroundColor: "#17171B",
  },
  buttonRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 38,
    paddingVertical: 12,
  },
  buttonRowCompact: {
    paddingVertical: 4,
  },
  controlButton: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  skipIcon: {
    color: "#FFFFFF",
    fontSize: 29,
    fontWeight: "600",
  },
  skipLabel: {
    color: "#FFFFFF",
    fontSize: 10,
    position: "absolute",
    top: 18,
    fontWeight: "700",
  },
  playButton: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: "#FFFFFF",
    alignItems: "center",
    justifyContent: "center",
  },
  playIcon: {
    color: "#17171B",
    fontSize: 22,
    fontWeight: "700",
  },
  progressTouchArea: {
    height: 24,
    justifyContent: "center",
  },
  progressTrack: {
    height: 4,
    backgroundColor: "#55555B",
    borderRadius: 4,
    justifyContent: "center",
  },
  progressFill: {
    height: 4,
    backgroundColor: C.primary,
    borderRadius: 4,
  },
  progressThumb: {
    position: "absolute",
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#FFFFFF",
    marginLeft: -6,
  },
  // While dragging: bigger, easy to see under the finger.
  progressThumbBig: {
    width: 22,
    height: 22,
    borderRadius: 11,
    marginLeft: -11,
  },
  timeRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    marginTop: 5,
  },
  timeText: {
    color: "#FFFFFF",
    fontSize: 12,
    fontWeight: "700",
  },
  durationText: {
    color: "#A0A0A8",
    fontSize: 12,
  },
  timelineContainer: {
    padding: 12,
    backgroundColor: "#101014",
    gap: 10,
  },
  timelineHeader: {
    minHeight: 22, // the "Generating frames..." wheel must not push the page
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  timelineTitle: {
    color: "#A0A0A8",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1,
  },
  loadingContainer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  loadingText: {
    color: "#A0A0A8",
    fontSize: 11,
  },
  emptyViewport: {
    alignItems: "center",
    justifyContent: "center",
  },
  timelineViewport: {
    height: 62,
    position: "relative",
    overflow: "hidden",
    borderRadius: 4,
    backgroundColor: "#292932",
  },
  framesPressable: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  framesRow: {
    flex: 1,
    flexDirection: "row",
  },
  timelineFrame: {
    flex: 1,
    height: "100%",
    minWidth: 0,
  },
  trimShade: {
    position: "absolute",
    top: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.65)",
  },
  selectedRange: {
    position: "absolute",
    top: 0,
    bottom: 0,
    borderTopWidth: 2,
    borderBottomWidth: 2,
    borderColor: C.primary,
  },
  partOutline: {
    position: "absolute",
    top: 0,
    bottom: 0,
    paddingHorizontal: PART_GAP / 2,
  },
  partBorder: {
    flex: 1,
    borderWidth: 2,
    borderRadius: PART_RADIUS,
    borderColor: "#38BDF8",
  },
  partBorderSelected: { borderColor: "#FBBF24" },
  partHandleTouch: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: PART_HANDLE_TOUCH_WIDTH,
    zIndex: 5,
    alignItems: "center",
  },
  partHandle: {
    width: 10,
    height: "100%",
    borderRadius: 3,
    backgroundColor: "#38BDF8",
    alignItems: "center",
    justifyContent: "center",
  },
  moveHole: {
    position: "absolute",
    top: 0,
    bottom: 0,
    backgroundColor: "rgba(0,0,0,0.6)",
  },
  movingPart: {
    position: "absolute",
    top: 0,
    bottom: 0,
    zIndex: 8,
    borderWidth: 3,
    borderRadius: 6,
    borderColor: "#FBBF24",
    backgroundColor: "rgba(251,191,36,0.45)",
    alignItems: "center",
    justifyContent: "center",
  },
  movingHand: { fontSize: 20 },
  movingLabel: { color: "#FFFFFF", fontSize: 11, fontWeight: "700" },
  dropLine: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 4,
    marginLeft: -2,
    zIndex: 7,
    borderRadius: 2,
    backgroundColor: "#FBBF24",
  },
  // The dark gap at a split, with the rounded corners of the parts beside
  // it: each edge is a thick dark border around a rounded, see-through hole.
  splitGap: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: PART_GAP + 2 * PART_RADIUS,
    marginLeft: -(PART_GAP / 2 + PART_RADIUS),
    flexDirection: "row",
  },
  gapHalf: { flex: 1, overflow: "hidden" },
  partEdge: {
    position: "absolute",
    top: -EDGE_BORDER,
    bottom: -EDGE_BORDER,
    width: 100,
    borderWidth: EDGE_BORDER,
    borderRadius: PART_RADIUS + EDGE_BORDER,
    borderColor: "#101014", // as timelineContainer
  },
  partEdgeEnd: { right: PART_GAP / 2 - EDGE_BORDER },
  partEdgeStart: { left: PART_GAP / 2 - EDGE_BORDER },
  handleTouchArea: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: HANDLE_TOUCH_WIDTH,
    zIndex: 5,
    alignItems: "center",
    justifyContent: "center",
  },
  trimHandle: {
    width: 14,
    height: "100%",
    backgroundColor: C.primary,
    alignItems: "center",
    justifyContent: "center",
  },
  handleGrip: {
    width: 3,
    height: 22,
    borderRadius: 2,
    backgroundColor: "#FFFFFF",
  },
  playheadTouchArea: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: PLAYHEAD_TOUCH_WIDTH,
    zIndex: 4,
    alignItems: "center",
  },
  playhead: {
    position: "absolute",
    top: 0,
    bottom: 0,
    width: 2,
    alignItems: "center",
  },
  playheadTop: {
    width: 10,
    height: 10,
    borderRadius: 2,
    backgroundColor: "#FFFFFF",
  },
  playheadLine: {
    flex: 1,
    width: 2,
    backgroundColor: "#FFFFFF",
  },
  // While dragging: bigger, easy to see under the finger.
  playheadTopBig: {
    width: 18,
    height: 18,
    borderRadius: 9,
    marginTop: -4,
  },
  playheadLineBig: { width: 3 },
  emptyTimeline: {
    color: "#777780",
    fontSize: 12,
    paddingVertical: 12,
  },
  timelineFooter: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  trimLabel: {
    color: "#777780",
    fontSize: 9,
    fontWeight: "700",
    marginBottom: 3,
  },
  timelineTime: {
    color: C.primary,
    fontSize: 11,
    fontWeight: "700",
  },
  timelineDuration: {
    color: "#A0A0A8",
    fontSize: 11,
  },
  trimDuration: {
    alignItems: "center",
  },
});
