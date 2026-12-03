// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createEmptyEditConfig } from "./editTimeline.ts";
import { buildFinalArgs } from "../render/renderPieces.ts";
import {
  buildMirrorFilter,
  mirroredRanges,
  partIndexAt,
  partsOf,
  splitAt,
  splitTimes,
  toggleMirrorAt,
} from "./parts.ts";

function config(duration = 20) {
  return createEmptyEditConfig("file:///v.mp4", duration);
}

describe("video parts (Split)", () => {
  it("no split = one part, the whole video", () => {
    const parts = partsOf(config());
    assert.equal(parts.length, 1);
    assert.deepEqual([parts[0].start, parts[0].end], [0, 20]);
  });

  it("splits the part under the playhead into two", () => {
    const once = splitAt(config(), 5)!;
    const twice = splitAt(once, 12)!;
    const parts = partsOf(twice);
    assert.deepEqual(
      parts.map((p) => [p.start, p.end]),
      [
        [0, 5],
        [5, 12],
        [12, 20],
      ],
    );
    assert.deepEqual(splitTimes(parts), [5, 12]);
    assert.equal(new Set(parts.map((p) => p.id)).size, 3);
  });

  it("refuses a split at the edge or next to another split", () => {
    assert.equal(splitAt(config(), 0.1), null);
    assert.equal(splitAt(config(), 19.9), null);
    const once = splitAt(config(), 5)!;
    assert.equal(splitAt(once, 5.1), null);
    assert.equal(splitAt(once, 5), null);
  });

  it("finds the part at a time", () => {
    const parts = partsOf(splitAt(config(), 5)!);
    assert.equal(partIndexAt(parts, 0), 0);
    assert.equal(partIndexAt(parts, 4.99), 0);
    assert.equal(partIndexAt(parts, 5), 1);
    assert.equal(partIndexAt(parts, 20), 1);
  });
});

describe("Mirror", () => {
  it("flips only the part under the playhead, and back", () => {
    const split = splitAt(config(), 5)!;
    const on = toggleMirrorAt(split, 7);
    assert.deepEqual(
      partsOf(on).map((p) => Boolean(p.mirror)),
      [false, true],
    );
    assert.deepEqual(mirroredRanges(on), [{ start: 5, end: 20 }]);
    const off = toggleMirrorAt(on, 7);
    assert.deepEqual(mirroredRanges(off), []);
  });

  it("no split: mirrors the whole video; next-door parts are joined", () => {
    assert.deepEqual(mirroredRanges(toggleMirrorAt(config(), 3)), [
      { start: 0, end: 20 },
    ]);
    let c = splitAt(splitAt(config(), 5)!, 10)!;
    c = toggleMirrorAt(toggleMirrorAt(c, 1), 6);
    assert.deepEqual(mirroredRanges(c), [{ start: 0, end: 10 }]);
  });

  it("builds a plain hflip for the whole range, an overlay for parts", () => {
    assert.equal(
      buildMirrorFilter([{ start: 0, end: 20 }], 2, 10, "0:v", "vmir"),
      "[0:v]hflip[vmir]",
    );
    const parts = buildMirrorFilter(
      [{ start: 5, end: 8 }],
      2,
      10,
      "0:v",
      "vmir",
    )!;
    assert.match(parts, /hflip/);
    assert.match(parts, /enable='between\(t,3,6\)'/);
    assert.equal(
      buildMirrorFilter([{ start: 15, end: 18 }], 2, 10, "0:v", "x"),
      null,
    );
  });
});

describe("Mirror in the export", () => {
  it("flips first, then blurs the flipped picture", () => {
    const args = buildFinalArgs({
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/out.mp4",
      rangeStart: 0,
      duration: 10,
      hasAudio: false,
      source: { width: 640, height: 360, fps: 30, hasAudio: false } as never,
      encoder: "libx264" as never,
      mirrors: [{ start: 2, end: 4 }],
      blurs: [
        {
          id: "b",
          start: 0,
          end: 10,
          x: 0.1,
          y: 0.1,
          width: 0.2,
          height: 0.2,
          intensity: 50,
        } as never,
      ],
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.ok(graph.startsWith("[0:v]split[mirA][mirB]"), graph);
    assert.ok(graph.includes("[vmir]"));
    assert.ok(
      !graph.slice(graph.indexOf("[vmir]") + 6).includes("[0:v]"),
      graph,
    );
    assert.equal(args[args.indexOf("-map") + 1], "[vout]");
  });

  it("only a mirror: hflip straight to the output", () => {
    const args = buildFinalArgs({
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/out.mp4",
      rangeStart: 0,
      duration: 10,
      hasAudio: false,
      source: { width: 640, height: 360, fps: 30, hasAudio: false } as never,
      encoder: "libx264" as never,
      mirrors: [{ start: 0, end: 10 }],
    });
    assert.equal(args[args.indexOf("-filter_complex") + 1], "[0:v]hflip[vout]");
  });
});
