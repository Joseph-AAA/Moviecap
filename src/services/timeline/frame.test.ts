// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildFinalArgs } from "../render/renderPieces.ts";
import { createEmptyEditConfig, hasEditEffects } from "./editTimeline.ts";
import {
  buildFrameFilter,
  clampFrame,
  defaultFrame,
  frameRect,
  MAX_FRAME_THICKNESS,
} from "./frame.ts";

describe("frames", () => {
  it("neon is 20 px and gold 4 px; a frame counts as an effect", () => {
    assert.equal(defaultFrame("neon").thickness, 20);
    assert.equal(defaultFrame("gold").thickness, 4);
    const config = {
      ...createEmptyEditConfig("file:///v.mp4", 10),
      frame: defaultFrame("gold"),
    };
    assert.equal(hasEditEffects(config), true);
  });

  it("custom: thickness and inset stay in range; size follows the picture", () => {
    const f = clampFrame({
      style: "neon",
      thickness: 99,
      insetX: -1,
      insetY: 0.9,
    });
    assert.equal(f.thickness, MAX_FRAME_THICKNESS);
    assert.equal(f.insetX, 0);
    assert.equal(f.insetY, 0.25);
    // 5 px on a 720-wide picture = 8 px on 1080; 5% inset each side.
    const r = frameRect(
      { style: "neon", thickness: 5, insetX: 0.05, insetY: 0.05 },
      1080,
      1920,
    );
    assert.deepEqual(r, { x: 54, y: 96, w: 972, h: 1728, t: 8 });
  });

  it("export: gold = two lines; neon = turning rainbow on the frame line", () => {
    const gold = buildFrameFilter(
      defaultFrame("gold"),
      720,
      1280,
      30,
      10,
      "v0",
      "vout",
    );
    assert.equal((gold.match(/drawbox=/g) ?? []).length, 2);
    assert.match(gold, /^\[v0\].*\[vout\]$/);
    const neon = buildFrameFilter(
      defaultFrame("neon"),
      720,
      1280,
      30,
      10,
      "v0",
      "vout",
    );
    // Rainbow made at half size (fast) and laid on the 4 border strips only.
    assert.match(neon, /gradients=s=360x640:r=30:d=10:/);
    assert.match(neon, /alphamerge,split=4/);
    assert.equal((neon.match(/overlay=/g) ?? []).length, 4);
    assert.match(neon, /^gradients/);
    assert.match(neon, /\[v0\]\[nts\]overlay=0:0:shortest=1/);
    assert.match(neon, /\[nrs\]overlay=\d+:\d+:shortest=1\[vout\]$/);
  });

  it("export: the frame is drawn below the Burmese subtitles", () => {
    const args = buildFinalArgs({
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/o.mp4",
      rangeStart: 0,
      duration: 10,
      hasAudio: false,
      source: {
        width: 720,
        height: 1280,
        frameRate: 30,
        hasAudio: false,
        videoBitrate: 2_000_000,
      },
      encoder: "mpeg4",
      frame: defaultFrame("gold"),
      subtitles: [{ path: "/s.png", start: 1, end: 3 }],
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.ok(graph.indexOf("drawbox") < graph.indexOf("[sub0]"));
    assert.ok(graph.endsWith("[vout]"));
  });
});

describe("whole-video speed", () => {
  const base = {
    listPath: "/l.txt",
    inputPath: "/in.mp4",
    outputPath: "/o.mp4",
    rangeStart: 0,
    duration: 12,
    hasAudio: true,
    source: {
      width: 720,
      height: 1280,
      frameRate: 30,
      hasAudio: true,
      videoBitrate: 2_000_000,
    },
    encoder: "mpeg4" as const,
  };
  it("1.5x: picture and sound sped up last; output 8 s", () => {
    const args = buildFinalArgs({
      ...base,
      speed: 1.5,
      frame: defaultFrame("gold"),
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.match(graph, /\[vout\]setpts=PTS\/1\.5,fps=30\[vspeed\]/);
    assert.match(graph, /\[1:a\]atempo=1\.5\[aspeed\]/);
    assert.equal(args[args.lastIndexOf("-t") + 1], "8");
  });
  it("a speed change alone counts as an effect; 1x adds nothing", () => {
    const config = {
      ...createEmptyEditConfig("file:///v.mp4", 10),
      speed: 0.75,
    };
    assert.equal(hasEditEffects(config), true);
    const args = buildFinalArgs({ ...base, speed: 1 });
    assert.ok(!args.includes("-filter_complex"));
  });
});

describe("audio-only export", () => {
  it("makes only the sound: no picture inputs, no video output", () => {
    const args = buildFinalArgs({
      audioOnly: true,
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/o.m4a",
      rangeStart: 0,
      duration: 10,
      hasAudio: true,
      source: {
        width: 720,
        height: 1280,
        frameRate: 30,
        hasAudio: true,
        videoBitrate: 1e6,
      },
      encoder: "mpeg4",
      dub: { path: "/voice.m4a", originalVolume: 0.2, voiceVolume: 1 },
      frame: defaultFrame("neon"),
      layers: [{ path: "/t.png", x: 0, y: 0, width: 1, start: 0, end: 2 }],
      subtitles: [{ path: "/s.png", start: 0, end: 2 }],
      speed: 1.5,
    });
    const text = args.join(" ");
    assert.ok(args.includes("-vn"));
    assert.ok(!text.includes("/l.txt") && !text.includes(".png"));
    assert.ok(!/gradients|overlay|setpts/.test(text));
    assert.match(text, /atempo=1\.5/);
    assert.equal(args[args.length - 1], "/o.m4a");
  });
});
