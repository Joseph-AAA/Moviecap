// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  outputDuration,
  outputToSource,
  partsInRange,
  planVoice,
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
});
