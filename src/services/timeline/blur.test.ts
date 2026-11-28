// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BlurRegion } from "../../types/edit.ts";
import { buildFinalArgs } from "../render/renderPieces.ts";
import {
  activeBlursAt,
  addBlur,
  blurLaneCount,
  blurLanes,
  blurName,
  buildBlurFilter,
  deleteBlur,
  updateBlur,
} from "./blur.ts";
import { createEmptyEditConfig, unapplyDefaultEdit } from "./editTimeline.ts";

const NOW = new Date("2026-11-28T00:00:00.000Z");
const config = (duration = 40) => createEmptyEditConfig("file:///v.mp4", duration, NOW);
const region = (id: string, start: number, end: number, number = 1): BlurRegion => ({
  id, number, start, end, x: 0.1, y: 0.1, width: 0.3, height: 0.2, intensity: 7, shape: "rectangle",
});

describe("Blur Tool", () => {
  it("each tap adds Blur 1, Blur 2 … as a bottom band for the whole video", () => {
    const one = addBlur(config(), NOW);
    const two = addBlur(one.config, NOW);
    const blurs = two.config.custom.blurs;
    assert.deepEqual(blurs.map(blurName), ["Blur 1", "Blur 2"]);
    assert.equal(blurs[0].start, 0);
    assert.equal(blurs[0].end, 40);
    assert.ok(blurs[0].y > 0.6, "starts at the bottom (subtitle area)");
  });

  it("numbers are not reused while a blur still exists", () => {
    let c = addBlur(config(), NOW).config;
    c = addBlur(c, NOW).config;
    const first = c.custom.blurs[0].id;
    c = addBlur(deleteBlur(c, first, NOW), NOW).config;
    assert.deepEqual(c.custom.blurs.map(blurName), ["Blur 2", "Blur 3"]);
  });

  it("resizing width does not change height (and the other way round)", () => {
    const { config: c, id } = addBlur(config(), NOW);
    const before = c.custom.blurs[0];
    const wider = updateBlur(c, id, { width: 0.5 }, NOW).custom.blurs[0];
    assert.equal(wider.width, 0.5);
    assert.equal(wider.height, before.height);
    const taller = updateBlur(c, id, { height: 0.3, y: 0.6 }, NOW).custom.blurs[0];
    assert.equal(taller.height, 0.3);
    assert.equal(taller.width, before.width);
  });

  it("keeps boxes inside the picture and not too small", () => {
    const { config: c, id } = addBlur(config(), NOW);
    const moved = updateBlur(c, id, { x: 0.9, y: -1, width: 0.5, height: 0.001 }, NOW).custom.blurs[0];
    assert.ok(moved.x + moved.width <= 1 && moved.x >= 0);
    assert.ok(moved.y >= 0);
    assert.ok(moved.height >= 0.04);
  });

  it("keeps times inside the video and at least 0.5 s long", () => {
    const { config: c, id } = addBlur(config(), NOW);
    const t = updateBlur(c, id, { start: 39.9, end: 50 }, NOW).custom.blurs[0];
    assert.ok(t.end <= 40 && t.end - t.start >= 0.5);
  });

  it("shows only the blurs active at the playhead", () => {
    const blurs = [region("a", 0, 10), region("b", 5, 20, 2)];
    assert.deepEqual(activeBlursAt(blurs, 3).map((b) => b.id), ["a"]);
    assert.deepEqual(activeBlursAt(blurs, 7).map((b) => b.id), ["a", "b"]);
    assert.deepEqual(activeBlursAt(blurs, 25), []);
  });

  it("is never touched by Unapply Default", () => {
    const { config: c } = addBlur(config(), NOW);
    assert.deepEqual(unapplyDefaultEdit(c, NOW).custom.blurs, c.custom.blurs);
  });
});

describe("blur timeline lane packing", () => {
  it("your example: Blur 2 shares Blur 1's row when it fits after it", () => {
    const lanes = blurLanes([region("b1", 0, 20, 1), region("b2", 25, 40, 2)]);
    assert.equal(lanes.b1, 0);
    assert.equal(lanes.b2, 0);
  });

  it("moves to its own row when it overlaps in time", () => {
    const blurs = [region("b1", 0, 20, 1), region("b2", 15, 40, 2)];
    const lanes = blurLanes(blurs);
    assert.notEqual(lanes.b1, lanes.b2);
    assert.equal(blurLaneCount(blurs), 2);
  });

  it("reuses the first free row (3 blurs, 2 rows)", () => {
    const blurs = [region("a", 0, 10), region("b", 5, 15, 2), region("c", 12, 20, 3)];
    const lanes = blurLanes(blurs);
    assert.equal(lanes.c, 0);
    assert.equal(blurLaneCount(blurs), 2);
  });
});

describe("blur in the export", () => {
  it("crops, blurs and overlays each region only during its time range", () => {
    const filter = buildBlurFilter([region("a", 5, 15), region("b", 20, 30, 2)], 720, 1280, 0, 40, "0:v", "vout")!;
    assert.equal((filter.match(/crop=/g) ?? []).length, 2);
    assert.match(filter, /enable='between\(t,5,15\)'/);
    assert.match(filter, /enable='between\(t,20,30\)'/);
    assert.match(filter, /\[vout\]$/);
  });

  it("shifts times to the exported trim range and skips blurs outside it", () => {
    const filter = buildBlurFilter([region("a", 5, 15), region("b", 30, 35, 2)], 720, 1280, 10, 25, "0:v", "vout")!;
    assert.equal((filter.match(/crop=/g) ?? []).length, 1);
    assert.match(filter, /between\(t,0,5\)/);
  });

  it("Max shrinks a subtitle band to a few pixels (unreadable)", () => {
    const max = { ...region("a", 0, 10), x: 0.05, y: 0.8, width: 0.9, height: 0.12, intensity: 10 };
    const filter = buildBlurFilter([max], 720, 1280, 0, 40, "0:v", "vout")!;
    const [, tw, th] = filter.match(/scale=(\d+):(\d+):flags=area/)!.map(Number);
    assert.ok(tw <= 6 && th <= 2, `shrunk to ${tw}x${th}`);
    const light = buildBlurFilter([{ ...max, intensity: 3 }], 720, 1280, 0, 40, "0:v", "vout")!;
    const [, lw] = light.match(/scale=(\d+):(\d+):flags=area/)!.map(Number);
    assert.ok(lw > tw * 5, "Light keeps much more detail than Max");
  });

  it("final step uses the blur filter only when there are blurs", () => {
    const base = {
      listPath: "/l.txt", inputPath: "/in.mp4", outputPath: "/o.mp4", rangeStart: 0, duration: 40, hasAudio: true,
      source: { width: 720, height: 1280, frameRate: 30, hasAudio: true, videoBitrate: 2_000_000 }, encoder: "mpeg4" as const,
    };
    const plain = buildFinalArgs(base);
    assert.ok(!plain.includes("-filter_complex"));
    assert.ok(plain.includes("0:v:0"));
    const blurred = buildFinalArgs({ ...base, blurs: [region("a", 0, 10)] });
    assert.ok(blurred.includes("-filter_complex"));
    assert.ok(blurred.includes("[vout]"));
    assert.ok(blurred.includes("1:a:0"), "audio still mapped");
  });
});
