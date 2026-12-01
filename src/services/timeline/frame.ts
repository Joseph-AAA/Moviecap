/**
 * Frames (borders) around the video: pure helpers for the preview and the
 * FFmpeg export. Type-only imports so it runs in `npm test`.
 */

import type { FrameSettings, FrameStyle } from "../../types/edit.ts";

export const FRAME_STYLES: {
  style: FrameStyle;
  label: string;
  thickness: number;
}[] = [
  { style: "neon", label: "⚡ Neon (moving)", thickness: 20 },
  { style: "gold", label: "✨ Gold double", thickness: 4 },
];

export const MIN_FRAME_THICKNESS = 2;
export const MAX_FRAME_THICKNESS = 20;
export const MAX_FRAME_INSET = 0.25;

/** Rainbow colours of the neon frame (the export rotates them). */
export const NEON_COLORS = [
  "#FF2D95",
  "#FF8A00",
  "#FFE600",
  "#3CFF6E",
  "#00E5FF",
  "#3D5AFE",
  "#C200FF",
];
export const GOLD = "#D4AF37";

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));
const round = (v: number, digits = 3) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

/** A frame of this style with its usual thickness, at the edges. */
export function defaultFrame(style: FrameStyle): FrameSettings {
  const thickness = FRAME_STYLES.find((f) => f.style === style)?.thickness ?? 4;
  return { style, thickness, insetX: 0, insetY: 0 };
}

export function clampFrame(frame: FrameSettings): FrameSettings {
  return {
    ...frame,
    thickness: Math.round(
      clamp(frame.thickness, MIN_FRAME_THICKNESS, MAX_FRAME_THICKNESS),
    ),
    insetX: round(clamp(frame.insetX, 0, MAX_FRAME_INSET)),
    insetY: round(clamp(frame.insetY, 0, MAX_FRAME_INSET)),
  };
}

const even = (v: number) => {
  const r = Math.max(2, Math.round(v));
  return r - (r % 2);
};

/** Where the frame line sits on a width x height picture (pixels). */
export function frameRect(frame: FrameSettings, width: number, height: number) {
  const f = clampFrame(frame);
  const t = Math.max(1, Math.round((f.thickness * width) / 720));
  const x = Math.round(f.insetX * width);
  const y = Math.round(f.insetY * height);
  return { x, y, w: even(width - 2 * x), h: even(height - 2 * y), t };
}

/** The neon rainbow is drawn at 1/NEON_SCALE size (fast), then enlarged. */
const NEON_SCALE = 2;

const hex = (color: string) => `0x${color.replace("#", "")}`;

/**
 * FFmpeg filter for the frame: `${input}` -> `[${output}]`.
 * Gold: two drawn lines. Neon: a rotating rainbow (gradients, circular)
 * shown only on the frame line plus a soft wider glow (a drawn mask).
 */
export function buildFrameFilter(
  frame: FrameSettings,
  width: number,
  height: number,
  fps: number,
  duration: number,
  input: string,
  output: string,
): string {
  const { x, y, w, h, t } = frameRect(frame, width, height);
  if (frame.style === "gold") {
    const gap = Math.max(2, Math.round(t * 0.8));
    const inner = Math.max(1, Math.round(t / 3));
    return (
      `[${input}]drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${hex(GOLD)}:t=${t},` +
      `drawbox=x=${x + t + gap}:y=${y + t + gap}:w=${w - 2 * (t + gap)}:h=${h - 2 * (t + gap)}:` +
      `color=${hex(GOLD)}@0.85:t=${inner}[${output}]`
    );
  }
  const glow = Math.max(2, Math.round(t * 1.2));
  const colors = NEON_COLORS.map((c, i) => `c${i}=${hex(c)}`).join(":");
  // Fast version (a phone renders this on every frame): the rainbow and its
  // glow mask are made at HALF size (a soft gradient, so it looks the same
  // enlarged), and only the 4 border strips are laid over the picture
  // instead of the whole frame.
  const S = NEON_SCALE;
  const sw = Math.max(2, Math.round(width / S));
  const sh = Math.max(2, Math.round(height / S));
  const ss = (v: number) => Math.round(v / S);
  // Strip depth: from the edge to the inner edge of the glow (pixels).
  const bandX = Math.min(Math.floor(width / 2), x + t + glow);
  const bandY = Math.min(Math.floor(height / 2), y + t + glow);
  const sbx = Math.max(1, Math.ceil(bandX / S));
  const sby = Math.max(1, Math.ceil(bandY / S));
  const fullX = Math.min(width, sbx * S);
  const fullY = Math.min(height, sby * S);
  const sideH = Math.max(2, height - 2 * fullY);
  const sSideH = Math.max(1, sh - 2 * sby);
  const strip = (
    name: string,
    cx: number,
    cy: number,
    cw: number,
    ch: number,
    fw: number,
    fh: number,
  ) =>
    `[${name}]crop=${cw}:${ch}:${cx}:${cy},scale=${fw}:${fh}:flags=bilinear[${name}s]`;
  return [
    `gradients=s=${sw}x${sh}:r=${fps}:d=${duration}:${colors}:c7=${hex(NEON_COLORS[0])}:` +
      `nb_colors=8:speed=0.03[nfg]`,
    `color=c=black:s=${sw}x${sh}:r=${fps}:d=${duration},format=gray,` +
      `drawbox=x=${ss(x - glow)}:y=${ss(y - glow)}:w=${ss(w + 2 * glow)}:h=${ss(h + 2 * glow)}:color=0x404040:t=${Math.max(1, ss(t + 2 * glow))},` +
      `drawbox=x=${ss(x)}:y=${ss(y)}:w=${ss(w)}:h=${ss(h)}:color=white:t=${Math.max(1, ss(t))}[nfm]`,
    `[nfg][nfm]alphamerge,split=4[nt][nb][nl][nr]`,
    strip("nt", 0, 0, sw, sby, width, fullY),
    strip("nb", 0, sh - sby, sw, sby, width, fullY),
    strip("nl", 0, sby, sbx, sSideH, fullX, sideH),
    strip("nr", sw - sbx, sby, sbx, sSideH, fullX, sideH),
    `[${input}][nts]overlay=0:0:shortest=1[nf1]`,
    `[nf1][nbs]overlay=0:${height - fullY}:shortest=1[nf2]`,
    `[nf2][nls]overlay=0:${fullY}:shortest=1[nf3]`,
    `[nf3][nrs]overlay=${width - fullX}:${fullY}:shortest=1[${output}]`,
  ].join(";");
}
