// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createEmptyEditConfig } from "./editTimeline.ts";
import { addText, textsOf } from "./layers.ts";
import {
  applyMyDefaults,
  EMPTY_DEFAULTS,
  placeTiming,
  timingOf,
} from "./myDefaults.ts";

describe("my defaults: timing on videos of any length", () => {
  it("a logo for the whole video stays whole", () => {
    assert.deepEqual(timingOf(0, 60, 60), { anchor: "whole" });
    assert.deepEqual(placeTiming({ anchor: "whole" }, 240), {
      start: 0,
      end: 240,
    });
  });
  it("a title at the start keeps its start and length", () => {
    const t = timingOf(0.2, 3.2, 60);
    assert.deepEqual(t, { anchor: "start", start: 0.2, length: 3 });
    assert.deepEqual(placeTiming(t, 200), { start: 0.2, end: 3.2 });
  });
  it("an outro at the end stays at the end", () => {
    const t = timingOf(55, 60, 60);
    assert.deepEqual(t, { anchor: "end", fromEnd: 0, length: 5 });
    assert.deepEqual(placeTiming(t, 180), { start: 175, end: 180 });
  });
  it("never goes past a shorter video", () => {
    const placed = placeTiming({ anchor: "start", start: 10, length: 5 }, 8);
    assert.ok(placed.end <= 8 && placed.start < placed.end);
  });
});

describe("my defaults: added to a new video", () => {
  it("adds the saved text, image (with its copied file) and frame", () => {
    const source = addText(
      createEmptyEditConfig("file:///a.mp4", 60),
      0,
    ).config;
    const savedText = { ...textsOf(source)[0], text: "M-Recap" };
    const { id: _id, number: _n, start: _s, end: _e, ...text } = savedText;
    const config = applyMyDefaults(
      createEmptyEditConfig("file:///new.mp4", 120),
      {
        ...EMPTY_DEFAULTS,
        texts: [
          {
            ...text,
            key: "t1",
            timing: { anchor: "start", start: 0, length: 3 },
          },
        ],
        images: [
          {
            key: "logo",
            timing: { anchor: "whole" },
            x: 0.7,
            y: 0.05,
            width: 0.25,
            aspect: 1,
            uri: "old",
            opacity: 0.8,
          },
          {
            key: "missing",
            timing: { anchor: "whole" },
            x: 0,
            y: 0,
            width: 0.2,
            aspect: 1,
            uri: "old",
            opacity: 1,
          },
        ],
        frame: { style: "neon", thickness: 20, insetX: 0, insetY: 0 },
      },
      (key) => (key === "logo" ? "file:///project/layers/logo.png" : null),
    );
    assert.equal(config.custom.texts?.[0].text, "M-Recap");
    assert.deepEqual(
      [config.custom.texts?.[0].start, config.custom.texts?.[0].end],
      [0, 3],
    );
    assert.equal(
      config.custom.images?.length,
      1,
      "an item whose file is gone is left out",
    );
    assert.equal(
      config.custom.images?.[0].uri,
      "file:///project/layers/logo.png",
    );
    assert.deepEqual(
      [config.custom.images?.[0].start, config.custom.images?.[0].end],
      [0, 120],
    );
    assert.equal(config.frame?.thickness, 20);
  });
});
