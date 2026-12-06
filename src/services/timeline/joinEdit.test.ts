// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { EditConfig, ImageLayer, TextLayer, VideoLayer } from "../../types/edit.ts";
import { createEmptyEditConfig } from "./editTimeline.ts";
import { joinClipAtEnd } from "./joinEdit.ts";

const NOW = new Date("2026-12-07T00:00:00Z");
const text = (id: string, start: number, end: number) =>
  ({ id, start, end }) as unknown as TextLayer;
const image = (id: string, start: number, end: number) =>
  ({ id, start, end }) as unknown as ImageLayer;
const video = (id: string, start: number, end: number) =>
  ({ id, start, end }) as unknown as VideoLayer;

function edit(): EditConfig {
  const c = createEmptyEditConfig("file:///p/original.mp4", 30, NOW);
  return {
    ...c,
    custom: {
      ...c.custom,
      texts: [text("title", 0, 30), text("early", 2, 8)],
      images: [image("logo", 0, 29.98)],
      videos: [video("clip", 10, 15), video("pip", 0, 30)],
    },
    dub: {
      sourceLanguage: "English",
      segments: [{ id: "l1", start: 5, end: 7, original: "hi", text: "မင်္ဂလာပါ" }],
      model: "m",
      generatedAt: "x",
    },
  };
}

const JOIN = { uri: "file:///p/original.j1.mp4", duration: 35, layerId: "clip", partId: "part-j1" };

describe("➕ join a clip to the end of the main video (edit)", () => {
  it("new main file and length; the joined layer is gone", () => {
    const out = joinClipAtEnd(edit(), JOIN);
    assert.equal(out.sourceUri, "file:///p/original.j1.mp4");
    assert.equal(out.sourceDuration, 35);
    assert.deepEqual(out.custom.videos!.map((v) => v.id), ["pip"]);
  });

  it("the clip is a split part at the end", () => {
    const out = joinClipAtEnd(edit(), JOIN);
    assert.deepEqual(
      out.parts!.map((p) => [p.start, p.end]),
      [
        [0, 30],
        [30, 35],
      ],
    );
    // Existing parts are kept as they are.
    const split = { ...edit(), parts: [{ id: "a", start: 0, end: 12, mirror: true }, { id: "b", start: 12, end: 30 }] };
    const out2 = joinClipAtEnd(split, JOIN);
    assert.deepEqual(out2.parts!.map((p) => p.id), ["a", "b", "part-j1"]);
    assert.equal(out2.parts![0].mirror, true);
  });

  it("text and logos lasting until the end now last until the new end; others stay", () => {
    const out = joinClipAtEnd(edit(), JOIN);
    assert.deepEqual(out.custom.texts!.map((t) => [t.id, t.end]), [["title", 35], ["early", 8]]);
    assert.equal(out.custom.images![0].end, 35);
    assert.equal(out.custom.videos![0].end, 35);
  });

  it("subtitles keep their times (nothing moves)", () => {
    const out = joinClipAtEnd(edit(), JOIN);
    assert.deepEqual(out.dub, edit().dub);
  });
});
