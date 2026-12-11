// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { EditConfig } from "../../types/edit.ts";
import { pickSameVideo } from "./sameVideo.ts";

const config = (
  mode: "dialogue" | "recap" | undefined,
  updatedAt: string,
  lines = 2,
) =>
  ({
    updatedAt,
    dub: {
      sourceLanguage: "English",
      mode,
      model: "m",
      generatedAt: updatedAt,
      segments: Array.from({ length: lines }, (_, i) => ({
        id: `s${i}`,
        start: i,
        end: i + 1,
        original: "",
        text: "စာ",
      })),
    },
  }) as unknown as EditConfig;

const target = { id: "new", duration: 25, fileSize: 13_010_000 };
const same = { duration: 25, fileSize: 13_010_000 };

describe("same video again: reuse its translation", () => {
  it("picks the latest project with the same file and translated lines", () => {
    const pick = pickSameVideo(
      target,
      [
        { id: "old1", ...same, config: config(undefined, "2026-11-01") },
        { id: "old2", ...same, config: config("dialogue", "2026-11-20") },
        {
          id: "other",
          duration: 25,
          fileSize: 9_000_000,
          config: config("dialogue", "2026-12-01"),
        },
      ],
      "dialogue",
    );
    assert.equal(pick?.id, "old2");
  });

  it("a different video, no lines, the other kind or itself: none", () => {
    const none = (c: Parameters<typeof pickSameVideo>[1][number]) =>
      assert.equal(pickSameVideo(target, [c], "dialogue"), null);
    none({
      id: "a",
      duration: 40,
      fileSize: 13_010_000,
      config: config("dialogue", "x"),
    });
    none({ id: "b", ...same, config: config("dialogue", "x", 0) });
    none({ id: "c", ...same, config: config("recap", "x") });
    none({ id: "new", ...same, config: config("dialogue", "x") });
    none({ id: "d", ...same, config: null });
  });

  it("never uses an English story again (only Burmese lines)", () => {
    const english = config("recap", "2026-12-11");
    english.dub!.storyLanguage = "english";
    assert.equal(
      pickSameVideo(target, [{ id: "en", ...same, config: english }], "recap"),
      null,
    );
  });
});
