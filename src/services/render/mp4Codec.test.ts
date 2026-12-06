// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { codecInMoov, findMoov } from "./mp4Codec.ts";

const text = (s: string) => Uint8Array.from(s, (c) => c.charCodeAt(0));
function box(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length);
  const n = out.length;
  out.set([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
  out.set(text(type), 4);
  out.set(body, 8);
  return out;
}
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

describe("which video format an MP4 uses", () => {
  it("H.264, H.265 or something else", () => {
    assert.equal(codecInMoov(text("....stsd....avc1....mp4a")), "h264");
    assert.equal(codecInMoov(text("....stsd....hvc1....")), "hevc");
    assert.equal(codecInMoov(text("....stsd....vp09....")), "other");
  });

  it("finds moov before or after the video data", async () => {
    const moov = box("moov", text("....avc1...."));
    for (const file of [
      join(box("ftyp", text("isom")), moov, box("mdat", new Uint8Array(100))),
      join(box("ftyp", text("isom")), box("mdat", new Uint8Array(100)), moov),
    ]) {
      const found = await findMoov((o, l) => file.slice(o, o + l), file.length);
      assert.ok(found);
      const bytes = file.slice(found.offset, found.offset + found.length);
      assert.equal(codecInMoov(bytes), "h264");
    }
  });

  it("no moov: null", async () => {
    const file = join(box("ftyp", text("isom")), box("mdat", new Uint8Array(10)));
    assert.equal(await findMoov((o, l) => file.slice(o, o + l), file.length), null);
  });
});
