// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { splitSecond } from "./subtitleStyle.ts";

describe("2nd subtitle split into the main line's parts", () => {
  it("one part: all of it", () => {
    assert.deepEqual(splitSecond("  He runs. ", 1), ["He runs."]);
  });

  it("splits at spaces into about equal halves", () => {
    assert.deepEqual(
      splitSecond("He runs into the dark forest and finds an old house.", 2),
      ["He runs into the dark forest", "and finds an old house."],
    );
  });

  it("every part gets at least one word, and no word is lost", () => {
    assert.deepEqual(splitSecond("one two three", 3), ["one", "two", "three"]);
    const text = "a b c d e f g h";
    const parts = splitSecond(text, 3);
    assert.equal(parts.length, 3);
    assert.equal(parts.join(" "), text);
  });

  it("no spaces to split at (or too few words): each part shows all of it", () => {
    assert.deepEqual(splitSecond("သူပြေးတယ်။", 2), ["သူပြေးတယ်။", "သူပြေးတယ်။"]);
    assert.deepEqual(splitSecond("two words", 3), [
      "two words",
      "two words",
      "two words",
    ]);
  });
});
