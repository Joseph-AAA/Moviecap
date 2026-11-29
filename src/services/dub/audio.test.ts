// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  base64ToBytes,
  fitSpeed,
  parseWav,
  pcmFromBytes,
  placeLines,
  rateFromMime,
  trimSilence,
  wavBytes,
} from "./audio.ts";
import {
  buildTtsRequest,
  isDailyLimit,
  parseTtsResponse,
  retryDelaySeconds,
} from "./geminiTts.ts";

describe("voice audio helpers", () => {
  it("decodes base64 like Node does", () => {
    const bytes = new Uint8Array([0, 1, 2, 250, 255, 128, 64, 7, 9, 33]);
    const text = Buffer.from(bytes).toString("base64");
    assert.deepEqual(Array.from(base64ToBytes(text)), Array.from(bytes));
  });

  it("writes and reads back a WAV", () => {
    const samples = Int16Array.from([0, 1000, -1000, 32767, -32768]);
    const pcm = parseWav(wavBytes(samples, 24000))!;
    assert.equal(pcm.sampleRate, 24000);
    assert.deepEqual(Array.from(pcm.samples), Array.from(samples));
  });

  it("raw L16 is not mistaken for WAV; its rate comes from the MIME type", () => {
    assert.equal(parseWav(new Uint8Array(100)), null);
    assert.equal(rateFromMime("audio/L16;codec=pcm;rate=24000"), 24000);
    assert.deepEqual(
      Array.from(pcmFromBytes(new Uint8Array([0xff, 0x7f, 0x00, 0x80]))),
      [32767, -32768],
    );
  });

  it("trims silence at both ends", () => {
    const s = new Int16Array(24000);
    s.fill(5000, 10000, 12000);
    const t = trimSilence(s, 24000);
    assert.ok(t.length < 4000 && t.length >= 2000);
  });

  it("speeds up only lines that don't fit, and not too much", () => {
    assert.equal(fitSpeed(2, 3), 1);
    assert.equal(fitSpeed(3.3, 3), 1.1);
    assert.equal(fitSpeed(10, 3), 1.4);
  });

  it("places each line at its time in one track", () => {
    const track = placeLines(
      [
        { start: 1, samples: Int16Array.from([100, 100]) },
        { start: 2, samples: Int16Array.from([200]) },
      ],
      10,
      3,
    );
    assert.equal(track.length, 30);
    assert.deepEqual(Array.from(track.subarray(10, 12)), [100, 100]);
    assert.equal(track[20], 200);
    assert.equal(track[0], 0);
  });
});

describe("Gemini voice request", () => {
  it("asks generateContent for audio with the chosen voice", () => {
    const { url, body } = buildTtsRequest(
      "generateContent",
      "gemini-3.8-flash-tts",
      "Kore",
      "မင်္ဂလာပါ",
    );
    assert.match(url, /gemini-3\.8-flash-tts:generateContent$/);
    const config = (body as { generationConfig: Record<string, unknown> })
      .generationConfig;
    assert.deepEqual(config.responseModalities, ["AUDIO"]);
    assert.match(JSON.stringify(body), /"voiceName":"Kore"/);
    assert.match(JSON.stringify(body), /မင်္ဂလာပါ/);
    // Nothing but the Burmese is spoken (no English instruction).
    assert.ok(!/Say|Burmese,/.test(JSON.stringify(body)));
  });

  it("reads audio from either API's answer", () => {
    assert.deepEqual(
      parseTtsResponse({
        candidates: [
          {
            content: {
              parts: [
                {
                  inlineData: {
                    mimeType: "audio/L16;rate=24000",
                    data: "AAA=",
                  },
                },
              ],
            },
          },
        ],
      }),
      { data: "AAA=", mimeType: "audio/L16;rate=24000" },
    );
    assert.equal(
      parseTtsResponse({
        steps: [{ content: [{ type: "audio", data: "UklG" }] }],
      }).data,
      "UklG",
    );
    assert.throws(() =>
      parseTtsResponse({
        candidates: [{ content: { parts: [{ text: "hi" }] } }],
      }),
    );
  });

  it("reads Google's retry hints", () => {
    assert.equal(retryDelaySeconds('{"retryDelay": "23s"}'), 23);
    assert.equal(retryDelaySeconds("{}"), 20);
    assert.ok(
      isDailyLimit("GenerateRequestsPerDayPerProjectPerModel-FreeTier"),
    );
  });
});

describe("Burmese voice in the export", () => {
  const base = {
    listPath: "/l.txt",
    inputPath: "/in.mp4",
    outputPath: "/o.mp4",
    rangeStart: 5,
    duration: 20,
    hasAudio: true,
    source: {
      width: 720,
      height: 1280,
      frameRate: 30,
      hasAudio: true,
      videoBitrate: 2_000_000,
    },
    encoder: "mpeg4" as const,
  };

  it("mixes the original sound and the voice at the chosen volumes, for the same range", async () => {
    const { buildFinalArgs } = await import("../render/renderPieces.ts");
    const args = buildFinalArgs({
      ...base,
      dub: { path: "/voice.m4a", originalVolume: 0.3, voiceVolume: 1 },
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.match(graph, /\[1:a\]volume=0\.3\[orig\]/);
    assert.match(graph, /\[2:a\]volume=1\[voice\]/);
    assert.match(graph, /amix=inputs=2/);
    assert.ok(args.includes("[aout]"));
    const voiceAt = args.indexOf("/voice.m4a");
    assert.deepEqual(args.slice(voiceAt - 5, voiceAt), [
      "-ss",
      "5",
      "-t",
      "20",
      "-i",
    ]);
  });

  it("works with blur too, and for a video without sound", async () => {
    const { buildFinalArgs } = await import("../render/renderPieces.ts");
    const blur = {
      id: "b",
      start: 0,
      end: 30,
      x: 0.1,
      y: 0.1,
      width: 0.3,
      height: 0.2,
      intensity: 7,
      shape: "rectangle" as const,
    };
    const both = buildFinalArgs({
      ...base,
      blurs: [blur],
      dub: { path: "/v.m4a", originalVolume: 1, voiceVolume: 1 },
    });
    const graph = both[both.indexOf("-filter_complex") + 1];
    assert.match(graph, /\[vout\]/);
    assert.match(graph, /\[aout\]/);
    const silent = buildFinalArgs({
      ...base,
      hasAudio: false,
      dub: { path: "/v.m4a", originalVolume: 1, voiceVolume: 0.8 },
    });
    assert.match(
      silent[silent.indexOf("-filter_complex") + 1],
      /\[1:a\]volume=0\.8,apad\[aout\]/,
    );
    const plain = buildFinalArgs(base);
    assert.ok(!plain.includes("-filter_complex") && plain.includes("1:a:0"));
  });
});

describe("Burmese subtitles in the export", () => {
  const base = {
    listPath: "/l.txt",
    inputPath: "/in.mp4",
    outputPath: "/o.mp4",
    rangeStart: 0,
    duration: 20,
    hasAudio: true,
    source: {
      width: 720,
      height: 1280,
      frameRate: 30,
      hasAudio: true,
      videoBitrate: 2_000_000,
    },
    encoder: "mpeg4" as const,
  };
  const blur = {
    id: "b",
    start: 0,
    end: 30,
    x: 0.1,
    y: 0.8,
    width: 0.8,
    height: 0.1,
    intensity: 7,
    shape: "rectangle" as const,
  };

  it("overlays each line's image during its time, after the blur (on top)", async () => {
    const { buildFinalArgs } = await import("../render/renderPieces.ts");
    const args = buildFinalArgs({
      ...base,
      blurs: [blur],
      dub: { path: "/v.m4a", originalVolume: 0, voiceVolume: 0.4 },
      subtitles: [
        { path: "/s1.png", start: 1, end: 3 },
        { path: "/s2.png", start: 4, end: 6 },
      ],
    });
    // Inputs: 0 pieces, 1 original audio, 2 voice, 3-4 subtitle images.
    assert.equal(args[args.indexOf("/s1.png") - 1], "-i");
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.match(graph, /\[vblur\]/); // blur output feeds the subtitles
    assert.match(graph, /\[3:v\]scale=676:-1\[sub0\]/);
    assert.match(
      graph,
      /\[vblur\]\[sub0\]overlay=[^;]*between\(t,1,3\)[^;]*\[vs0\]/,
    );
    assert.match(
      graph,
      /\[vs0\]\[sub1\]overlay=[^;]*between\(t,4,6\)[^;]*\[vout\]/,
    );
    assert.ok(
      graph.indexOf("avgblur") < graph.indexOf("overlay=x=(main_w"),
      "blur first, subtitles above",
    );
    assert.equal(args[args.indexOf("-map") + 1], "[vout]");
  });

  it("works without blur and leaves plain exports alone", async () => {
    const { buildFinalArgs } = await import("../render/renderPieces.ts");
    const args = buildFinalArgs({
      ...base,
      subtitles: [{ path: "/s.png", start: 0, end: 2 }],
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    assert.match(graph, /^\[2:v\]scale=676:-1\[sub0\];\[0:v\]\[sub0\]overlay=/);
    assert.ok(!buildFinalArgs(base).includes("-filter_complex"));
  });
});

describe("subtitle position", () => {
  it("export places subtitles at the dragged height (kept inside the picture)", async () => {
    const { buildFinalArgs } = await import("../render/renderPieces.ts");
    const base = {
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/o.mp4",
      rangeStart: 0,
      duration: 5,
      hasAudio: false,
      source: {
        width: 720,
        height: 1280,
        frameRate: 30,
        hasAudio: false,
        videoBitrate: 2_000_000,
      },
      encoder: "mpeg4" as const,
      subtitles: [{ path: "/s.png", start: 0, end: 2 }],
    };
    const graph = (bottomY?: number) => {
      const args = buildFinalArgs({ ...base, subtitleBottomY: bottomY });
      return args[args.indexOf("-filter_complex") + 1];
    };
    assert.match(graph(), /y=main_h\*0\.95-overlay_h/);
    assert.match(graph(0.6), /y=main_h\*0\.6-overlay_h/);
    assert.match(graph(5), /y=main_h\*0\.98-overlay_h/);
  });
});

describe("slowed parts in the export", () => {
  it("re-times the video after the blur, stretches the original sound, and lasts longer", async () => {
    const { buildFinalArgs } = await import("../render/renderPieces.ts");
    const args = buildFinalArgs({
      listPath: "/l.txt",
      inputPath: "/in.mp4",
      outputPath: "/o.mp4",
      rangeStart: 10,
      duration: 10,
      hasAudio: true,
      source: {
        width: 720,
        height: 1280,
        frameRate: 30,
        hasAudio: true,
        videoBitrate: 2_000_000,
      },
      encoder: "mpeg4",
      blurs: [
        {
          id: "b",
          start: 0,
          end: 60,
          x: 0.1,
          y: 0.8,
          width: 0.8,
          height: 0.1,
          intensity: 7,
          shape: "rectangle",
        },
      ],
      dub: { path: "/v.m4a", originalVolume: 0.5, voiceVolume: 1 },
      slowParts: [{ start: 2, end: 5, speed: 0.75 }],
      voiceStart: 11,
      subtitles: [{ path: "/s.png", start: 2, end: 6 }],
    });
    const graph = args[args.indexOf("-filter_complex") + 1];
    // Order: blur -> slow (setpts) -> subtitles.
    assert.ok(
      graph.indexOf("avgblur") < graph.indexOf("setpts") &&
        graph.indexOf("setpts") < graph.indexOf("overlay=x="),
    );
    assert.match(graph, /setpts='\(T\+0\.333\*clip\(T-2,0,3\)\)\/TB',fps=30/);
    // Original sound in 3 stretches; the slowed one keeps its pitch (atempo).
    assert.match(graph, /atempo=0\.75/);
    assert.match(graph, /concat=n=3:v=0:a=1\[orig0\]/);
    // 10 s range + 1 s added by the slowed part.
    assert.equal(
      args[args.indexOf("-t", args.indexOf("-filter_complex")) + 1],
      "11",
    );
    // Voice read from its output-time start.
    const voiceAt = args.indexOf("/v.m4a");
    assert.deepEqual(args.slice(voiceAt - 5, voiceAt - 3), ["-ss", "11"]);
  });
});
