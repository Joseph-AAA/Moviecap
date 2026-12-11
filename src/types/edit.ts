/**
 * Non-destructive editing model.
 *
 * The source video is never modified. Every effect is stored here as an
 * instruction, saved as JSON in SQLite (project_edits table), and the final
 * MP4 is rendered from these instructions.
 *
 * All times are in SECONDS on the SOURCE video's timeline unless a field is
 * explicitly named `output...`. Freeze frames REPLACE a stretch of video and
 * the original audio keeps playing, so output time == source time (see
 * buildTimeline in services/timeline/editTimeline.ts).
 */

export const EDIT_CONFIG_VERSION = 1;

/** Where an effect came from. Unapply Default removes only "default". */
export type EffectOrigin = "default" | "custom";

/** Subtle transitions supported by the FFmpeg `xfade` filter we ship. */
export type TransitionKind =
  | "dissolve" // random-pixel dissolve (FFmpeg xfade "dissolve")
  | "fade" // smooth crossfade
  | "fadeblack"
  | "slideleft"
  | "slideright"
  | "wipe" // image wipe
  | "checkerboard" // custom expression
  | "snowdrift" // custom expression
  | "pixelize" // "Reconfigure pixel"
  | "elastic" // "Elastic wrap" (squeeze)
  | "wave"; // soft wave from the top-right corner to the bottom-left

/** A contiguous, in-order piece of the source video. */
export interface Segment {
  id: string;
  start: number;
  end: number;
}

/**
 * A part of the main video made with ✂ Split (source times). The parts
 * cover the whole video in order; missing = one part (no split).
 */
export interface VideoPart {
  id: string;
  start: number;
  end: number;
  /** ⇋ Mirror: the picture is flipped left <-> right (missing = normal). */
  mirror?: boolean;
  /** Seconds removed at the part's start / end (its blue handles). */
  cutStart?: number;
  cutEnd?: number;
  /** 🗑 Deleted: the whole part is left out of the video. */
  deleted?: boolean;
  /**
   * 🔊 Sound on: this part plays the original sound (at the main Original
   * volume). Once any part has Sound on, parts without it are silent.
   */
  sound?: boolean;
}

/**
 * A transition at a cut point. `at` is a source time, not a segment index,
 * so custom transitions stay valid when default segments are regenerated.
 */
export interface TransitionEffect {
  id: string;
  origin: EffectOrigin;
  at: number;
  kind: TransitionKind;
  duration: number;
}

export type ZoomDirection =
  "center" | "top-left" | "top-right" | "bottom-left" | "bottom-right";

/**
 * Replace the video from `sourceTime` to `sourceTime + duration` with the
 * frame at `sourceTime`, zooming from `zoomFrom` to `zoomTo` (1 = no zoom).
 * The original frames in that stretch are dropped; the ORIGINAL AUDIO KEEPS
 * PLAYING, and the output length does not change.
 */
export interface FreezeEffect {
  id: string;
  origin: EffectOrigin;
  sourceTime: number;
  duration: number;
  zoomFrom: number;
  zoomTo: number;
  zoomDirection: ZoomDirection;
}

/**
 * A blurred area. Position and size are fractions of the video frame (0–1)
 * so they survive any output resolution. Times are source times.
 * Blur is always user-created; nothing is blurred automatically.
 */
export interface BlurRegion {
  id: string;
  /** Shown as "Blur N"; never reused while the blur exists. */
  number?: number;
  start: number;
  end: number;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 1 (light) to 10 (strong). */
  intensity: number;
  shape: "rectangle" | "ellipse";
}

export type TextFont = "system" | "noto" | "padauk" | "poppins";
export type TextWeight = "thin" | "regular" | "bold";

/**
 * Text written on the video. Position and size are FRACTIONS of the picture
 * (x/y = top-left corner, width = the text box width; the text wraps inside
 * it), so it looks the same at any output size. Times are source times.
 */
export interface TextLayer {
  id: string;
  /** Shown as "Text N". */
  number: number;
  start: number;
  end: number;
  x: number;
  y: number;
  width: number;
  /** Font size as a fraction of the picture WIDTH. */
  size: number;
  text: string;
  font: TextFont;
  weight: TextWeight;
  /** Text colour, e.g. "#FFFFFF". */
  color: string;
  /** Box behind the text. */
  background: { on: boolean; color: string; opacity: number };
}

/**
 * A picture on the video (logo, sticker, photo). x/y = top-left corner and
 * width as FRACTIONS of the picture; the height follows the image's own
 * shape (never stretched). Times are source times.
 */
/** Logo cut-out: the whole picture, or its middle as a square / circle. */
export type LogoShape = "original" | "square" | "circle";

/** A border drawn INSIDE the logo's size (thickness = part of its width). */
export interface LogoBorder {
  size: "thin" | "medium" | "thick";
  /** "#RRGGBB" */
  color: string;
}

/**
 * Which part of the picture a ▢ / ◯ logo shows: `zoom` 1 = the biggest
 * square that fits, 2 = half as wide, ...; `x` / `y` 0..1 = where that
 * square sits (0 = left / top, 0.5 = middle, 1 = right / bottom).
 */
export interface LogoCrop {
  x: number;
  y: number;
  zoom: number;
}

export interface ImageLayer {
  id: string;
  /** Shown as "Image N". */
  number: number;
  start: number;
  end: number;
  x: number;
  y: number;
  width: number;
  /** The image's own height / width (pixels). */
  aspect: number;
  /** file:// URI of the app's own copy (PNG) in the project folder. */
  uri: string;
  /** 0..1 (1 = fully visible). */
  opacity: number;
  /** Missing = "original" (older projects). */
  shape?: LogoShape;
  /** Missing / null = no border. */
  border?: LogoBorder | null;
  /** Part shown by a ▢ / ◯ shape (missing = the middle, no zoom). */
  crop?: LogoCrop;
}

/**
 * Your own sound (music, voice-over) placed on the video. It plays from
 * `offset` seconds into the file, starting at video time `start`, until
 * `end` (or the file ends). Times are source times.
 */
export interface AudioLayer {
  id: string;
  /** Shown as "Audio N". */
  number: number;
  /** What the user picked (file name), for the bar label. */
  name: string;
  /** file:// URI of the app's own copy (.m4a) in the project folder. */
  uri: string;
  /** Length of the audio file (seconds). */
  fileDuration: number;
  /** Where in the file it starts playing (seconds). */
  offset: number;
  start: number;
  end: number;
  /** 0..1 */
  volume: number;
}

/**
 * Another video shown on top of the main one (picture-in-picture): placed
 * like an image (x/y/width fractions, its own shape) and timed like audio
 * (plays from `offset` s into the clip, from `start` to `end`).
 */
export interface VideoLayer {
  id: string;
  /** Shown as "Video N". */
  number: number;
  name: string;
  /** file:// URI of the app's own copy in the project folder. */
  uri: string;
  fileDuration: number;
  offset: number;
  start: number;
  end: number;
  x: number;
  y: number;
  width: number;
  /** The clip's own height / width (as shown, rotation applied). */
  aspect: number;
  /** Its sound, 0..1 (0 = muted, the default). */
  volume: number;
  hasAudio: boolean;
  /** Missing = "original" (older projects). */
  shape?: LogoShape;
  /** Missing / null = no border. */
  border?: LogoBorder | null;
  /** Part shown by a ▢ / ◯ shape (missing = the middle, no zoom). */
  crop?: LogoCrop;
}

export type FrameStyle = "neon" | "gold";

/**
 * A border drawn around the picture for the whole video. Thickness is in
 * pixels on a 720-wide picture (scaled to the real size); insetX / insetY
 * move the frame inwards from the left/right and top/bottom edges
 * (fractions of the width / height).
 */
export interface FrameSettings {
  style: FrameStyle;
  thickness: number;
  insetX: number;
  insetY: number;
}

/** A box on the picture, as FRACTIONS of its width / height. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * What fills the picture behind the main video. "default" = the app's own
 * background video. A video plays from `offset` s into the file, shown from
 * video time `start` to `end` (source times); when that part is shorter than
 * the time shown, it loops. Its sound is never used.
 */
export interface BackgroundSource {
  kind: "default" | "video" | "image";
  /** file:// URI of the app's copy (not used for "default"). */
  uri: string;
  name: string;
  /** Length of the video file (seconds; 0 for an image). */
  fileDuration: number;
  offset: number;
  /** Where the looped part ends in the file (missing = the file's end). */
  offsetEnd?: number;
  start: number;
  end: number;
}

/**
 * Background: the main video is cut by `cut` pixels on every side, resized
 * into `videoBox` and placed over the background (in `backgroundBox`). The
 * export keeps the original width and height.
 */
export interface BackgroundSettings {
  enabled: boolean;
  /** Pixels cut off each side, in the ORIGINAL video's pixels. */
  cut: number;
  videoBox: Box;
  /** null = black behind the video. */
  source: BackgroundSource | null;
  backgroundBox: Box;
}

/** Everything generated by Apply Default, kept together so Unapply is exact. */
export interface DefaultEdit {
  /**
   * "standard" = the built-in random Default; "mine" = generated from the
   * user's My Default preset. Missing on edits saved before presets existed.
   */
  source?: "standard" | "mine";
  /** Seed for the generator: the same seed always rebuilds the same edit. */
  seed: number;
  generatedAt: string;
  segments: Segment[];
  transitions: TransitionEffect[];
  freezes: FreezeEffect[];
}

/** Who speaks a line (picks the voice in "Auto" voice mode). */
export type Speaker = "man" | "woman" | "child";

/** One spoken line: the original words and the Burmese to show and speak. */
export interface DubSegment {
  id: string;
  /** Source times (seconds). */
  start: number;
  end: number;
  /** What was said, in the video's language. */
  original: string;
  /** Burmese (Myanmar Unicode); the user can edit it. */
  text: string;
  /**
   * A story's line in the other language (Burmese story: English; English
   * story: Burmese), shown as a smaller 2nd subtitle when switched on. Never
   * spoken.
   */
  second?: string;
  /** Who speaks it (from Gemini; the user can change it). Missing = man. */
  speaker?: Speaker;
  /**
   * A commentary: the video FREEZES at `start` for this many seconds while
   * the narrator says this line (end = start + one frame). Missing = a
   * normal line.
   */
  freeze?: number;
  /**
   * The user picked Male / Female / Kids for this line in Edit: it gets that
   * voice (Charon / Aoede / Leda) even when one voice is chosen for all.
   */
  speakerFixed?: boolean;
  /**
   * ✏️ Typed by the user ("Add Subtitle"), in any language. Kept when the
   * video is translated again; spoken as written (no translation).
   */
  typed?: boolean;
}

/**
 * ✂ Cut to voice: the video follows the Burmese voice. "smart": extra video
 * after each line is cut, long scenes without speech stay; "speech": only
 * video with a voice stays; "clips": short clips, slowed, and freezes.
 */
export interface CutSettings {
  mode: "smart" | "speech" | "clips";
  /** "clips": longest clip in seconds (missing = 2). */
  clip?: number;
}

/** The AI's listening + translation result for the whole source video. */
export interface DubTrack {
  /** Language heard in the video, e.g. "English". */
  sourceLanguage: string;
  /** "recap": a story narration written by AI (missing = translated dialogue). */
  mode?: "dialogue" | "recap";
  /** "english": the story, voice and subtitles are in English (missing = Burmese). */
  storyLanguage?: "english";
  segments: DubSegment[];
  /**
   * Scenes with only a logo, channel name or end screen (source times, found
   * by "Suggest story"): ✂ Cut to voice never shows them.
   */
  skip?: { start: number; end: number }[];
  /** Which AI made it (e.g. "gemini-3.5-flash-lite"). */
  model: string;
  generatedAt: string;
  /** ✂ Cut to voice as chosen (missing / null = off: nothing is cut). */
  cut?: CutSettings | null;
  /** The spoken Burmese track (made in step 3), or missing. */
  voice?: DubVoice | null;
  /**
   * Lines the user deleted (newest last), kept so they can be restored.
   * Not shown, spoken or exported.
   */
  deleted?: DubSegment[];
}

/** All Burmese lines spoken and placed at their times, as one audio file. */
export interface DubVoice {
  /** Gemini voice name, e.g. "Kore". */
  name: string;
  /** file:// URI of the whole-video voice track (.m4a, source timeline). */
  trackUri: string;
  /** Lines that got a voice (some may fail and be skipped). */
  lineCount: number;
  generatedAt: string;
  /**
   * Each line's own voice piece (by segment id), so an edited line can be
   * re-spoken alone. Missing on voices made before line editing existed.
   */
  lines?: Record<string, DubVoiceLine>;
  /**
   * Parts of the video played slower so long Burmese lines fit at normal
   * voice speed (source times). The voice track follows the resulting,
   * longer output timeline. Missing/empty = no slowed parts.
   */
  slowParts?: {
    start: number;
    end: number;
    speed: number;
    /** A freeze: one frame held. */
    pause?: boolean;
    endHold?: boolean;
    /** ✂ Cut to voice: left out of the video. */
    cut?: boolean;
  }[];
  /** ✂ The Cut to voice setting this voice was placed with (missing = off). */
  cut?: CutSettings | null;
  /** When each line's subtitle shows (OUTPUT times): while it is heard. Missing on older voices. */
  spoken?: Record<string, { start: number; end: number }>;
  /**
   * Voice pieces of DELETED lines (not in the track), kept so a restored
   * line gets its voice back without asking Gemini again.
   */
  spare?: Record<string, DubVoiceLine>;
}

/** One line's voice piece and what it was made from. */
export interface DubVoiceLine {
  /** file:// URI of the spoken line (.wav, silence trimmed, normal speed). */
  uri: string;
  /** The Burmese text it speaks. */
  text: string;
  /** Gemini voice that spoke it (missing on older voices = the DubVoice name). */
  voice?: string;
  /** The line's times when the voice track was last built. */
  start: number;
  end: number;
  /** Its freeze length then (commentary lines only). */
  freeze?: number;
}

export interface AudioSettings {
  /** Burmese voice volume, 0–2 (1 = unchanged). */
  dubVolume: number;
  /** Original audio volume, 0–2. */
  originalVolume: number;
  /** Lower the original audio while the Burmese voice speaks. */
  duckOriginal: boolean;
}

export interface SubtitleSettings {
  /** CC toggle on the Edit page preview. */
  showInPreview: boolean;
  /** Draw subtitles into the exported video. */
  burnIn: boolean;
  /**
   * Where ALL subtitles sit: their bottom edge as a fraction of the picture
   * height (default 0.95). Set by dragging a subtitle on the preview.
   */
  bottomY?: number;
  /** Subtitle look (missing = Medium, white, with box). */
  size?: "S" | "M" | "L";
  /**
   * Zoom set with the subtitle's corner handle (missing = 1): the whole
   * subtitle bigger/smaller, the same words on each line.
   */
  scale?: number;
  color?: "white" | "yellow";
  box?: boolean;
  /** Subtitle font (missing = the phone's font). */
  font?: "system" | "noto" | "padauk";
  /** Also show each line's 2nd language under it (missing = off). */
  both?: boolean;
}

export interface EditConfig {
  version: typeof EDIT_CONFIG_VERSION;
  /** The video this edit applies to (the project's original). */
  sourceUri: string;
  sourceDuration: number;
  /**
   * AI Dub (Burmese subtitles + voice) on/off. Missing = on. Off: nothing of
   * the dub is shown, heard or exported, but it is kept for turning it on.
   */
  aiDubEnabled?: boolean;
  defaultEdit: DefaultEdit | null;
  custom: {
    transitions: TransitionEffect[];
    freezes: FreezeEffect[];
    blurs: BlurRegion[];
    /** Text on the video (missing on edits saved before text existed). */
    texts?: TextLayer[];
    /** Images on the video (logos, stickers, photos). */
    images?: ImageLayer[];
    /** Your own audio: music or voice-over, mixed with the video's sound. */
    audios?: AudioLayer[];
    /** Other videos shown on top (picture-in-picture). */
    videos?: VideoLayer[];
  };
  audio: AudioSettings;
  subtitles: SubtitleSettings;
  /** Speed of the whole finished video, 0.5-2 (missing = 1, normal). */
  speed?: number;
  /** Border around the video (missing = no frame). */
  frame?: FrameSettings | null;
  /** Background behind a cut, smaller main video (missing = none). */
  background?: BackgroundSettings | null;
  /** Parts made with ✂ Split (missing = one part, the whole video). */
  parts?: VideoPart[] | null;
  /** AI Dub: Burmese lines (missing on edits saved before AI Dub). */
  dub?: DubTrack | null;
  updatedAt: string;
}

/** One playable piece of the output video, in output order. */
export type TimelineItem =
  | {
      type: "clip";
      sourceStart: number;
      sourceEnd: number;
      outputStart: number;
      outputEnd: number;
    }
  | {
      type: "freeze";
      freeze: FreezeEffect;
      /** The source stretch this freeze replaces (audio plays through it). */
      sourceStart: number;
      sourceEnd: number;
      outputStart: number;
      outputEnd: number;
    };

/** A cut between two output items, with the transition to render there. */
export interface TimelineCut {
  sourceTime: number;
  /** Index into Timeline.items of the item just before the cut. */
  afterItemIndex: number;
  transition: TransitionEffect | null;
}

/** The resolved timeline: what the renderer and preview both follow. */
export interface Timeline {
  items: TimelineItem[];
  cuts: TimelineCut[];
  outputDuration: number;
}

/**
 * The user's own reusable default ("My Default"), stored once for the whole
 * app. Positions are SECONDS.
 *
 * - repeat ON: the lines describe ONE ROUND of `patternLength` seconds, and
 *   the round repeats until the video ends (0:05, 0:10, 0:15 in a 0:50
 *   round -> 0:05 0:10 0:15 | 0:55 1:00 1:05 | ...).
 * - repeat OFF: the lines are exact times on the video, applied once; lines
 *   after the end of a shorter video are skipped.
 */
export interface MyDefaultPreset {
  version: 2;
  repeat: boolean;
  /** Length of one round (seconds). Used when `repeat` is on. */
  patternLength: number;
  transitions: {
    /** Seconds from the start of the round (repeat) or of the video. */
    at: number;
    kind: TransitionKind;
    duration: number;
  }[];
  freezes: {
    at: number;
    duration: number;
    zoomTo: number;
    zoomDirection: ZoomDirection;
  }[];
  updatedAt: string;
}
