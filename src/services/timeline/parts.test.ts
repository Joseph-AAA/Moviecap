// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createEmptyEditConfig } from "./editTimeline.ts";
import { buildFinalArgs } from "../render/renderPieces.ts";
import {
  buildMirrorFilter,
  buildOriginalVolumeFilter,
  keptSpan,
  originalVolumeAt,
  partVolumeRanges,
  toggleSoundAt,
  mirroredRanges,
  removedRanges,
  setPartEdge,
  sourceToStrip,
  stripMap,
  stripToSource,
  toggleDeleteAt,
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

describe("Shorten and delete parts", () => {
  it("moves a part's blue handles and lists what is removed", () => {
    const c = splitAt(config(), 10)!;
    const [first, second] = partsOf(c);
    let e = setPartEdge(c, first.id, "end", 8);
    e = setPartEdge(e, second.id, "start", 11.5);
    assert.deepEqual(removedRanges(e), [{ start: 8, end: 11.5 }]);
    assert.deepEqual(keptSpan(partsOf(e)[0]), { from: 0, to: 8 });
  });

  it("a part always keeps a little", () => {
    const c = splitAt(config(), 10)!;
    const first = partsOf(c)[0];
    const e = setPartEdge(c, first.id, "end", -5);
    assert.ok(keptSpan(partsOf(e)[0]).to >= 0.3 - 1e-9);
  });

  it("deletes and restores a part, never the last one", () => {
    const c = splitAt(config(), 10)!;
    const d = toggleDeleteAt(c, 12)!;
    assert.deepEqual(removedRanges(d), [{ start: 10, end: 20 }]);
    assert.equal(toggleDeleteAt(d, 3), null);
    assert.deepEqual(removedRanges(toggleDeleteAt(d, 12)!), []);
    assert.equal(toggleDeleteAt(config(), 3), null);
  });

  it("no split inside a removed piece", () => {
    const c = splitAt(config(), 10)!;
    const e = setPartEdge(c, partsOf(c)[0].id, "end", 8);
    assert.equal(splitAt(e, 9), null);
    assert.ok(splitAt(e, 5));
  });

  it("the export cuts removed pieces out of picture and sound", () => {
    const args = buildFinalArgs({
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/out.mp4",
      rangeStart: 0,
      duration: 10,
      hasAudio: true,
      source: {
        width: 640,
        height: 360,
        frameRate: 30,
        hasAudio: true,
        videoBitrate: 1,
      },
      encoder: "mpeg4",
      removed: [{ start: 2, end: 4 }],
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.match(graph, /select='not\(between\(t,2,4\)\)'/);
    assert.match(graph, /aselect='not\(between\(t,2,4\)\)'/);
    assert.equal(args[args.lastIndexOf("-t") + 1], "8");
  });
});

describe("Closed-up strip", () => {
  it("maps source times to the strip and back, skipping removed video", () => {
    let c = splitAt(splitAt(config(), 5)!, 10)!;
    c = toggleDeleteAt(c, 7)!; // 5-10 deleted
    c = setPartEdge(c, partsOf(c)[2].id, "end", 18); // 18-20 cut
    const map = stripMap(partsOf(c), 20);
    assert.equal(map.total, 13);
    assert.equal(sourceToStrip(map, 3), 3);
    assert.equal(sourceToStrip(map, 7), 5); // inside the deleted part
    assert.equal(sourceToStrip(map, 12), 7);
    assert.equal(stripToSource(map, 5), 10); // the join -> next piece
    assert.equal(stripToSource(map, 7), 12);
    assert.equal(stripToSource(map, 99), 18);
  });

  it("no parts: the whole video", () => {
    const map = stripMap([], 20);
    assert.equal(map.total, 20);
    assert.equal(stripToSource(map, 4), 4);
  });
});

describe("🔊 part sound", () => {
  it("no part with Sound on: the main volume everywhere", () => {
    const split = splitAt(config(), 10)!;
    assert.deepEqual(partVolumeRanges(split), []);
  });

  it("Sound on for some parts: only they play the original", () => {
    let c = splitAt(splitAt(config(), 10)!, 15)!;
    c = toggleSoundAt(c, 12);
    c = toggleSoundAt(c, 17);
    assert.deepEqual(
      partsOf(c).map((p) => Boolean(p.sound)),
      [false, true, true],
    );
    assert.deepEqual(partVolumeRanges(c), [
      { start: 0, end: 10, volume: 0 },
      { start: 10, end: 15, volume: null },
      { start: 15, end: 20, volume: null },
    ]);
    const off = toggleSoundAt(c, 12);
    assert.equal("sound" in partsOf(off)[1], false);
  });

  it("with a voice or own audio: silent until a part has Sound on", () => {
    const split = splitAt(config(), 10)!;
    assert.deepEqual(partVolumeRanges(split, true), [
      { start: 0, end: 10, volume: 0 },
      { start: 10, end: 20, volume: 0 },
    ]);
    assert.deepEqual(partVolumeRanges(toggleSoundAt(split, 12), true), [
      { start: 0, end: 10, volume: 0 },
      { start: 10, end: 20, volume: null },
    ]);
  });

  it("skips deleted parts and uses only the kept piece", () => {
    let c = splitAt(config(), 10)!;
    c = toggleSoundAt(c, 15);
    c = setPartEdge(c, partsOf(c)[1].id, "end", 18);
    c = toggleDeleteAt(c, 2)!;
    assert.deepEqual(partVolumeRanges(c), [
      { start: 10, end: 18, volume: null },
    ]);
  });

  it("a silent part is 0; a Sound-on part follows the main volume", () => {
    const ranges = [
      { start: 0, end: 4, volume: 0 },
      { start: 4, end: 6, volume: null },
    ];
    assert.equal(originalVolumeAt(ranges, 2, 0.7), 0);
    assert.equal(originalVolumeAt(ranges, 5, 0.7), 0.7);
  });

  it("builds a volume filter for FFmpeg", () => {
    assert.equal(buildOriginalVolumeFilter(0.5, []), "volume=0.5");
    assert.equal(
      buildOriginalVolumeFilter(0.8, [
        { start: 0, end: 2, volume: 0 },
        { start: 2, end: 3, volume: null },
        { start: 3, end: 4.5, volume: 0 },
      ]),
      "volume='if(between(t,0,2),0,if(between(t,3,4.5),0,0.8))':eval=frame",
    );
  });

  it("the export silences parts without Sound, even with no voice", () => {
    const base = {
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/out.mp4",
      rangeStart: 0,
      duration: 10,
      hasAudio: true,
      source: { width: 640, height: 360, fps: 30, hasAudio: true } as never,
      encoder: "libx264" as never,
    };
    const plain = buildFinalArgs({
      ...base,
      partVolumes: [
        { start: 0, end: 2, volume: 0 },
        { start: 2, end: 10, volume: null },
      ],
    });
    const graph = plain[plain.indexOf("-filter_complex") + 1];
    assert.ok(
      graph.includes("[1:a]volume='if(between(t,0,2),0,1)':eval=frame[orig]"),
      graph,
    );

    const dubbed = buildFinalArgs({
      ...base,
      dub: { path: "/voice.m4a", originalVolume: 0.6, voiceVolume: 1 },
      partVolumes: [
        { start: 0, end: 2, volume: null },
        { start: 2, end: 10, volume: 0 },
      ],
    });
    const dubGraph = dubbed[dubbed.indexOf("-filter_complex") + 1];
    assert.ok(
      dubGraph.includes("volume='if(between(t,2,10),0,0.6)':eval=frame[orig]"),
      dubGraph,
    );
  });
});
