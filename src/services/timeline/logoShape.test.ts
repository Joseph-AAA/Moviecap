import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  borderPixels,
  cropLayout,
  panCrop,
  buildLogoFilter,
  hasLogoStyle,
  logoAspect,
} from "./logoShape.ts";

const base = {
  id: "pl0",
  inputLabel: "3:v",
  outputLabel: "lay0",
  width: 270,
  aspect: 0.5,
};

describe("🖼 logo shape and border", () => {
  it("Square and Circle are as tall as wide; Original keeps its shape", () => {
    assert.equal(logoAspect(0.5, "original"), 0.5);
    assert.equal(logoAspect(0.5, undefined), 0.5);
    assert.equal(logoAspect(0.5, "square"), 1);
    assert.equal(logoAspect(0.5, "circle"), 1);
  });

  it("border thickness is a part of the logo's width", () => {
    assert.equal(borderPixels(200, null), 0);
    assert.equal(borderPixels(200, { size: "thin", color: "#FFFFFF" }), 5);
    assert.equal(borderPixels(200, { size: "medium", color: "#FFFFFF" }), 10);
    assert.equal(borderPixels(200, { size: "thick", color: "#FFFFFF" }), 18);
    assert.equal(borderPixels(10, { size: "thin", color: "#FFFFFF" }), 1);
  });

  it("only styled logos need the filter (old projects are untouched)", () => {
    assert.equal(hasLogoStyle(undefined, undefined), false);
    assert.equal(hasLogoStyle("original", null), false);
    assert.equal(hasLogoStyle("square", null), true);
    assert.equal(
      hasLogoStyle("original", { size: "thin", color: "#000000" }),
      true,
    );
  });

  it("Square: the middle is cut, then scaled (no border)", () => {
    assert.deepEqual(buildLogoFilter({ ...base, shape: "square" }), [
      "[3:v]crop='min(iw,ih)':'min(iw,ih)',scale=270:270,format=rgba[pl0p]",
      "[pl0p]null[lay0]",
    ]);
  });

  it("Original with a border: the picture shrinks inside the border", () => {
    assert.deepEqual(
      buildLogoFilter({
        ...base,
        width: 200,
        border: { size: "medium", color: "#f5c542" },
      }),
      [
        "[3:v]scale=180:80,format=rgba[pl0p]",
        "[pl0p]pad=200:100:10:10:color=0xF5C542[lay0]",
      ],
    );
  });

  it("Circle: a round mask made once and repeated", () => {
    const parts = buildLogoFilter({ ...base, width: 200, shape: "circle" });
    assert.equal(parts.length, 4);
    assert.equal(
      parts[0],
      "[3:v]crop='min(iw,ih)':'min(iw,ih)',scale=200:200,format=rgba[pl0p]",
    );
    assert.match(
      parts[1],
      /^color=c=white:s=200x200:d=1,format=gray,geq=lum='/,
    );
    assert.match(parts[1], /loop=loop=-1:size=1\[pl0m\]$/);
    assert.equal(parts[2], "[pl0p][pl0m]alphamerge[pl0r]");
    assert.equal(parts[3], "[pl0r]null[lay0]");
  });

  it("Circle with a border: a coloured disk with the round picture on top", () => {
    const parts = buildLogoFilter({
      ...base,
      width: 200,
      shape: "circle",
      border: { size: "thick", color: "#EF4444" },
    });
    // 9% of 200 = 18 px ring; the picture is 164 px inside it.
    assert.equal(
      parts[0],
      "[3:v]crop='min(iw,ih)':'min(iw,ih)',scale=164:164,format=rgba[pl0p]",
    );
    assert.ok(parts.some((p) => p.startsWith("color=c=0xEF4444:s=200x200")));
    assert.equal(
      parts[parts.length - 1],
      "[pl0d][pl0r]overlay=18:18:shortest=1:format=auto[lay0]",
    );
  });
});

describe("✋ choosing the part of a ▢ / ◯ logo", () => {
  it("preview: the middle square of a wide picture fills the box", () => {
    // 2:1 picture (aspect 0.5) in a 100 px box, no zoom: drawn 200x100,
    // shifted left by half of the spare 100 px.
    assert.deepEqual(cropLayout(0.5, 100, undefined), {
      left: -50,
      top: -0,
      width: 200,
      height: 100,
    });
  });

  it("preview: zoom 2 shows half as much; x = 0 is the left edge", () => {
    assert.deepEqual(cropLayout(1, 100, { x: 0, y: 1, zoom: 2 }), {
      left: -0,
      top: -100,
      width: 200,
      height: 200,
    });
  });

  it("dragging moves the shown part the other way, and stops at the edges", () => {
    // Spare room 100 px: dragging the picture 50 px right shows more left.
    assert.equal(panCrop(undefined, 0.5, 100, 50, 0).x, 0);
    assert.equal(panCrop(undefined, 0.5, 100, -25, 0).x, 0.75);
    assert.equal(panCrop(undefined, 0.5, 100, -999, 0).x, 1);
    // No spare room up/down in a wide picture (zoom 1): y stays.
    assert.equal(panCrop(undefined, 0.5, 100, 0, 40).y, 0.5);
  });

  it("export: the same part is cut (min side / zoom at x / y)", () => {
    const parts = buildLogoFilter({
      ...base,
      shape: "square",
      crop: { x: 0.25, y: 0.5, zoom: 2 },
    });
    assert.equal(
      parts[0],
      "[3:v]crop='min(iw,ih)/2':'min(iw,ih)/2':'(iw-ow)*0.25':'(ih-oh)*0.5',scale=270:270,format=rgba[pl0p]",
    );
  });
});
