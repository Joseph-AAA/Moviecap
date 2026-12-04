import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isFragmentedLayout, topLevelBoxes } from "./mp4Boxes.ts";

function box(type: string, size: number): Uint8Array {
  const b = new Uint8Array(size);
  new DataView(b.buffer).setUint32(0, size);
  for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
  return b;
}

function file(...parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const reader = (bytes: Uint8Array) => async (offset: number, length: number) =>
  bytes.slice(offset, offset + length);

describe("MP4 layout check", () => {
  it("a normal MP4 is not fragmented", async () => {
    const f = file(box("ftyp", 24), box("moov", 100), box("free", 8), box("mdat", 500));
    const types = await topLevelBoxes(reader(f), f.length);
    assert.deepEqual(types, ["ftyp", "moov", "free", "mdat"]);
    assert.equal(isFragmentedLayout(types), false);
  });

  it("a streaming (fragmented) MP4 is found", async () => {
    const f = file(
      box("ftyp", 36),
      box("moov", 1329),
      box("moof", 200),
      box("mdat", 4000),
      box("moof", 200),
      box("mdat", 4000),
      box("mfra", 60),
    );
    const types = await topLevelBoxes(reader(f), f.length);
    assert.equal(types[2], "moof");
    assert.equal(isFragmentedLayout(types), true);
  });

  it("64-bit box sizes and a last box of size 0 are read", async () => {
    const big = new Uint8Array(32);
    const v = new DataView(big.buffer);
    v.setUint32(0, 1);
    big.set([0x6d, 0x64, 0x61, 0x74], 4); // mdat
    v.setUint32(8, 0);
    v.setUint32(12, 32);
    const last = box("moof", 16);
    new DataView(last.buffer).setUint32(0, 0);
    const f = file(box("ftyp", 16), big, last);
    assert.deepEqual(await topLevelBoxes(reader(f), f.length), ["ftyp", "mdat", "moof"]);
  });

  it("stops on a file that is not an MP4", async () => {
    const f = new Uint8Array(100).fill(0xff);
    assert.deepEqual(await topLevelBoxes(reader(f), f.length), []);
  });
});
