// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { SourceInfo } from "../render/renderPieces.ts";
import { buildFinalArgs } from "../render/renderPieces.ts";
import {
  buildBackgroundFilter,
  buildBackgroundLoopList,
  clampBox,
  defaultBackground,
} from "./background.ts";

const SOURCE: SourceInfo = {
  width: 1080,
  height: 1920,
  frameRate: 30,
  hasAudio: true,
  videoBitrate: 4_000_000,
};

describe("background behind a cut, smaller video", () => {
  it("a new video: cut 10 px, 80% centred, the default video for the whole time", () => {
    const bg = defaultBackground(24.9);
    assert.equal(bg.enabled, true);
    assert.equal(bg.cut, 10);
    assert.deepEqual(bg.videoBox, { x: 0.1, y: 0.1, width: 0.8, height: 0.8 });
    assert.equal(bg.source?.kind, "default");
    assert.equal(bg.source?.end, 24.9);
  });

  it("cuts the main video and places it over the full-size background", () => {
    const filter = buildBackgroundFilter({
      input: "0:v",
      output: "vout",
      width: 1080,
      height: 1920,
      fps: 30,
      duration: 24.9,
      cut: 10,
      videoBox: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      backgroundBox: { x: 0, y: 0, width: 1, height: 1 },
      background: { index: 2, at: 0, length: 24.9 },
    });
    // The background is the base (no black picture needed).
    assert.ok(!filter.includes("color=c=black"));
    assert.ok(
      filter.includes("[2:v]setpts=PTS-STARTPTS,fps=30,scale=1080:1920"),
    );
    assert.ok(filter.includes("trim=duration=24.9[bgbase]"));
    // 10 px off every side, then 80%: 864x1536 at (108, 192).
    assert.ok(filter.includes("[0:v]crop=1060:1900:10:10,scale=864:1536"));
    assert.ok(
      filter.includes("[bgbase][bgmain]overlay=x=108:y=192:shortest=1[vout]"),
    );
  });

  it("a background that doesn't cover everything sits on black, only in its time", () => {
    const filter = buildBackgroundFilter({
      input: "vslow",
      output: "vbg",
      width: 1080,
      height: 1920,
      fps: 30,
      duration: 20,
      cut: 10,
      videoBox: { x: 0, y: 0.2, width: 1, height: 0.5 },
      backgroundBox: { x: 0.1, y: 0, width: 0.8, height: 1 },
      background: { index: 3, at: 5, length: 10 },
    });
    assert.ok(filter.includes("color=c=black:s=1080x1920:r=30:d=20"));
    assert.ok(filter.includes("scale=864:1920"));
    assert.ok(filter.includes("between(t,5,15)"));
    // Width and height resized separately (not proportional).
    assert.ok(filter.includes("scale=1080:960"));
  });

  it("no background: black behind the video", () => {
    const filter = buildBackgroundFilter({
      input: "0:v",
      output: "vout",
      width: 720,
      height: 1280,
      fps: 30,
      duration: 10,
      cut: 10,
      videoBox: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
      backgroundBox: { x: 0, y: 0, width: 1, height: 1 },
      background: null,
    });
    assert.ok(filter.includes("color=c=black"));
    assert.ok(filter.includes("[bgblack][bgmain]overlay"));
  });

  it("loops the chosen part of a background video, in step with the range", () => {
    const source = {
      kind: "video" as const,
      uri: "file:///bg.mp4",
      name: "bg",
      fileDuration: 30,
      offset: 2,
      offsetEnd: 8,
      start: 0,
      end: 40,
    };
    // 6 s part, 20 s to cover after 3 s already played: starts at 2+3 = 5.
    const list = buildBackgroundLoopList("/bg.mp4", source, 20, 3).split("\n");
    assert.deepEqual(list.slice(0, 6), [
      "file '/bg.mp4'",
      "inpoint 5",
      "outpoint 8",
      "file '/bg.mp4'",
      "inpoint 2",
      "outpoint 8",
    ]);
    // Enough repeats: (20 + 3) / 6 -> 4, plus one spare.
    assert.equal(list.filter((l) => l.startsWith("file")).length, 5);
  });

  it("the whole default video loops without in/out points", () => {
    const list = buildBackgroundLoopList(
      "/d.mp4",
      defaultBackground(20).source!,
      20,
    );
    assert.ok(!list.includes("inpoint") && !list.includes("outpoint"));
    assert.equal(list.trim().split("\n").length, 5);
  });

  it("boxes can't become tiny or leave the picture", () => {
    const box = clampBox({ x: -2, y: 0.95, width: 0.01, height: 3 });
    assert.equal(box.width, 0.1);
    assert.equal(box.height, 2);
    assert.ok(box.x >= -box.width && box.y <= 0.9);
  });

  it("export: the background goes under the layers, above blur and slowed parts", () => {
    const args = buildFinalArgs({
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/o.mp4",
      rangeStart: 0,
      duration: 10,
      hasAudio: true,
      source: SOURCE,
      encoder: "h264_mediacodec",
      blurs: [
        {
          id: "b",
          start: 0,
          end: 5,
          x: 0.1,
          y: 0.1,
          width: 0.2,
          height: 0.1,
          intensity: 10,
          shape: "rectangle",
        },
      ],
      layers: [{ path: "/t.png", start: 0, end: 5, x: 0, y: 0, width: 0.5 }],
      background: {
        cut: 10,
        videoBox: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
        backgroundBox: { x: 0, y: 0, width: 1, height: 1 },
        source: { path: "/bg.txt", list: true, at: 0, length: 10 },
      },
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.ok(args.join(" ").includes("-f concat -safe 0 -i /bg.txt"));
    const blurAt = graph.indexOf("avgblur");
    const bgAt = graph.indexOf("crop=1060:1900");
    const layerAt = graph.indexOf("[lay0]");
    assert.ok(blurAt >= 0 && blurAt < bgAt && bgAt < layerAt);
    assert.equal(args[args.indexOf("-map") + 1], "[vout]");
  });

  it("audio-only export ignores the background", () => {
    const args = buildFinalArgs({
      audioOnly: true,
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/o.m4a",
      rangeStart: 0,
      duration: 10,
      hasAudio: true,
      source: SOURCE,
      encoder: "mpeg4",
      background: {
        cut: 10,
        videoBox: { x: 0.1, y: 0.1, width: 0.8, height: 0.8 },
        backgroundBox: { x: 0, y: 0, width: 1, height: 1 },
        source: { path: "/bg.txt", list: true, at: 0, length: 10 },
      },
    });
    assert.ok(!args.includes("/bg.txt"));
  });
});
