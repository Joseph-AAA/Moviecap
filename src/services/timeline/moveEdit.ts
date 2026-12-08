/**
 * ✋ Move a part: long-press a part on the strip and drop it between two
 * other parts. The main video FILE is saved again with the parts in the new
 * order (see moveArgs / moveParts), so every time in the edit is a time on
 * that new file. This file changes the edit to match:
 * - each part keeps its id, mirror, sound, shortened ends...; only its
 *   place changes;
 * - everything that starts inside a part goes with that part (blur, text,
 *   logos, video layers, transitions, freezes);
 * - a subtitle / voice line goes with the part where MOST of it is (one
 *   that starts just before a split belongs to the part after it);
 * - something that starts inside a part but runs past its end is cut at
 *   the part's end (it would hang over the wrong scene), except a layer
 *   that lasts until the video's end: that one stays as it is;
 * - your own audio (music) and the background stay: they belong to the
 *   whole video.
 * Pure (no React Native imports) so it runs in `npm test`.
 */
import type {
  DubTrack,
  EditConfig,
  FreezeEffect,
  Segment,
  TransitionEffect,
  VideoPart,
} from "../../types/edit.ts";
import { partIndexAt, partsOf } from "./parts.ts";

const round = (v: number) => Math.round(v * 1000) / 1000;
const same = (a: number, b: number) => Math.abs(a - b) < 0.0005;
/**
 * "Until the end" (a layer ending this close to the video's end). Every move
 * or join saves the file again, a few hundredths of a second longer: after
 * some moves a whole-video logo ended 0.07 s too early and was cut.
 */
const END_SLACK = 0.3;

/** The parts after moving `partId` to place `toIndex` (0 = first). */
export interface PartMove {
  /** The new parts, in the new order, with their times on the new file. */
  parts: VideoPart[];
  /**
   * The stretches of the CURRENT file to write, in the new order (parts
   * that stay next to each other are one stretch).
   */
  pieces: { start: number; end: number }[];
}

/**
 * Move a part. `toIndex` is its place in the new order (0 = first). null:
 * nothing to move (one part, unknown part, or the same place).
 */
export function planPartMove(
  config: EditConfig,
  partId: string,
  toIndex: number,
): PartMove | null {
  const parts = partsOf(config);
  const from = parts.findIndex((p) => p.id === partId);
  if (parts.length < 2 || from === -1) return null;
  const to = Math.max(0, Math.min(parts.length - 1, Math.round(toIndex)));
  if (to === from) return null;

  const order = parts.filter((p) => p.id !== partId);
  order.splice(to, 0, parts[from]);

  const pieces: { start: number; end: number }[] = [];
  for (const p of order) {
    const last = pieces[pieces.length - 1];
    if (last && same(last.end, p.start)) last.end = p.end;
    else pieces.push({ start: p.start, end: p.end });
  }

  const videoEnd = parts[parts.length - 1].end;
  let t = 0;
  const moved = order.map((p, i) => {
    const start = round(t);
    t += p.end - p.start;
    const end = i === order.length - 1 ? videoEnd : round(t);
    return { ...p, start, end };
  });
  return { parts: moved, pieces };
}

/**
 * Moves times from one order of parts to another (parts matched by id; a
 * part missing from `to` stays where it is).
 */
export function partMapper(
  from: VideoPart[],
  to: VideoPart[],
  duration: number,
) {
  const shift = from.map((p) => {
    const there = to.find((q) => q.id === p.id);
    return there ? there.start - p.start : 0;
  });
  const point = (t: number) => {
    const i = partIndexAt(from, t);
    return i === -1 ? t : round(t + shift[i]);
  };
  /** `untilEndStays`: a layer lasting until the end still does. */
  const range = (
    start: number,
    end: number,
    untilEndStays: boolean,
  ): { start: number; end: number } => {
    const i = partIndexAt(from, start);
    if (i === -1) return { start, end };
    const j = Math.max(i, partIndexAt(from, Math.max(start, end - 0.0005)));
    // Next-door parts that moved by the same amount move as one.
    let k = i;
    while (k < j && same(shift[k + 1], shift[i])) k++;
    if (k === j) return { start: round(start + shift[i]), end: round(end + shift[i]) };
    if (untilEndStays && end >= duration - END_SLACK)
      return { start, end: Math.max(end, duration) };
    return {
      start: round(start + shift[i]),
      end: round(Math.min(end, from[k].end) + shift[i]),
    };
  };
  /** The whole of it goes where most of it is; `left`: seconds cut off. */
  const most = (start: number, end: number) => {
    let best = { start, end };
    let bestLength = -1;
    for (let i = 0; i < from.length; ) {
      // Next-door parts that moved by the same amount are one.
      let k = i;
      while (k + 1 < from.length && same(shift[k + 1], shift[i])) k++;
      // Before the first / after the last part counts as that part.
      const a = i === 0 ? start : Math.max(start, from[i].start);
      const b = k === from.length - 1 ? end : Math.min(end, from[k].end);
      if (b - a > bestLength + 0.0005) {
        bestLength = b - a;
        best = { start: round(a + shift[i]), end: round(b + shift[i]) };
      }
      i = k + 1;
    }
    return { ...best, left: Math.max(0, round(end - start - bestLength)) };
  };
  return { point, range, most };
}

type Mapper = ReturnType<typeof partMapper>;

function moveLayers<T extends { start: number; end: number }>(
  items: T[] | undefined,
  map: Mapper,
): T[] | undefined {
  return items?.map((item) => ({
    ...item,
    ...map.range(item.start, item.end, true),
  }));
}

function moveTransitions(items: TransitionEffect[], map: Mapper) {
  return items.map((t) => ({ ...t, at: map.point(t.at) }));
}

function moveFreezes(items: FreezeEffect[], map: Mapper) {
  return items.map((f) => {
    const r = map.range(f.sourceTime, f.sourceTime + f.duration, false);
    return { ...f, sourceTime: r.start, duration: round(r.end - r.start) };
  });
}

/** Default cut points move with their parts; the pieces are rebuilt in order. */
function moveSegments(
  segments: Segment[],
  map: Mapper,
  duration: number,
): Segment[] {
  const starts = segments
    .map((s) => ({ id: s.id, start: s.start <= 0.0005 ? 0 : map.point(s.start) }))
    .sort((a, b) => a.start - b.start)
    .filter((s, i, all) => i === 0 || !same(s.start, all[i - 1].start));
  if (starts.length > 0) starts[0].start = 0;
  return starts.map((s, i) => ({
    id: s.id,
    start: s.start,
    end: i + 1 < starts.length ? starts[i + 1].start : duration,
  }));
}

/** AI Dub lines (shown and deleted) go with the part most of them is in. */
export function moveDub(dub: DubTrack, map: Mapper): DubTrack {
  const lines = <T extends { start: number; end: number }>(items: T[]) =>
    items.map((s) => {
      const { start, end } = map.most(s.start, s.end);
      return { ...s, start, end };
    });
  return {
    ...dub,
    segments: lines(dub.segments).sort((a, b) => a.start - b.start),
    deleted: dub.deleted ? lines(dub.deleted) : dub.deleted,
    ...(dub.skip
      ? { skip: lines(dub.skip).sort((a, b) => a.start - b.start) }
      : {}),
  };
}

/** Ignore a line reaching this little (s) into another part. */
const SMALL_CUT = 0.8;

/**
 * How many lines are spoken across a split that this move pulls apart: they
 * can't be in both places, so one of the parts has no voice there.
 */
export function linesPulledApart(
  config: EditConfig,
  parts: VideoPart[],
): number {
  const map = partMapper(partsOf(config), parts, config.sourceDuration);
  return (config.dub?.segments ?? []).filter(
    (s) => map.most(s.start, s.end).left >= SMALL_CUT,
  ).length;
}

/**
 * The edit once the main video is saved again with `parts` (from
 * planPartMove) as the new file `uri`.
 */
export function applyPartMove(
  config: EditConfig,
  parts: VideoPart[],
  uri: string,
): EditConfig {
  const duration = config.sourceDuration;
  const map = partMapper(partsOf(config), parts, duration);
  const def = config.defaultEdit;
  return {
    ...config,
    sourceUri: uri,
    parts,
    defaultEdit: def
      ? {
          ...def,
          segments: moveSegments(def.segments, map, duration),
          transitions: moveTransitions(def.transitions, map),
          freezes: moveFreezes(def.freezes, map),
        }
      : def,
    custom: {
      ...config.custom,
      transitions: moveTransitions(config.custom.transitions, map),
      freezes: moveFreezes(config.custom.freezes, map),
      blurs: moveLayers(config.custom.blurs, map) ?? [],
      texts: moveLayers(config.custom.texts, map),
      images: moveLayers(config.custom.images, map),
      videos: moveLayers(config.custom.videos, map),
      // audios: your music stays where it is.
    },
    dub: config.dub ? moveDub(config.dub, map) : config.dub,
  };
}

/**
 * ↶ Undo / ↷ Redo of a change of the main video file: AI Dub is not part
 * of Undo (it keeps its own), so its lines are moved to match the parts of
 * the edit being restored. A line the move had cut (it crossed a split) and
 * that wasn't changed since gets its full time back.
 */
export function dubForParts(
  dub: DubTrack,
  current: EditConfig,
  target: EditConfig,
): DubTrack {
  const back = moveDub(
    dub,
    partMapper(partsOf(current), partsOf(target), current.sourceDuration),
  );
  if (!target.dub) return back;
  // What the move made of the lines of the edit being restored.
  const there = moveDub(
    target.dub,
    partMapper(partsOf(target), partsOf(current), current.sourceDuration),
  );
  const list = (d: DubTrack) => [...d.segments, ...(d.deleted ?? [])];
  const now = new Map(list(dub).map((s) => [s.id, s]));
  const made = new Map(list(there).map((s) => [s.id, s]));
  const full = new Map(list(target.dub).map((s) => [s.id, s]));
  const restore = <T extends { id: string; start: number; end: number }>(
    items: T[],
  ) =>
    items.map((s) => {
      const a = now.get(s.id);
      const b = made.get(s.id);
      const f = full.get(s.id);
      return a && b && f && same(a.start, b.start) && same(a.end, b.end)
        ? { ...s, start: f.start, end: f.end }
        : s;
    });
  return {
    ...back,
    segments: restore(back.segments).sort((a, b) => a.start - b.start),
    deleted: back.deleted ? restore(back.deleted) : back.deleted,
  };
}
