// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  fillWithClips,
  planCutVoice,
  sameCut,
  type CutLine,
} from "./cutPlan.ts";
import { sourceToStrip, stripMap, stripToSource } from "./parts.ts";
import {
  clipTime,
  CUT_SPEED,
  cutRanges,
  freezeZoomFilter,
  heldTime,
  outputDuration,
  outputToSource,
  pausePart,
  playedSeconds,
  playedToSource,
  sourceToOutput,
  timeAfter,
  type SlowPart,
} from "./stretch.ts";

const near = (a: number, b: number, by = 0.06) =>
  assert.ok(Math.abs(a - b) <= by, `${a} ≈ ${b}`);

/** Parts in order, never overlapping, inside the video. */
function checkParts(parts: SlowPart[], duration: number) {
  let last = 0;
  for (const p of parts) {
    assert.ok(p.start >= last - 0.002, `${p.start} after ${last}`);
    assert.ok(p.end > p.start);
    last = p.end;
  }
  assert.ok(last <= duration + 0.002);
}
/** Voices never overlap and all end before the video does. */
function checkVoices(plan: ReturnType<typeof planCutVoice>, lines: CutLine[]) {
  let free = 0;
  plan.placements.forEach((p, i) => {
    assert.ok(p.at >= free - 0.001, `line ${i} starts after the one before`);
    free = p.at + lines[i].seconds / p.speed;
  });
  assert.ok(free <= plan.outputDuration + 0.01, "the last voice is not cut");
}

describe("cut stretches: time mapping", () => {
  const parts: SlowPart[] = [
    { start: 2, end: 5, speed: 1000000, cut: true },
    { start: 6, end: 8, speed: 0.5 },
  ];
  it("a cut takes no time", () => {
    assert.equal(sourceToOutput(2, parts), 2);
    assert.equal(sourceToOutput(4, parts), 2);
    assert.equal(sourceToOutput(5, parts), 2);
    assert.equal(sourceToOutput(8, parts), 7);
    assert.equal(outputDuration(10, parts), 9);
    assert.deepEqual(cutRanges(parts), [{ start: 2, end: 5 }]);
  });
  it("maps back to kept video", () => {
    for (const t of [0, 1.5, 5.5, 7, 9])
      near(outputToSource(sourceToOutput(t, parts), parts), t, 1e-6);
  });
  it("survives saving as JSON", () => {
    const saved = JSON.parse(JSON.stringify(parts)) as SlowPart[];
    assert.equal(outputDuration(10, saved), 9);
  });
  it("music plays on over a cut; without cuts nothing changes", () => {
    assert.equal(clipTime(parts, 0, 10), 9);
    assert.equal(clipTime([{ start: 6, end: 8, speed: 0.5 }], 0, 10), 10);
    assert.equal(clipTime(undefined, 3, 10), 7);
  });
});

describe("cut to voice: smart and speech only", () => {
  // Like the dent-repair video: 12 s of work without a word.
  const lines: CutLine[] = [
    { start: 1, end: 3, seconds: 1.5 },
    { start: 4, end: 6, seconds: 1.5 },
    { start: 18, end: 20, seconds: 1.5 },
  ];
  it("speech only: just the voices stay", () => {
    const plan = planCutVoice(lines, 30, { mode: "speech" });
    checkParts(plan.slowParts, 30);
    checkVoices(plan, lines);
    near(plan.outputDuration, 3 * (1.5 + 0.45));
  });
  it("smart: the long scenes without speech stay, short gaps go", () => {
    const plan = planCutVoice(lines, 30, { mode: "smart" });
    checkParts(plan.slowParts, 30);
    checkVoices(plan, lines);
    // 6-18 (12 s) and 20-30 (10 s) are kept; 0-1 and the short gaps are not.
    // (Two leftovers of 0.05 s are too short to cut.)
    near(plan.outputDuration, 3 * 1.95 + 12 + 10, 0.15);
    const cut = (t: number) =>
      cutRanges(plan.slowParts).some((r) => t >= r.start && t < r.end);
    assert.ok(cut(0.5));
    assert.ok(cut(3.5));
    assert.ok(!cut(10));
    assert.ok(!cut(25));
  });
  it("a voice too long for its scene: slowed, then a little faster, then held", () => {
    const tight: CutLine[] = [
      { start: 0, end: 2, seconds: 5 },
      { start: 2, end: 4, seconds: 1 },
    ];
    const plan = planCutVoice(tight, 4, { mode: "speech" });
    checkParts(plan.slowParts, 4);
    checkVoices(plan, tight);
    assert.equal(plan.slowParts[0].speed, 0.6);
    assert.equal(plan.placements[0].speed, 1.15);
    assert.ok(plan.slowParts.some((p) => p.pause));
  });
});

describe("cut to voice: short clips", () => {
  const shown = (kept: ReturnType<typeof fillWithClips>) =>
    kept.reduce((n, k) => n + (k.end - k.start) / k.speed + (k.hold ?? 0), 0);
  const used = (kept: ReturnType<typeof fillWithClips>) =>
    kept.reduce((n, k) => n + k.end - k.start, 0);

  it("2 s: one clip at normal speed", () => {
    assert.deepEqual(fillWithClips(10, 20, 20, 2, 2), [
      { start: 10, end: 12, speed: 1 },
    ]);
  });
  it("4 s: 2 s of video slowed, then a freeze", () => {
    const kept = fillWithClips(10, 20, 20, 4, 2);
    assert.equal(kept.length, 1);
    near(used(kept), 2);
    near(kept[0].speed, 0.7);
    near(kept[0].hold ?? 0, 1.14);
    near(shown(kept), 4);
  });
  it("6 s: two clips from different places of the scene", () => {
    const kept = fillWithClips(10, 20, 20, 6, 2);
    assert.equal(kept.length, 2);
    near(used(kept), 4);
    assert.ok(kept[1].start >= 14);
    near(shown(kept), 6);
  });
  it("8 s: two clips and a longer freeze", () => {
    const kept = fillWithClips(10, 20, 20, 8, 2);
    assert.equal(kept.length, 2);
    near(shown(kept), 8);
  });
  it("never more of the video than is there, always as long as the voice", () => {
    for (const room of [0.1, 0.5, 1, 2, 3.3, 5, 12])
      for (const time of [0.6, 1.5, 2.4, 3, 4.9, 5.2, 7, 11, 20])
        for (const clip of [2, 3, 4]) {
          const kept = fillWithClips(5, 5 + room, 5 + room, time, clip);
          near(shown(kept), time, 0.06);
          assert.ok(kept[kept.length - 1].end <= 5 + room + 0.001);
          for (const k of kept) assert.ok(k.speed >= 0.599, `${k.speed}`);
        }
  });
  it("a whole recap: in order, no overlaps, little of the original used", () => {
    const lines: CutLine[] = Array.from({ length: 30 }, (_, i) => ({
      start: i * 20,
      end: i * 20 + 20,
      seconds: 3.55,
    }));
    const plan = planCutVoice(lines, 600, { mode: "clips", clip: 2 });
    checkParts(plan.slowParts, 600);
    checkVoices(plan, lines);
    near(plan.outputDuration, 120, 1);
    const cut = cutRanges(plan.slowParts).reduce(
      (n, r) => n + r.end - r.start,
      0,
    );
    near(600 - cut, 60, 1);
  });
  it("a commentary holds one picture while it is spoken", () => {
    const lines: CutLine[] = [
      { start: 2, end: 6, seconds: 3 },
      { start: 6, end: 6.04, seconds: 4, freeze: 3 },
      { start: 8, end: 12, seconds: 3 },
    ];
    for (const mode of ["smart", "speech", "clips"] as const) {
      const plan = planCutVoice(lines, 15, { mode });
      checkParts(plan.slowParts, 15);
      checkVoices(plan, lines);
      const hold = plan.slowParts.find((p) => p.pause && p.start === 6);
      assert.ok(hold);
      near((hold.end - hold.start) / hold.speed, 4.45);
    }
  });
});

describe("cut to voice: odd input", () => {
  it("any lines: valid parts, voices in order and never cut off", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let round = 0; round < 300; round++) {
      const duration = 5 + random() * 100;
      const count = 1 + Math.floor(random() * 12);
      const lines: CutLine[] = Array.from({ length: count }, () => {
        const start = random() * duration;
        return {
          start,
          end: start + random() * 6,
          seconds: 0.3 + random() * 8,
          freeze: random() < 0.15 ? 3 : undefined,
        };
      }).sort((a, b) => a.start - b.start);
      for (const mode of ["smart", "speech", "clips"] as const) {
        const plan = planCutVoice(lines, duration, { mode, clip: 2 });
        checkParts(plan.slowParts, duration);
        checkVoices(plan, lines);
      }
    }
  });
  it("no lines: the whole video", () => {
    assert.deepEqual(planCutVoice([], 10, { mode: "speech" }).slowParts, []);
  });
  it("compares settings", () => {
    assert.ok(sameCut(null, undefined));
    assert.ok(sameCut({ mode: "clips" }, { mode: "clips", clip: 2 }));
    assert.ok(!sameCut({ mode: "clips", clip: 3 }, { mode: "clips", clip: 2 }));
    assert.ok(!sameCut({ mode: "smart" }, null));
  });
});

describe("subtitles during a freeze", () => {
  it("every half of every line is shown at some moment of the preview", () => {
    const lines: CutLine[] = [
      { start: 0, end: 5, seconds: 4 },
      { start: 5, end: 5.04, seconds: 4, freeze: 3 }, // a comment
      { start: 9, end: 9.3, seconds: 5 }, // almost no video
      { start: 9.5, end: 16, seconds: 6.5 },
    ];
    for (const mode of ["smart", "speech", "clips"] as const) {
      const {
        slowParts,
        spoken,
        outputDuration: total,
      } = planCutVoice(lines, 20, { mode, clip: 2 });
      // The times the preview goes through: the video's own, and the
      // freeze's while the picture stands still.
      const seen: number[] = [];
      for (let o = 0; o < total; o += 0.1) {
        const t = outputToSource(o, slowParts);
        const p = slowParts.find((x) => x.pause && t >= x.start && t < x.end);
        seen.push(p ? heldTime(p, o - sourceToOutput(p.start, slowParts)) : t);
      }
      for (const s of spoken) {
        const middle = (s.start + s.end) / 2;
        for (const [a, b] of [
          [s.start, middle],
          [middle, s.end],
        ]) {
          const from = outputToSource(a, slowParts);
          const to = outputToSource(b, slowParts);
          assert.ok(
            seen.some((t) => t >= from && t < to),
            `${mode}: ${from}-${to}`,
          );
        }
      }
    }
  });
});

describe("freeze zoom", () => {
  it("one filter for all freezes; none without freezes", () => {
    assert.equal(
      freezeZoomFilter([{ start: 1, end: 2, speed: 0.7 }], 720, 1280),
      null,
    );
    const filter = freezeZoomFilter(
      [
        { start: 1, end: 1.04, speed: 0.02, pause: true },
        { start: 5, end: 5.04, speed: 0.02, pause: true },
      ],
      720,
      1280,
    );
    assert.ok(filter);
    assert.equal(filter.match(/scale=/g)?.length, 1);
    assert.match(filter, /between\(t,1,3\)/);
  });
});

describe("the progress bar of a cut video", () => {
  const parts = [
    { start: 5, end: 10, speed: CUT_SPEED, cut: true },
    pausePart(12, 4),
  ];
  it("goes on during a freeze and doesn't jump at a cut", () => {
    const at = playedSeconds(12, parts, []);
    assert.ok(Math.abs(at - 7) < 0.001);
    assert.ok(Math.abs(playedSeconds(12.02, parts, []) - 9) < 0.001);
    assert.equal(playedSeconds(5, parts, []), playedSeconds(10, parts, []));
  });
  it("a place on the bar leads back to the same place", () => {
    for (const spans of [
      [],
      [
        { from: 1, to: 4 },
        { from: 11, to: 20 },
      ],
    ]) {
      const total = playedSeconds(20, parts, spans);
      for (let s = 0; s <= total; s += 0.37) {
        const back = playedSeconds(
          playedToSource(s, parts, spans),
          parts,
          spans,
        );
        assert.ok(Math.abs(back - s) < 0.001, `${s} -> ${back}`);
      }
    }
  });
  it("is the same on the trim strip, also with a deleted part", () => {
    const list = [
      { id: "a", start: 0, end: 11 },
      { id: "b", start: 11, end: 15, deleted: true },
      { id: "c", start: 15, end: 20 },
    ];
    const map = stripMap(list, 20, parts);
    near(map.total, 11, 0.001); // 11 s - 5 s cut + 5 s
    near(sourceToStrip(map, 17), 8, 0.001);
    near(stripToSource(map, 8), 17, 0.001);
    assert.equal(stripToSource(map, map.total), 20);
    const whole = stripMap([], 20, parts);
    // The white ball moves on steadily through the freeze.
    near(sourceToStrip(whole, 12.02) - sourceToStrip(whole, 12), 2, 0.001);
  });
});

describe("subtitles shown a little early in the preview", () => {
  it("every line is on screen the whole time it is spoken", () => {
    const lines: CutLine[] = Array.from({ length: 12 }, (_, i) => ({
      start: i * 4,
      end: i * 4 + 4,
      seconds: 2 + (i % 5),
      ...(i % 5 === 3 ? { freeze: 4 } : {}),
    }));
    for (const settings of [
      { mode: "smart" },
      { mode: "speech" },
      { mode: "clips", clip: 2 },
    ] as const) {
      const plan = planCutVoice(lines, 48, settings);
      const cues = plan.spoken.map((s) => ({
        start: outputToSource(s.start, plan.slowParts),
        end: outputToSource(s.end, plan.slowParts),
      }));
      plan.spoken.forEach((s, i) => {
        for (let t = s.start + 0.05; t < s.end - 0.25; t += 0.1) {
          const shown = timeAfter(
            outputToSource(t, plan.slowParts),
            0.2,
            plan.slowParts,
          );
          assert.ok(
            shown >= cues[i].start && shown < cues[i].end,
            `${settings.mode} line ${i} at ${t.toFixed(2)}`,
          );
        }
      });
    }
  });
});

describe("scenes with only a logo are never shown", () => {
  const lines: CutLine[] = Array.from({ length: 10 }, (_, i) => ({
    start: i * 5,
    end: i * 5 + 5,
    seconds: 1.5 + (i % 4) * 1.5,
    ...(i % 5 === 3 ? { freeze: 4 } : {}),
  }));
  const modes = [
    { mode: "smart" },
    { mode: "speech" },
    { mode: "clips", clip: 2 },
  ] as const;

  it("start, middle, end, and where a line or a commentary begins", () => {
    const skips = [
      [{ start: 0, end: 3 }],
      [{ start: 21, end: 24 }],
      [{ start: 15, end: 17 }],
      [{ start: 14.98, end: 17 }],
      [{ start: 47, end: 50 }],
      [{ start: 44, end: 50 }],
      [
        { start: 0, end: 2 },
        { start: 11, end: 12 },
        { start: 46, end: 50 },
      ],
    ];
    for (const settings of modes)
      for (const skip of skips) {
        const name = `${settings.mode} ${JSON.stringify(skip)}`;
        const plan = planCutVoice(lines, 50, settings, skip);
        checkParts(plan.slowParts, 50);
        const cuts = cutRanges(plan.slowParts);
        for (const r of skip)
          assert.ok(
            cuts.some(
              (c) => c.start <= r.start + 0.11 && c.end >= r.end - 0.11,
            ),
            name,
          );
        // Voices never overlap and all fit in the video.
        plan.placements.forEach((p, i) => {
          const end = p.at + lines[i].seconds / p.speed;
          assert.ok(end <= plan.outputDuration + 0.15, `${name} line ${i}`);
          const next = plan.placements[i + 1];
          if (next) assert.ok(next.at >= end, `${name} line ${i}`);
        });
      }
  });

  it("nothing to skip changes nothing", () => {
    for (const settings of modes)
      assert.deepEqual(
        planCutVoice(lines, 50, settings, []),
        planCutVoice(lines, 50, settings),
      );
  });
});
