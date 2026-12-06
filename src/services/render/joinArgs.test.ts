// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { buildJoinArgs, buildMoveArgs, type JoinInput } from "./joinArgs.ts";

const base: JoinInput = {
  mainPath: "/p/original.mp4",
  width: 1080,
  height: 1920,
  frameRate: 29.97,
  mainDuration: 30,
  mainHasAudio: true,
  clipPath: "/p/videos/clip.mp4",
  clipOffset: 2,
  clipLength: 5,
  clipHasAudio: true,
  outputPath: "/p/original.j1.mp4",
  encoder: "h264_mediacodec",
  bitrate: 4_000_000,
};

const graphOf = (args: string[]) => args[args.indexOf("-filter_complex") + 1];

describe("➕ join a clip to the end of the main video", () => {
  it("uses the chosen part of the clip, after the main video", () => {
    const args = buildJoinArgs(base);
    assert.deepEqual(args.slice(0, 9), [
      "-y", "-i", "/p/original.mp4", "-ss", "2", "-t", "5", "-i", "/p/videos/clip.mp4",
    ]);
    assert.equal(args.at(-1), "/p/original.j1.mp4");
    assert.ok(graphOf(args).endsWith("[v0][a0][v1][a1]concat=n=2:v=1:a=1[v][a]"));
  });

  it("both parts get the main video's size and frame rate; the clip is fitted over a blur", () => {
    const g = graphOf(buildJoinArgs(base));
    assert.ok(g.includes("[0:v]scale=1080:1920,setsar=1,fps=30,format=yuv420p[v0]"));
    assert.ok(g.includes("force_original_aspect_ratio=increase,crop=1080:1920,scale=68:120:flags=area,avgblur"));
    // Never boxblur: not in the app's FFmpeg build (FFmpeg 6 crashes the app).
    assert.ok(!/boxblur|(^|[^v])gblur/.test(g));
    assert.ok(g.includes("force_original_aspect_ratio=decrease"));
    assert.ok(g.includes("overlay=(W-w)/2:(H-h)/2,setsar=1,fps=30,format=yuv420p[v1]"));
  });

  it("sound: each part exactly as long as its picture; silence when there is none", () => {
    const g = graphOf(buildJoinArgs(base));
    assert.ok(g.includes("[0:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=30[a0]"));
    assert.ok(g.includes("apad,atrim=duration=5[a1]"));
    const silent = graphOf(buildJoinArgs({ ...base, mainHasAudio: false, clipHasAudio: false }));
    assert.ok(silent.includes("anullsrc=r=48000:cl=stereo,atrim=duration=30[a0]"));
    assert.ok(silent.includes("anullsrc=r=48000:cl=stereo,atrim=duration=5[a1]"));
    assert.ok(!silent.includes("[0:a]") && !silent.includes("[1:a]"));
  });

  it("odd sizes become even; the software encoder works too", () => {
    const args = buildJoinArgs({ ...base, width: 721, height: 1279, encoder: "mpeg4" });
    assert.ok(graphOf(args).includes("scale=722:1280"));
    assert.ok(args.includes("mpeg4"));
    assert.ok(!args.includes("h264_mediacodec"));
  });
});

describe("✋ move a part: write the main video in a new order", () => {
  const move = {
    mainPath: "/p/original.mp4",
    width: 1080,
    height: 1920,
    frameRate: 30,
    hasAudio: true,
    pieces: [
      { start: 0, end: 10 },
      { start: 20, end: 30 },
      { start: 10, end: 20 },
    ],
    outputPath: "/p/original.m1.mp4",
    encoder: "h264_mediacodec" as const,
    bitrate: 4_000_000,
  };

  it("each stretch is its own input, joined in the new order", () => {
    const args = buildMoveArgs(move);
    assert.deepEqual(args.slice(1, 7), ["-ss", "0", "-t", "10", "-i", "/p/original.mp4"]);
    assert.deepEqual(args.slice(7, 13), ["-ss", "20", "-t", "10", "-i", "/p/original.mp4"]);
    const g = graphOf(args);
    assert.ok(g.includes("[1:v]scale=1080:1920,setsar=1,format=yuv420p[v1]"));
    assert.ok(g.includes("[2:a]aformat=sample_rates=48000:channel_layouts=stereo,apad,atrim=duration=10[a2]"));
    assert.ok(g.endsWith("[v0][a0][v1][a1][v2][a2]concat=n=3:v=1:a=1[v][a]"));
    assert.equal(args.at(-1), "/p/original.m1.mp4");
  });

  it("no sound: silence for each stretch", () => {
    const g = graphOf(buildMoveArgs({ ...move, hasAudio: false }));
    assert.ok(g.includes("anullsrc=r=48000:cl=stereo,atrim=duration=10[a1]"));
    assert.ok(!g.includes(":a]"));
  });

  it("the phone's video chip reads the video when asked (H.264)", () => {
    const args = buildMoveArgs({ ...move, hwDecode: true });
    assert.deepEqual(args.slice(1, 9), [
      "-ss", "0", "-t", "10", "-c:v", "h264_mediacodec", "-i", "/p/original.mp4",
    ]);
    assert.ok(!buildMoveArgs(move).slice(0, 20).includes("h264_mediacodec"));
    const join = buildJoinArgs({ ...base, mainHwDecode: true });
    assert.deepEqual(join.slice(0, 5), ["-y", "-c:v", "h264_mediacodec", "-i", "/p/original.mp4"]);
    assert.ok(!join.slice(5, 12).includes("h264_mediacodec"));
  });
});
