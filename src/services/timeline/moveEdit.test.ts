// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type {
  AudioLayer,
  BlurRegion,
  EditConfig,
  TextLayer,
  VideoPart,
} from "../../types/edit.ts";
import { createEmptyEditConfig } from "./editTimeline.ts";
import { redo, undo, emptyHistory, recordChange } from "./history.ts";
import { applyPartMove, linesPulledApart, planPartMove } from "./moveEdit.ts";

const NOW = new Date("2026-12-07T00:00:00Z");
const text = (id: string, start: number, end: number) =>
  ({ id, start, end }) as unknown as TextLayer;
const blur = (id: string, start: number, end: number) =>
  ({ id, start, end }) as unknown as BlurRegion;
const audio = (id: string, start: number, end: number) =>
  ({ id, start, end }) as unknown as AudioLayer;
const line = (id: string, start: number, end: number) => ({
  id,
  start,
  end,
  original: "",
  text: id,
});

// A 0-10 | B 10-20 | C 20-30 (C = a joined clip at the end).
const PARTS: VideoPart[] = [
  { id: "A", start: 0, end: 10 },
  { id: "B", start: 10, end: 20, mirror: true },
  { id: "C", start: 20, end: 30, cutStart: 1 },
];

function edit(): EditConfig {
  const c = createEmptyEditConfig("file:///p/original.mp4", 30, NOW);
  return {
    ...c,
    parts: PARTS,
    custom: {
      ...c.custom,
      transitions: [{ id: "t", origin: "custom", at: 22, kind: "fade", duration: 1 }],
      freezes: [
        {
          id: "f",
          origin: "custom",
          sourceTime: 25,
          duration: 2,
          zoomFrom: 1,
          zoomTo: 1.1,
          zoomDirection: "center",
        },
      ],
      blurs: [blur("b", 12, 14)],
      texts: [text("title", 0, 30), text("inC", 21, 24), text("cross", 8, 12), text("toEnd", 15, 30)],
      audios: [audio("music", 0, 30)],
    },
    dub: {
      sourceLanguage: "English",
      segments: [line("a", 2, 4), line("c", 26, 29), line("x", 19, 21)],
      deleted: [line("gone", 23, 24)],
      model: "m",
      generatedAt: "x",
    },
  };
}

describe("✋ move a part: new order and the file pieces", () => {
  it("C to the middle: A | C | B, each part keeps its settings", () => {
    const move = planPartMove(edit(), "C", 1)!;
    assert.deepEqual(
      move.parts.map((p) => [p.id, p.start, p.end]),
      [["A", 0, 10], ["C", 10, 20], ["B", 20, 30]],
    );
    assert.equal(move.parts[1].cutStart, 1);
    assert.equal(move.parts[2].mirror, true);
    assert.deepEqual(move.pieces, [
      { start: 0, end: 10 },
      { start: 20, end: 30 },
      { start: 10, end: 20 },
    ]);
  });

  it("parts that stay next to each other are one piece", () => {
    const move = planPartMove(edit(), "A", 2)!;
    assert.deepEqual(move.parts.map((p) => p.id), ["B", "C", "A"]);
    assert.deepEqual(move.pieces, [
      { start: 10, end: 30 },
      { start: 0, end: 10 },
    ]);
  });

  it("nothing to do: same place, unknown part, or one part", () => {
    assert.equal(planPartMove(edit(), "B", 1), null);
    assert.equal(planPartMove(edit(), "nope", 0), null);
    assert.equal(planPartMove({ ...edit(), parts: null }, "part-whole", 0), null);
  });
});

describe("✋ move a part: everything goes with its part", () => {
  const before = edit();
  const move = planPartMove(before, "C", 1)!;
  const after = applyPartMove(before, move.parts, "file:///p/original.m1.mp4");

  it("new file, same length", () => {
    assert.equal(after.sourceUri, "file:///p/original.m1.mp4");
    assert.equal(after.sourceDuration, 30);
  });

  it("subtitles and voice lines move with their part (C: -10 s, B: +10 s)", () => {
    const at = (id: string) => after.dub!.segments.find((s) => s.id === id)!;
    assert.deepEqual([at("a").start, at("a").end], [2, 4]);
    assert.deepEqual([at("c").start, at("c").end], [16, 19]);
    // Half in B, half in C: moves with B, cut at B's end.
    assert.deepEqual([at("x").start, at("x").end], [29, 30]);
    assert.deepEqual(after.dub!.segments.map((s) => s.id), ["a", "c", "x"]);
    assert.deepEqual([after.dub!.deleted![0].start, after.dub!.deleted![0].end], [13, 14]);
  });

  it("a line that starts just before a split goes with the part after it", () => {
    // Split twice, middle part to the end; the last line starts 0.18 s
    // before the second split (seen on the phone: part 3 was silent).
    const c: EditConfig = {
      ...before,
      dub: { ...before.dub!, segments: [line("b", 12, 19), line("last", 19.82, 29)], deleted: [] },
    };
    const m = planPartMove(c, "B", 2)!;
    const moved = applyPartMove(c, m.parts, "file:///n.mp4");
    assert.deepEqual(
      moved.dub!.segments.map((s) => [s.id, s.start, s.end]),
      [["last", 10, 19], ["b", 22, 29]],
    );
    assert.equal(linesPulledApart(c, m.parts), 0);
    // Undo: the full time is back; a line changed since keeps its change.
    const history = recordChange(emptyHistory(), c, moved, 1);
    assert.deepEqual(undo(history, moved)!.config.dub!.segments, c.dub!.segments);
    const changed = {
      ...moved,
      dub: { ...moved.dub!, segments: [line("last", 10, 15), line("b", 22, 29)] },
    };
    assert.deepEqual(
      undo(history, changed)!.config.dub!.segments.map((s) => [s.id, s.start, s.end]),
      [["b", 12, 19], ["last", 20, 25]],
    );
  });

  it("warns about a line spoken across a split that is pulled apart", () => {
    const c: EditConfig = {
      ...before,
      dub: { ...before.dub!, segments: [line("long", 14, 28)] },
    };
    assert.equal(linesPulledApart(c, planPartMove(c, "B", 2)!.parts), 1);
    // B and C stay together: nothing is pulled apart.
    assert.equal(linesPulledApart(c, planPartMove(c, "A", 2)!.parts), 0);
  });

  it("effects and layers move; long ones are cut at the part's end", () => {
    assert.equal(after.custom.transitions[0].at, 12);
    assert.equal(after.custom.freezes[0].sourceTime, 15);
    assert.equal(after.custom.freezes[0].duration, 2);
    assert.deepEqual([after.custom.blurs[0].start, after.custom.blurs[0].end], [22, 24]);
    const t = (id: string) => after.custom.texts!.find((x) => x.id === id)!;
    assert.deepEqual([t("inC").start, t("inC").end], [11, 14]);
    assert.deepEqual([t("cross").start, t("cross").end], [8, 10]);
  });

  it("whole-video and until-the-end layers, and music, stay", () => {
    const t = (id: string) => after.custom.texts!.find((x) => x.id === id)!;
    assert.deepEqual([t("title").start, t("title").end], [0, 30]);
    assert.deepEqual([t("toEnd").start, t("toEnd").end], [15, 30]);
    assert.deepEqual(after.custom.audios, before.custom.audios);
  });

  it("a whole-video layer stays whole after many moves (longer file each time)", () => {
    let config = edit();
    for (let i = 0; i < 10; i++) {
      config = { ...config, sourceDuration: config.sourceDuration + 0.07 };
      const next = planPartMove(config, "C", i % 2 ? 2 : 1)!;
      config = applyPartMove(config, next.parts, `file:///p/original.m${i}.mp4`);
    }
    const title = config.custom.texts!.find((x) => x.id === "title")!;
    assert.equal(title.start, 0);
    assert.ok(title.end >= config.sourceDuration - 0.001, `ends at ${title.end}`);
  });

  it("default cut points move and stay in order", () => {
    const withDefault: EditConfig = {
      ...before,
      defaultEdit: {
        seed: 1,
        generatedAt: "x",
        segments: [
          { id: "s1", start: 0, end: 5 },
          { id: "s2", start: 5, end: 25 },
          { id: "s3", start: 25, end: 30 },
        ],
        transitions: [{ id: "d", origin: "default", at: 5, kind: "wave", duration: 2 }],
        freezes: [],
      },
    };
    const moved = applyPartMove(withDefault, move.parts, "file:///x.mp4");
    assert.deepEqual(
      moved.defaultEdit!.segments.map((s) => [s.start, s.end]),
      [[0, 5], [5, 15], [15, 30]],
    );
    assert.equal(moved.defaultEdit!.transitions[0].at, 5);
  });

  it("↶ Undo brings the old file and the lines back; ↷ Redo moves them again", () => {
    const history = recordChange(emptyHistory(), before, after, 1);
    const back = undo(history, after)!;
    assert.equal(back.config.sourceUri, before.sourceUri);
    assert.deepEqual(
      back.config.dub!.segments.map((s) => [s.id, s.start, s.end]),
      [["a", 2, 4], ["x", 19, 21], ["c", 26, 29]],
    );
    const again = redo(back.history, back.config)!;
    assert.equal(again.config.sourceUri, after.sourceUri);
    assert.deepEqual(again.config.dub!.segments, after.dub!.segments);
  });
});
