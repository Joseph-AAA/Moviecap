/**
 * 🖼 / 🎞 Logo shapes (Original / Square / Circle) and borders, shared by the
 * Edit-page preview and the export so both look the same:
 * - Square / Circle use the MIDDLE of the picture (nothing is stretched).
 * - The border is drawn INSIDE the logo's size: its thickness is a part of
 *   the logo's width, and the picture fills the rest.
 */
import type { LogoBorder, LogoCrop, LogoShape } from "../../types/edit.ts";

export const LOGO_SHAPES: { shape: LogoShape; label: string }[] = [
  { shape: "original", label: "Original" },
  { shape: "square", label: "▢ Square" },
  { shape: "circle", label: "◯ Circle" },
];

/** Border thickness as a part of the logo's width. */
export const BORDER_SIZES: {
  size: LogoBorder["size"];
  label: string;
  fraction: number;
}[] = [
  { size: "thin", label: "Thin", fraction: 0.025 },
  { size: "medium", label: "Medium", fraction: 0.05 },
  { size: "thick", label: "Thick", fraction: 0.09 },
];

export const BORDER_COLORS: { label: string; color: string }[] = [
  { label: "White", color: "#FFFFFF" },
  { label: "Black", color: "#000000" },
  { label: "Gold", color: "#F5C542" },
  { label: "Purple", color: "#8B5CF6" },
  { label: "Red", color: "#EF4444" },
];

export const DEFAULT_BORDER: LogoBorder = { size: "medium", color: "#FFFFFF" };

export const DEFAULT_CROP: LogoCrop = { x: 0.5, y: 0.5, zoom: 1 };
export const MAX_LOGO_ZOOM = 4;
export const LOGO_ZOOM_STEP = 0.25;

const clamp = (v: number, min: number, max: number) =>
  Math.min(max, Math.max(min, v));

export function clampCrop(crop?: LogoCrop | null): LogoCrop {
  const c = crop ?? DEFAULT_CROP;
  return {
    x: Math.round(clamp(c.x, 0, 1) * 1000) / 1000,
    y: Math.round(clamp(c.y, 0, 1) * 1000) / 1000,
    zoom: Math.round(clamp(c.zoom, 1, MAX_LOGO_ZOOM) * 100) / 100,
  };
}

/**
 * Preview: where to draw the whole picture (its own `aspect`) inside a
 * ▢ / ◯ box `size` px wide so the chosen part fills the box. The box clips
 * the rest. Relative to the box's top-left corner.
 */
export function cropLayout(
  aspect: number,
  size: number,
  crop?: LogoCrop | null,
): { left: number; top: number; width: number; height: number } {
  const c = clampCrop(crop);
  const a = aspect > 0 ? aspect : 1;
  // The chosen square (min side / zoom of the picture) becomes `size` px.
  const scale = (size * c.zoom) / Math.min(1, a);
  const width = scale;
  const height = scale * a;
  return {
    left: -(width - size) * c.x,
    top: -(height - size) * c.y,
    width,
    height,
  };
}

/** Dragging the picture inside its box by (dx, dy) px moves the chosen part. */
export function panCrop(
  crop: LogoCrop | null | undefined,
  aspect: number,
  size: number,
  dx: number,
  dy: number,
): LogoCrop {
  const c = clampCrop(crop);
  const { width, height } = cropLayout(aspect, size, c);
  const spareX = width - size;
  const spareY = height - size;
  return clampCrop({
    ...c,
    // The picture follows the finger, so the shown part moves the other way.
    x: spareX > 0.5 ? c.x - dx / spareX : c.x,
    y: spareY > 0.5 ? c.y - dy / spareY : c.y,
  });
}

/** Height / width of the logo as shown (Square and Circle are 1). */
export function logoAspect(aspect: number, shape?: LogoShape): number {
  return !shape || shape === "original" ? aspect : 1;
}

/** Border thickness in pixels for a logo `width` px wide (0 = none). */
export function borderPixels(
  width: number,
  border?: LogoBorder | null,
): number {
  if (!border) return 0;
  const fraction =
    BORDER_SIZES.find((b) => b.size === border.size)?.fraction ?? 0.05;
  return Math.max(1, Math.round(width * fraction));
}

/** True when the logo needs the shape / border filter at export. */
export function hasLogoStyle(
  shape?: LogoShape,
  border?: LogoBorder | null,
): boolean {
  return Boolean((shape && shape !== "original") || border);
}

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
const hex = (color: string) =>
  `0x${color.replace("#", "").padEnd(6, "0").slice(0, 6).toUpperCase()}`;

/** A soft-edged circle mask (white inside), one frame repeated forever. */
function circleMask(width: number, height: number, out: string): string {
  return (
    `color=c=white:s=${width}x${height}:d=1,format=gray,` +
    `geq=lum='255*clip(W/2-hypot(X+0.5-W/2,Y+0.5-H/2),0,1)',` +
    `loop=loop=-1:size=1[${out}]`
  );
}

/**
 * FFmpeg filter steps that turn the logo stream `[input]` into `[output]`:
 * cut to the shape, scale to `width` px, add the border. Returns several
 * graph parts (joined with ";" by the caller). `id` keeps labels unique.
 * The result is RGBA (see-through outside a circle).
 */
export function buildLogoFilter(input: {
  id: string;
  inputLabel: string;
  outputLabel: string;
  /** Logo width in output pixels. */
  width: number;
  /** The picture's own height / width. */
  aspect: number;
  shape?: LogoShape;
  border?: LogoBorder | null;
  crop?: LogoCrop | null;
}): string[] {
  const { id, inputLabel, outputLabel, shape = "original", border } = input;
  const width = even(input.width);
  const height = even(width * logoAspect(input.aspect, shape));
  const b = borderPixels(width, border);
  const innerW = Math.max(2, width - 2 * b);
  const innerH = Math.max(2, height - 2 * b);
  const parts: string[] = [];

  // The chosen square: min side / zoom, placed at x / y of the spare room.
  const c = clampCrop(input.crop);
  const side = c.zoom === 1 ? "min(iw,ih)" : `min(iw,ih)/${c.zoom}`;
  const crop =
    shape === "original"
      ? ""
      : c.x === 0.5 && c.y === 0.5 && c.zoom === 1
        ? "crop='min(iw,ih)':'min(iw,ih)',"
        : `crop='${side}':'${side}':'(iw-ow)*${c.x}':'(ih-oh)*${c.y}',`;
  const picture = `${id}p`;
  parts.push(
    `[${inputLabel}]${crop}scale=${innerW}:${innerH},format=rgba[${picture}]`,
  );

  if (shape === "circle") {
    const mask = `${id}m`;
    const round = `${id}r`;
    parts.push(circleMask(innerW, innerH, mask));
    parts.push(`[${picture}][${mask}]alphamerge[${round}]`);
    if (!border) {
      parts.push(`[${round}]null[${outputLabel}]`);
      return parts;
    }
    // A ring: a full circle in the border colour, the picture on top.
    const disk = `${id}d`;
    const diskMask = `${id}dm`;
    const diskColor = `${id}dc`;
    parts.push(
      `color=c=${hex(border.color)}:s=${width}x${height}:d=1,format=rgba,` +
        `loop=loop=-1:size=1[${diskColor}]`,
    );
    parts.push(circleMask(width, height, diskMask));
    parts.push(`[${diskColor}][${diskMask}]alphamerge[${disk}]`);
    parts.push(
      `[${disk}][${round}]overlay=${b}:${b}:shortest=1:format=auto[${outputLabel}]`,
    );
    return parts;
  }

  if (!border) {
    parts.push(`[${picture}]null[${outputLabel}]`);
    return parts;
  }
  parts.push(
    `[${picture}]pad=${width}:${height}:${b}:${b}:color=${hex(border.color)}[${outputLabel}]`,
  );
  return parts;
}
