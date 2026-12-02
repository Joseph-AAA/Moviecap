// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createEmptyEditConfig } from "./editTimeline.ts";
import { defaultBackground } from "./background.ts";
import { addText, textsOf } from "./layers.ts";
import {
  applyMyDefaults,
  EMPTY_DEFAULTS,
  placeTiming,
  saveableBackground,
  onePerKind,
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

describe("my defaults: one of each kind", () => {
  it("keeps only the newest image and music; old files are dropped", () => {
    const image = (uri: string) => ({
      key: uri,
      uri,
      timing: { anchor: "whole" as const },
      x: 0,
      y: 0,
      width: 0.2,
      aspect: 1,
      opacity: 1,
    });
    const music = (uri: string, volume: number) =>
      ({ key: uri, uri, volume, timing: { anchor: "whole" } }) as never;
    const { defaults, dropped } = onePerKind({
      ...EMPTY_DEFAULTS,
      images: [image("logo1"), image("logo2")],
      audios: [
        music("m1", 1),
        music("m2", 0.5),
        music("m3", 0.3),
        music("m4", 0.2),
        music("m5", 0.25),
      ],
    });
    assert.deepEqual(
      defaults.images.map((i) => i.uri),
      ["logo2"],
    );
    assert.deepEqual(
      defaults.audios.map((a: { uri: string }) => a.uri),
      ["m5"],
    );
    assert.deepEqual(dropped, ["logo1", "m1", "m2", "m3", "m4"]);
  });
  it("a new video gets one of each", () => {
    const { defaults } = onePerKind({
      ...EMPTY_DEFAULTS,
      audios: [
        { key: "a", uri: "a", volume: 0.2, timing: { anchor: "whole" } },
        { key: "b", uri: "b", volume: 0.25, timing: { anchor: "whole" } },
      ] as never,
    });
    const config = applyMyDefaults(
      createEmptyEditConfig("file:///new.mp4", 30),
      defaults,
      (key) => `file:///${key}.mp3`,
    );
    assert.equal(config.custom.audios?.length, 1);
    assert.equal(config.custom.audios?.[0].volume, 0.25);
  });
});

describe("my defaults: background", () => {
  const base = createEmptyEditConfig("file:///v.mp4", 30, new Date(0));

  it("your own background video: its copy is used, shown for the whole new video", () => {
    const bg = {
      ...defaultBackground(12),
      videoBox: { x: 0, y: 0.2, width: 1, height: 0.6 },
      source: {
        kind: "video" as const,
        uri: "file:///project/bg.mp4",
        name: "rain",
        fileDuration: 60,
        offset: 5,
        offsetEnd: 20,
        start: 2,
        end: 10,
      },
    };
    const saved = saveableBackground(
      bg,
      "background-1",
      "file:///defaults/bg.mp4",
    );
    assert.equal(saved.source?.uri, "file:///defaults/bg.mp4");
    const out = applyMyDefaults(
      base,
      { ...EMPTY_DEFAULTS, background: saved },
      (key) => (key === "background-1" ? "file:///new/bg.mp4" : null),
    );
    assert.deepEqual(out.background?.videoBox, bg.videoBox);
    assert.equal(out.background?.source?.uri, "file:///new/bg.mp4");
    assert.equal(out.background?.source?.offset, 5);
    assert.equal(out.background?.source?.offsetEnd, 20);
    assert.equal(out.background?.source?.start, 0);
    assert.equal(out.background?.source?.end, 30);
  });

  it("a missing file keeps the built-in background; 'off' and black carry over", () => {
    const own = saveableBackground(
      {
        ...defaultBackground(12),
        source: {
          kind: "image",
          uri: "file:///a.png",
          name: "a",
          fileDuration: 0,
          offset: 0,
          start: 0,
          end: 12,
        },
      },
      "bg-key",
    );
    const withDefault = { ...base, background: defaultBackground(30) };
    const kept = applyMyDefaults(
      withDefault,
      { ...EMPTY_DEFAULTS, background: own },
      () => null,
    );
    assert.equal(kept.background?.source?.kind, "default");

    const off = saveableBackground({
      ...defaultBackground(12),
      enabled: false,
    });
    assert.equal(
      applyMyDefaults(
        withDefault,
        { ...EMPTY_DEFAULTS, background: off },
        () => null,
      ).background?.enabled,
      false,
    );
    const black = saveableBackground({
      ...defaultBackground(12),
      source: null,
    });
    assert.equal(
      applyMyDefaults(
        withDefault,
        { ...EMPTY_DEFAULTS, background: black },
        () => null,
      ).background?.source,
      null,
    );
  });
});
