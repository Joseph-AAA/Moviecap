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
  const size = `${width}x${height}`;
  return [
    `gradients=s=${size}:r=${fps}:d=${duration}:${colors}:c7=${hex(NEON_COLORS[0])}:` +
      `nb_colors=8:speed=0.03[nfg]`,
    `color=c=black:s=${size}:r=${fps}:d=${duration},format=gray,` +
      `drawbox=x=${x - glow}:y=${y - glow}:w=${w + 2 * glow}:h=${h + 2 * glow}:color=0x404040:t=${t + 2 * glow},` +
      `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=white:t=${t}[nfm]`,
    `[nfg][nfm]alphamerge[nfr]`,
    `[${input}][nfr]overlay=0:0:shortest=1[${output}]`,
  ].join(";");
}
