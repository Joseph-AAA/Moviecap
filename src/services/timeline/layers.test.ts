// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildFinalArgs } from "../render/renderPieces.ts";
import { createEmptyEditConfig, hasEditEffects } from "./editTimeline.ts";
import {
  addVideo,
  videosOf,
  updateVideo,
  addAudio,
  audiosOf,
  updateAudio,
  addImage,
  addText,
  imagesOf,
  updateImage,
  deleteText,
  MAX_TEXT_SIZE,
  packLanes,
  textsOf,
  updateText,
} from "./layers.ts";

const NOW = new Date("2026-11-30T00:00:00.000Z");
const base = () => createEmptyEditConfig("file:///v.mp4", 20, NOW);

describe("text layers", () => {
  it("adds a text at the playhead for 3 s, numbered, and counts as an effect", () => {
    const { config, id } = addText(base(), 5, NOW);
    const [t] = textsOf(config);
    assert.equal(t.id, id);
    assert.equal(t.number, 1);
    assert.deepEqual([t.start, t.end], [5, 8]);
    assert.equal(hasEditEffects(config), true);
    const second = addText(config, 19.9, NOW).config;
    const t2 = textsOf(second)[1];
    assert.equal(t2.number, 2);
    assert.ok(t2.end <= 20 && t2.end - t2.start >= 0.5, "fits inside the video");
  });

  it("keeps a changed text inside the picture and sizes in range", () => {
    const { config, id } = addText(base(), 0, NOW);
    const moved = updateText(config, id, { x: 0.9, width: 0.7, size: 1 }, NOW);
    const t = textsOf(moved)[0];
    assert.ok(t.x + t.width <= 1.0001);
    assert.equal(t.size, MAX_TEXT_SIZE);
    assert.equal(textsOf(deleteText(moved, id, NOW)).length, 0);
  });

  it("packs bars that overlap in time into separate rows", () => {
    const { lanes, rows } = packLanes([
      { id: "a", start: 0, end: 5 },
      { id: "b", start: 3, end: 8 },
      { id: "c", start: 6, end: 9 },
    ]);
    assert.equal(rows, 2);
    assert.equal(lanes.a, 0);
    assert.equal(lanes.b, 1);
    assert.equal(lanes.c, 0);
  });
});

describe("text layers in the export", () => {
  it("overlays each text at its place, after the blur and before the subtitles", () => {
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
      layers: [{ path: "/t.png", start: 1, end: 4, x: 0.15, y: 0.1, width: 0.7 }],
      subtitles: [{ path: "/s.png", start: 2, end: 6 }],
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.match(graph, /\[1:v\]scale=504:-1\[lay0\]/);
    assert.match(
      graph,
      /overlay=x=main_w\*0\.15:y=main_h\*0\.1:enable='between\(t,1,4\)'\[vl0\]/,
    );
    assert.ok(graph.indexOf("[lay0]") < graph.indexOf("[sub0]"), "text below the subtitles");
    assert.ok(graph.endsWith("[vout]"));
  });
});

describe("image layers", () => {
  it("adds an image from the playhead to the end, keeping its shape", () => {
    const file = { uri: "file:///p/layers/a.png", width: 400, height: 200 };
    const { config, id } = addImage(base(), 4, file, NOW);
    const [img] = imagesOf(config);
    assert.equal(img.id, id);
    assert.deepEqual([img.start, img.end], [4, 20]);
    assert.equal(img.aspect, 0.5);
    assert.ok(img.x + img.width <= 1);
    assert.equal(hasEditEffects(config), true);
    const bigger = imagesOf(updateImage(config, id, { width: 2, opacity: 0 }, NOW))[0];
    assert.ok(bigger.x + bigger.width <= 1.0001, "stays on the picture");
    assert.ok(bigger.opacity > 0, "never fully invisible");
  });

  it("export: a see-through image gets its opacity", () => {
    const args = buildFinalArgs({
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/o.mp4",
      rangeStart: 0,
      duration: 10,
      hasAudio: false,
      source: { width: 720, height: 1280, frameRate: 30, hasAudio: false, videoBitrate: 2_000_000 },
      encoder: "mpeg4",
      layers: [{ path: "/logo.png", start: 0, end: 10, x: 0.7, y: 0.04, width: 0.25, opacity: 0.35 }],
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.match(graph, /scale=180:-1,format=rgba,colorchannelmixer=aa=0\.35\[lay0\]/);
  });
});

describe("your own audio", () => {
  it("plays from the playhead for as long as the file (inside the video)", () => {
    const file = { uri: "file:///p/layers/a.m4a", duration: 8, name: "song" };
    const { config, id } = addAudio(base(), 15, file, NOW);
    const [a] = audiosOf(config);
    assert.equal(a.id, id);
    assert.deepEqual([a.start, a.end], [15, 20], "cut at the video end");
    const early = audiosOf(updateAudio(config, id, { start: 2, end: 19 }, NOW))[0];
    assert.equal(early.end, 10, "never longer than the file (8 s)");
    const later = audiosOf(updateAudio(config, id, { start: 2, end: 10, offset: 5 }, NOW))[0];
    assert.equal(later.end, 5, "only 3 s left after starting 5 s into the file");
  });

  it("export: delayed to its time and mixed with the original sound", () => {
    const args = buildFinalArgs({
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/o.mp4",
      rangeStart: 0,
      duration: 10,
      hasAudio: true,
      source: { width: 720, height: 1280, frameRate: 30, hasAudio: true, videoBitrate: 2_000_000 },
      encoder: "mpeg4",
      audios: [{ path: "/song.m4a", offset: 3, length: 5, at: 2.5, volume: 0.8 }],
      originalVolume: 0.3,
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.ok(args.join(" ").includes("-ss 3 -t 5 -i /song.m4a"));
    assert.match(graph, /\[1:a\]volume=0\.3\[orig\]/);
    assert.match(graph, /volume=0\.8,adelay=2500:all=1\[my0\]/);
    assert.match(graph, /\[orig\]\[my0\]amix=inputs=2:duration=longest:normalize=0,apad\[aout\]/);
    assert.equal(args[args.indexOf("-map", args.indexOf("-map") + 1) + 1], "[aout]");
  });
});

describe("video on video", () => {
  it("adds a muted window from the playhead, as long as the clip", () => {
    const file = { uri: "file:///p/layers/v.mp4", duration: 6, width: 1920, height: 1080, hasAudio: true, name: "clip" };
    const { config, id } = addVideo(base(), 3, file, NOW);
    const [v] = videosOf(config);
    assert.equal(v.id, id);
    assert.deepEqual([v.start, v.end], [3, 9]);
    assert.equal(v.volume, 0, "muted at first");
    assert.equal(v.aspect, 0.5625);
    const moved = videosOf(updateVideo(config, id, { offset: 4, x: 0.9 }, NOW))[0];
    assert.equal(moved.end, 5, "only 2 s left after starting 4 s into the clip");
    assert.ok(moved.x + moved.width <= 1.0001);
  });

  it("export: shown at its place and time, sound only when not muted", () => {
    const make = (volume: number) =>
      buildFinalArgs({
        listPath: "/l.txt",
        inputPath: "/in.mp4",
        outputPath: "/o.mp4",
        rangeStart: 0,
        duration: 10,
        hasAudio: true,
        source: { width: 720, height: 1280, frameRate: 30, hasAudio: true, videoBitrate: 2_000_000 },
        encoder: "mpeg4",
        videos: [{ path: "/v.mp4", offset: 2, length: 3, at: 3, x: 0.05, y: 0.08, width: 0.6, volume, hasAudio: true }],
      });
    const args = make(0);
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.ok(args.join(" ").includes("-ss 2 -t 3 -i /v.mp4"));
    assert.match(graph, /scale=432:-2,setpts=PTS-STARTPTS\+3\/TB\[pip0\]/);
    assert.match(graph, /eof_action=pass:enable='between\(t,3,6\)'\[vout\]/);
    assert.ok(!graph.includes("adelay"), "muted: no clip sound");
    const loud = make(0.7);
    assert.match(loud[loud.indexOf("-filter_complex") + 1], /volume=0\.7,adelay=3000:all=1/);
  });
});
