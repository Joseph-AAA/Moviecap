// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  groupLines,
  groupText,
  RequestPacer,
  splitAtPauses,
} from "./voiceBatch.ts";

const RATE = 24000;

/** Fake speech: tone for each [seconds] part, silence for each gap. */
function speech(parts: { talk: number; gap: number }[]): Int16Array {
  const total = parts.reduce((s, p) => s + p.talk + p.gap, 0);
  const out = new Int16Array(Math.round(total * RATE));
  let i = 0;
  for (const p of parts) {
    for (let k = 0; k < p.talk * RATE; k++, i++)
      out[i] = Math.round(8000 * Math.sin((2 * Math.PI * 220 * k) / RATE));
    i += Math.round(p.gap * RATE);
  }
  return out;
}

describe("grouping lines", () => {
  it("groups consecutive lines with the same voice, max 6 per group", () => {
    const lines = [
      ...Array.from({ length: 8 }, (_, i) => ({
        id: `a${i}`,
        text: "က".repeat(20),
        voice: "Charon",
      })),
      { id: "w", text: "ခ".repeat(20), voice: "Aoede" },
      { id: "m", text: "ဂ".repeat(20), voice: "Charon" },
    ];
    const groups = groupLines(lines);
    assert.deepEqual(
      groups.map((g) => g.length),
      [6, 2, 1, 1],
    );
    assert.ok(groups.every((g) => g.every((l) => l.voice === g[0].voice)));
  });
  it("keeps groups short enough to read well", () => {
    const long = Array.from({ length: 4 }, (_, i) => ({
      id: `${i}`,
      text: "က".repeat(150),
      voice: "Charon",
    }));
    assert.deepEqual(
      groupLines(long).map((g) => g.length),
      [2, 2],
    );
    assert.equal(groupText([" a ", "b"]), "a\n\nb");
  });
});

describe("cutting a group at the pauses", () => {
  it("cuts at the pauses between lines, not at short pauses inside a line", () => {
    // Line 1: 1.2 s, a comma pause (0.15 s), 0.8 s; line 2: 1.5 s; line 3: 1.0 s.
    const samples = speech([
      { talk: 1.2, gap: 0.15 },
      { talk: 0.8, gap: 0.6 },
      { talk: 1.5, gap: 0.6 },
      { talk: 1.0, gap: 0 },
    ]);
    const pieces = splitAtPauses(samples, RATE, 3, [20, 15, 10]);
    assert.ok(pieces, "split found");
    const seconds = pieces!.map(([a, b]) => (b - a) / RATE);
    assert.ok(Math.abs(seconds[0] - 2.45) < 0.15, `line 1 ${seconds[0]}`);
    assert.ok(Math.abs(seconds[1] - 2.1) < 0.15, `line 2 ${seconds[1]}`);
    assert.equal(pieces![2][1], samples.length);
  });
  it("a short pause between lines wins over a longer pause inside a line", () => {
    // As heard on the phone: line 1 (52 letters) 2.9 s, a 0.2 s pause, then
    // line 2 (91 letters) with a 0.35 s pause inside it.
    const samples = speech([
      { talk: 2.9, gap: 0.2 },
      { talk: 1.5, gap: 0.35 },
      { talk: 3.4, gap: 0 },
    ]);
    const pieces = splitAtPauses(samples, RATE, 2, [52, 91]);
    assert.ok(pieces, "split found");
    const first = (pieces![0][1] - pieces![0][0]) / RATE;
    assert.ok(Math.abs(first - 3.0) < 0.15, `line 1 ${first}`);
  });
  it("gives up (one by one instead) when the pauses don't fit the lines", () => {
    // 3 lines but only one clear pause.
    const samples = speech([
      { talk: 2.0, gap: 0.6 },
      { talk: 2.0, gap: 0 },
    ]);
    assert.equal(splitAtPauses(samples, RATE, 3, [10, 10, 10]), null);
    // Pause in the wrong place: a 2-word line would get 90% of the audio.
    const odd = speech([
      { talk: 4.0, gap: 0.6 },
      { talk: 0.4, gap: 0 },
    ]);
    assert.equal(splitAtPauses(odd, RATE, 2, [5, 50]), null);
  });
});

describe("pacing requests", () => {
  it("spaces request starts and slows down after 'too many requests'", () => {
    const pacer = new RequestPacer(3000);
    assert.equal(pacer.reserve(0), 0);
    assert.equal(pacer.reserve(0), 3000);
    assert.equal(pacer.reserve(10000), 0);
    pacer.slowDown();
    assert.equal(pacer.interval, 4500);
    for (let i = 0; i < 10; i++) pacer.slowDown();
    assert.equal(pacer.interval, 15000, "never slower than 15 s");
  });
});
