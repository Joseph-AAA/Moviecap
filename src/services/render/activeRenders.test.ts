// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  beginRenderJob,
  deleteWhenFree,
  endRenderJob,
  exportStarted,
  isExportRunning,
  isFileInUse,
  isProjectRendering,
  isRenderJobRunning,
} from "./activeRenders.ts";

describe("🛡 files used by a running export", () => {
  it("knows the files a running job uses (file:// or plain, encoded or not)", () => {
    beginRenderJob("job-1", "p1", {
      config: { layers: [{ uri: "file:///data/p1/layers/my%20logo.png" }] },
      workDir: "file:///cache/render-job-1/",
    });
    assert.equal(isFileInUse("/data/p1/layers/my logo.png"), true);
    assert.equal(isFileInUse("file:///data/p1/layers/my%20logo.png"), true);
    assert.equal(isFileInUse("file:///cache/render-job-1"), true);
    assert.equal(isFileInUse("file:///data/p1/layers/other.png"), false);
    assert.equal(isRenderJobRunning("job-1"), true);
    assert.equal(isProjectRendering("p1"), true);
    assert.equal(isProjectRendering("p2"), false);
    endRenderJob("job-1");
    assert.equal(isFileInUse("/data/p1/layers/my logo.png"), false);
    assert.equal(isProjectRendering("p1"), false);
  });

  it("a delete waits until the export is done", () => {
    beginRenderJob("job-2", "p1", { uri: "file:///data/p1/old.png" });
    const deleted: string[] = [];
    deleteWhenFree("file:///data/p1/old.png", () => deleted.push("old"));
    deleteWhenFree("file:///data/p1/free.png", () => deleted.push("free"));
    assert.deepEqual(deleted, ["free"]);
    endRenderJob("job-2");
    assert.deepEqual(deleted, ["free", "old"]);
  });

  it("one export at a time", () => {
    assert.equal(isExportRunning(), false);
    const end = exportStarted();
    assert.equal(isExportRunning(), true);
    end();
    end(); // twice is harmless
    assert.equal(isExportRunning(), false);
  });
});
