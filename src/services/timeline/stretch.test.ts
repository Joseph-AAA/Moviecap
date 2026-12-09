// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  END_HOLD_BEFORE,
  endHoldSeconds,
  outputDuration,
  outputToSource,
  partsInRange,
  pausePart,
  planVoice,
  shownTimes,
  setptsExpression,
  sourceToOutput,
  speedAt,
  timeRanges,
} from "./stretch.ts";

const close = (a: number, b: number) =>
  assert.ok(Math.abs(a - b) < 1e-6, `${a} ≈ ${b}`);

describe("slowed parts: time mapping", () => {
  const parts = [{ start: 2, end: 5, speed: 0.75 }]; // 3 s -> 4 s
  it("maps source time to the longer output time", () => {
    close(sourceToOutput(1, parts), 1);
    close(sourceToOutput(5, parts), 6);
    close(sourceToOutput(8, parts), 9);
    close(outputDuration(10, parts), 11);
    assert.equal(speedAt(3, parts), 0.75);
    assert.equal(speedAt(6, parts), 1);
  });
  it("maps back", () => {
    for (const t of [0, 1.5, 2, 3.3, 5, 7.9])
      close(outputToSource(sourceToOutput(t, parts), parts), t);
  });
  it("cuts parts to an export range and lists normal/slow stretches", () => {
    assert.deepEqual(partsInRange(parts, 3, 9), [
      { start: 0, end: 2, speed: 0.75 },
    ]);
    assert.deepEqual(
      timeRanges(parts, 10).map((r) => [r.start, r.end, r.speed]),
      [
        [0, 2, 1],
        [2, 5, 0.75],
        [5, 10, 1],
      ],
    );
  });
  it("builds an FFmpeg setpts expression", () => {
    assert.equal(setptsExpression(parts), "(T+0.333*clip(T-2,0,3))/TB");
  });
});

describe("planning the voice", () => {
  it("lines that fit: no slow-down, normal speed, own times", () => {
    const plan = planVoice(
      [
        { start: 1, seconds: 2 },
        { start: 5, seconds: 1 },
      ],
      10,
    );
    assert.deepEqual(plan.slowParts, []);
    assert.deepEqual(plan.placements, [
      { at: 1, speed: 1 },
      { at: 5, speed: 1 },
    ]);
    assert.equal(plan.outputDuration, 10);
  });

  it("a long line slows only its own part of the video; voice stays normal", () => {
    // 3 s slot (2.85 s after the gap), 3.5 s of speech -> video at ~81%.
    const plan = planVoice(
      [
        { start: 2, seconds: 3.5 },
        { start: 5, seconds: 1 },
      ],
      10,
    );
    assert.equal(plan.slowParts.length, 1);
    const part = plan.slowParts[0];
    assert.deepEqual([part.start, part.end], [2, 5]);
    assert.ok(part.speed > 0.8 && part.speed < 0.82);
    assert.equal(plan.placements[0].speed, 1, "voice at normal speed");
    // The next line starts after the slowed part, at its new (later) time.
    assert.ok(Math.abs(plan.placements[1].at - sourceToOutput(5, plan.slowParts)) < 0.001);
    assert.ok(plan.placements[1].at >= plan.placements[0].at + 3.5);
    assert.ok(plan.outputDuration > 10);
  });

  it("never slower than 60%; then the voice speeds up a little (max 1.15x)", () => {
    const plan = planVoice(
      [
        { start: 0, seconds: 10 },
        { start: 3, seconds: 1 },
      ],
      20,
    );
    assert.equal(plan.slowParts[0].speed, 0.6);
    assert.equal(plan.placements[0].speed, 1.15);
    // Still too long: the next line waits instead of overlapping.
    const firstEnd = plan.placements[0].at + 10 / 1.15;
    assert.ok(plan.placements[1].at >= firstEnd);
  });

  it("a voice too long for the end of the video: the video holds near its end", () => {
    // 2 s of video left, a 6 s voice: slowed to 60% (1.85 s -> 3.08 s) and
    // spoken 1.15x (5.22 s) is still 2.13 s too long.
    const plan = planVoice([{ start: 8, seconds: 6 }], 10);
    const hold = plan.slowParts.find((p) => p.endHold);
    assert.ok(hold, "an end hold");
    assert.equal(hold.pause, true);
    close(hold.start, 10 - END_HOLD_BEFORE);
    // The slowed part stops where the hold starts (no overlap).
    const slow = plan.slowParts.find((p) => !p.pause)!;
    close(slow.end, hold.start);
    // The voice ends before the (longer) video does.
    const voiceEnd = plan.placements[0].at + 6 / plan.placements[0].speed;
    assert.ok(voiceEnd <= plan.outputDuration, `${voiceEnd} <= ${plan.outputDuration}`);
  });

  it("no end hold when the voice fits", () => {
    const plan = planVoice([{ start: 8, seconds: 1.5 }], 10);
    assert.equal(plan.slowParts.length, 0);
    assert.equal(endHoldSeconds(1.5, 2), 0);
    // Fits after slowing: still no hold.
    assert.equal(endHoldSeconds(2.5, 2), 0);
    assert.ok(endHoldSeconds(6, 2) > 2);
  });
});

describe("commentary freezes", () => {
  it("a freeze adds its length at that moment (one frame held)", async () => {
    const { pausePart } = await import("./stretch.ts");
    const parts = [pausePart(4, 3)];
    close(sourceToOutput(3, parts), 3);
    close(sourceToOutput(4, parts), 4);
    close(sourceToOutput(4.04, parts), 7);
    close(outputDuration(12, parts), 14.96); // the held frame is part of the 3 s
  });
  it("the comment is spoken during its freeze; other lines move after it", () => {
    const plan = planVoice(
      [
        { start: 1, seconds: 2 },
        { start: 4, seconds: 3, freeze: 4 },
        { start: 4.1, seconds: 1 },
      ],
      12,
    );
    const pause = plan.slowParts.find((p) => p.pause)!;
    assert.ok(pause, "a pause part");
    assert.equal(plan.placements[1].at, 4, "comment starts when the video freezes");
    assert.equal(plan.placements[1].speed, 1, "3 s fits in a 4 s freeze");
    assert.ok(plan.placements[2].at >= 7, "next line after the freeze (ends at 7 s)");
    assert.ok(Math.abs(plan.outputDuration - 15.96) < 0.01);
  });
});

describe("commentary freezes inside an export range", () => {
  it("keep their pause mark (so their sound is silence)", () => {
    const parts = [pausePart(13.5, 4), { start: 17, end: 20, speed: 0.6 }];
    const inRange = partsInRange(parts, 0, 24.87);
    assert.equal(inRange[0].pause, true);
    assert.equal(inRange[1].pause, undefined);
  });
});

describe("subtitle times follow the voice", () => {
  it("a line that waits for a long line before it shows late too", () => {
    // Line 1 is too long even after slowing: line 2 (at 3 s) has to wait.
    const lines = [
      { start: 0, end: 3, seconds: 10 },
      { start: 3, end: 6, seconds: 1 },
    ];
    const plan = planVoice(lines, 20);
    const shown = shownTimes(lines, plan.placements, plan.slowParts);
    close(shown[1].start, plan.placements[1].at);
    assert.ok(shown[1].start > sourceToOutput(3, plan.slowParts) + 0.5);
    // Line 1 stays while its voice is heard, never into line 2.
    const voiceEnd = plan.placements[0].at + 10 / plan.placements[0].speed;
    assert.ok(Math.abs(shown[0].end - voiceEnd) < 0.001);
    assert.ok(shown[0].end <= shown[1].start);
  });

  it("a short voice keeps the subtitle until the line's own end", () => {
    const lines = [
      { start: 1, end: 4, seconds: 1 },
      { start: 5, end: 7, seconds: 1 },
    ];
    const plan = planVoice(lines, 10);
    const shown = shownTimes(lines, plan.placements, plan.slowParts);
    assert.deepEqual(shown, [
      { start: 1, end: 4 },
      { start: 5, end: 7 },
    ]);
  });
});
