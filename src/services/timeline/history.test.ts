// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { EditConfig } from "@/types/edit";
import { createEmptyEditConfig } from "./editTimeline.ts";
import {
  emptyHistory,
  MAX_UNDO_STEPS,
  recordChange,
  redo,
  undo,
} from "./history.ts";
import { toggleMirrorAt } from "./parts.ts";

const base = () => createEmptyEditConfig("file:///v.mp4", 20);
const withSpeed = (c: EditConfig, speed: number): EditConfig => ({
  ...c,
  speed,
});

describe("Undo / Redo", () => {
  it("undoes and redoes a change", () => {
    const a = base();
    const b = toggleMirrorAt(a, 1);
    let h = recordChange(emptyHistory(), a, b, 1000);
    const u = undo(h, b)!;
    assert.deepEqual(u.config.parts ?? null, a.parts ?? null);
    h = u.history;
    const r = redo(h, u.config)!;
    assert.equal(r.config.parts?.[0].mirror, true);
    assert.equal(undo(emptyHistory(), a), null);
    assert.equal(redo(emptyHistory(), a), null);
  });

  it("ignores changes that change nothing, and AI Dub-only changes", () => {
    const a = base();
    let h = recordChange(emptyHistory(), a, { ...a, updatedAt: "x" }, 1000);
    h = recordChange(h, a, { ...a, aiDubEnabled: false }, 2000);
    assert.equal(h.past.length, 0);
  });

  it("joins quick changes into one step, and a new change clears redo", () => {
    const a = base();
    const b = withSpeed(a, 1.5);
    const c = withSpeed(b, 2);
    let h = recordChange(emptyHistory(), a, b, 1000);
    h = recordChange(h, b, c, 1100); // 0.1 s later: same step
    assert.equal(h.past.length, 1);
    h = undo(h, c)!.history;
    assert.equal(h.future.length, 1);
    h = recordChange(h, a, b, 5000);
    assert.equal(h.future.length, 0);
  });

  it("keeps the current AI Dub when undoing", () => {
    const a = base();
    const b = withSpeed(a, 1.5);
    const h = recordChange(emptyHistory(), a, b, 1000);
    const nowWithDub = { ...b, aiDubEnabled: false };
    const u = undo(h, nowWithDub)!;
    assert.equal(u.config.speed, a.speed);
    assert.equal(u.config.aiDubEnabled, false);
  });

  it(`remembers at most ${MAX_UNDO_STEPS} steps`, () => {
    let h = emptyHistory();
    let c = base();
    for (let i = 1; i <= 40; i++) {
      const next = withSpeed(c, 1 + i / 100);
      h = recordChange(h, c, next, i * 1000);
      c = next;
    }
    assert.equal(h.past.length, MAX_UNDO_STEPS);
  });
});
