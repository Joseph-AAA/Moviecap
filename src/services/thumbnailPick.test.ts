// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { looksBlank, thumbnailTimes } from "./thumbnailPick.ts";

describe("thumbnailTimes", () => {
  it("tries 1 s, 3 s, then the middle of the video (in seconds)", () => {
    assert.deepEqual(thumbnailTimes(19.43), [1, 3, 9.7]);
  });

  it("never asks for a time past the end (that gave the black last frame)", () => {
    for (const t of thumbnailTimes(19.43)) assert.ok(t < 19.43);
  });

  it("keeps only times inside a short video", () => {
    assert.deepEqual(thumbnailTimes(2), [1]);
    assert.deepEqual(thumbnailTimes(0.5), [0.3]);
  });

  it("tries 1 s and 3 s when the length is unknown", () => {
    assert.deepEqual(thumbnailTimes(0), [1, 3]);
  });
});

describe("looksBlank", () => {
  it("flags the 2.4 KB all-black thumbnails seen on the phone", () => {
    assert.equal(looksBlank(2446), true);
  });

  it("keeps a dark but real scene (7 KB) and normal pictures", () => {
    assert.equal(looksBlank(6992), false);
    assert.equal(looksBlank(45621), false);
  });
});
