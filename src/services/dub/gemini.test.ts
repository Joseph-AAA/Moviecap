// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildTranscribeRequest,
  classifyGeminiError,
  GeminiError,
  parseSkip,
  parseTime,
  parseTranscribeResponse,
  recapPrompt,
} from "./gemini.ts";

const answer = (json: unknown, finishReason = "STOP") => ({
  candidates: [
    {
      content: {
        parts: [
          { text: typeof json === "string" ? json : JSON.stringify(json) },
        ],
      },
      finishReason,
    },
  ],
});

describe("Gemini request", () => {
  it("sends the audio inline with the prompt and asks for JSON", () => {
    const body = buildTranscribeRequest(
      "QUJD",
      "audio/m4a",
      "responseJsonSchema",
    ) as {
      contents: { parts: Record<string, unknown>[] }[];
      generationConfig: Record<string, unknown>;
    };
    assert.deepEqual(body.contents[0].parts[0], {
      inlineData: { mimeType: "audio/m4a", data: "QUJD" },
    });
    assert.match(String(body.contents[0].parts[1].text), /Burmese/);
    assert.equal(body.generationConfig.responseMimeType, "application/json");
    assert.ok(body.generationConfig.responseJsonSchema);
  });

  it("has a fallback spelling and a plain-JSON fallback", () => {
    const format = buildTranscribeRequest(
      "x",
      "audio/m4a",
      "responseFormat",
    ) as { generationConfig: Record<string, unknown> };
    assert.ok(format.generationConfig.responseFormat);
    const plain = buildTranscribeRequest("x", "audio/m4a", "plainJson") as {
      generationConfig: Record<string, unknown>;
    };
    assert.equal(plain.generationConfig.responseMimeType, "application/json");
    assert.equal(plain.generationConfig.responseJsonSchema, undefined);
  });
});

describe("Gemini answer", () => {
  it("reads lines into Burmese segments", () => {
    const { language, segments } = parseTranscribeResponse(
      answer({
        language: "English",
        segments: [
          {
            start: 0.5,
            end: 2.5,
            original: "Hello there.",
            burmese: "မင်္ဂလာပါ။",
          },
          { start: 3, end: 5, original: "Run!", burmese: "ပြေး!" },
        ],
      }),
      40,
    );
    assert.equal(language, "English");
    assert.deepEqual(
      segments.map((s) => [s.start, s.end, s.text]),
      [
        [0.5, 2.5, "မင်္ဂလာပါ။"],
        [3, 5, "ပြေး!"],
      ],
    );
    assert.equal(segments[0].original, "Hello there.");
  });

  it("accepts MM:SS times, sorts, removes overlaps and keeps inside the video", () => {
    const { segments } = parseTranscribeResponse(
      answer({
        language: "Thai",
        segments: [
          { start: "0:10", end: "0:14", original: "b", burmese: "ခ" },
          { start: "0:02.5", end: "0:12", original: "a", burmese: "က" },
          { start: 38, end: 45, original: "c", burmese: "ဂ" },
          { start: 50, end: 52, original: "past the end", burmese: "ဃ" },
        ],
      }),
      40,
    );
    assert.deepEqual(
      segments.map((s) => [s.start, s.end]),
      [
        [2.5, 10],
        [10, 14],
        [38, 40],
      ],
    );
  });

  it("drops lines without Burmese and handles fenced JSON", () => {
    const { segments } = parseTranscribeResponse(
      answer(
        '```json\n{"language":"English","segments":[{"start":1,"end":2,"original":"(music)","burmese":""},{"start":3,"end":4,"original":"Hi","burmese":"ဟိုင်း"}]}\n```',
      ),
      10,
    );
    assert.equal(segments.length, 1);
    assert.equal(segments[0].text, "ဟိုင်း");
  });

  it("no speech gives an empty list", () => {
    assert.deepEqual(
      parseTranscribeResponse(answer({ language: "None", segments: [] }), 10)
        .segments,
      [],
    );
  });

  it("explains a cut-off or unreadable answer", () => {
    assert.throws(
      () => parseTranscribeResponse(answer("{", "MAX_TOKENS"), 10),
      (e: GeminiError) => e.kind === "tooLong",
    );
    assert.throws(
      () => parseTranscribeResponse(answer("not json"), 10),
      (e: GeminiError) => e.kind === "bad",
    );
  });

  it("parses times", () => {
    assert.equal(parseTime("1:02.5"), 62.5);
    assert.equal(parseTime("01:00:05"), 3605);
    assert.equal(parseTime(7), 7);
    assert.ok(Number.isNaN(parseTime("abc")));
  });
});

describe("scenes with only a logo or channel name", () => {
  it("the story prompt leaves them out and asks where they are", () => {
    const prompt = recapPrompt({ length: "detailed" }, 60);
    assert.match(prompt, /never mention/);
    assert.match(prompt, /"skip"/);
  });

  it("reads them clean, in order and inside the video", () => {
    assert.deepEqual(
      parseSkip(
        [
          { start: 55, end: 70 },
          { start: 0, end: "0:03" },
          { start: 3.2, end: 4 },
          { start: 20, end: 20.2 },
          { start: "x", end: 5 },
          null,
        ],
        60,
      ),
      [
        { start: 0, end: 4 },
        { start: 55, end: 60 },
      ],
    );
  });

  it("does not believe an answer that skips most of the video", () => {
    assert.deepEqual(parseSkip([{ start: 0, end: 50 }], 60), []);
    assert.deepEqual(parseSkip(undefined, 60), []);
  });
});

describe("commentary moments never leave a silent scene", () => {
  const read = (segments: object[], skip: object[] = []) =>
    parseTranscribeResponse(
      {
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                { text: JSON.stringify({ language: "x", segments, skip }) },
              ],
            },
          },
        ],
      },
      27,
    ).segments.map((s) => [s.start, s.end, s.freeze ?? 0]);
  const line = (start: number, end: number, freeze = 0) => ({
    start,
    end,
    freeze,
    scene: "s",
    burmese: "က",
  });

  it("the only line of a whole scene becomes a normal line", () => {
    // (From a real answer: no voice for 6 seconds after the freeze.)
    assert.deepEqual(
      read([line(10.5, 14.8), line(14.8, 21, 4), line(21, 27)]),
      [
        [10.5, 14.8, 0],
        [14.8, 21, 0],
        [21, 27, 0],
      ],
    );
  });

  it("a freeze followed by the scene's own line stays, in either order", () => {
    const right = [
      [10, 10.04, 4],
      [10.04, 16, 0],
      [16, 27, 0],
    ];
    assert.deepEqual(
      read([line(10, 10, 4), line(10, 16), line(16, 27)]),
      right,
    );
    assert.deepEqual(
      read([line(10, 16), line(10, 10, 4), line(16, 27)]),
      right,
    );
  });

  it("a freeze at the very end or before a logo scene stays", () => {
    assert.deepEqual(read([line(0, 26), line(26, 27, 4)]), [
      [0, 26, 0],
      [26, 26.04, 4],
    ]);
    assert.deepEqual(
      read([line(0, 20), line(20, 21, 4)], [{ start: 21, end: 27 }]),
      [
        [0, 20, 0],
        [20, 20.04, 4],
      ],
    );
  });

  it("Gemini is asked for a line about the scene after a freeze", () => {
    assert.match(
      recapPrompt({ length: "detailed" }, 60),
      /A commentary is EXTRA/,
    );
  });
});

describe("Gemini errors", () => {
  it("recognises a bad key, the free limit and an unknown model", () => {
    assert.equal(
      classifyGeminiError(
        400,
        '{"error":{"message":"API key not valid. Please pass a valid API key."}}',
      ).kind,
      "key",
    );
    assert.equal(
      classifyGeminiError(
        429,
        '{"error":{"message":"Resource has been exhausted (e.g. check quota)."}}',
      ).kind,
      "quota",
    );
    assert.match(
      classifyGeminiError(
        402,
        '{"error":{"message":"Prepayment credits are depleted."}}',
      ).message,
      /credit is used up/,
    );
    assert.equal(
      classifyGeminiError(404, '{"error":{"message":"models/x is not found"}}')
        .kind,
      "model",
    );
    assert.equal(
      classifyGeminiError(
        400,
        '{"error":{"message":"Invalid JSON payload received. Unknown name \\"responseJsonSchema\\""}}',
      ).kind,
      "schema",
    );
  });
});

describe("Gemini speaker (man / woman / child)", () => {
  it("reads who speaks each line; unknown stays empty", () => {
    const { segments } = parseTranscribeResponse(
      answer({
        language: "Chinese",
        segments: [
          { start: 0, end: 2, original: "a", burmese: "က", speaker: "woman" },
          { start: 2, end: 4, original: "b", burmese: "ခ", speaker: "Child" },
          { start: 4, end: 6, original: "c", burmese: "ဂ", speaker: "male" },
          { start: 6, end: 8, original: "d", burmese: "ဃ" },
        ],
      }),
      10,
    );
    assert.deepEqual(
      segments.map((s) => s.speaker),
      ["woman", "child", "man", undefined],
    );
    assert.ok(!("speaker" in segments[3]));
  });
});

describe("one person keeps one voice", () => {
  it("reads adult_male / adult_female and fixes a mislabelled line by majority", () => {
    const line = (start: number, speakerId: string, speaker: string) => ({
      start,
      end: start + 1,
      original: "x",
      burmese: "က",
      speakerId,
      speaker,
    });
    const { segments } = parseTranscribeResponse(
      answer({
        language: "Chinese",
        segments: [
          line(0, "S1", "adult_female"),
          line(1, "S2", "adult_male"),
          line(2, "S1", "adult_male"), // the same woman, heard wrong once
          line(3, "S1", "adult_female"),
          line(4, "S3", "child"),
          line(5, "S2", "adult_male"),
        ],
      }),
      10,
    );
    assert.deepEqual(
      segments.map((s) => s.speaker),
      ["woman", "man", "woman", "woman", "child", "man"],
    );
  });
});

describe("story in English", () => {
  it("asks for an English narration, with Burmese only as the 2nd subtitle", () => {
    const prompt = recapPrompt({ length: "detailed", language: "english" }, 60);
    assert.match(prompt, /English movie-recap channel/);
    assert.match(prompt, /spoken English/);
    assert.match(prompt, /"english": "\.\.\.", "burmese": "\.\.\."/);
    assert.match(prompt, /Burmese .*second subtitle; it is not spoken/);
    assert.doesNotMatch(prompt, /Burmese movie-recap channel/);
  });

  it("keeps the Burmese story as before when no language is chosen", () => {
    const prompt = recapPrompt({ length: "detailed" }, 60);
    assert.match(prompt, /Burmese movie-recap channel/);
    assert.match(prompt, /"burmese": "\.\.\."/);
  });

  it("asks for the narration under the chosen language's name", () => {
    const body = buildTranscribeRequest(
      "x",
      "video/mp4",
      "responseJsonSchema",
      {
        prompt: "p",
        language: "english",
      },
    ) as {
      generationConfig: {
        responseJsonSchema: {
          properties: {
            segments: {
              items: { properties: object; required: string[] };
            };
          };
        };
      };
    };
    const items =
      body.generationConfig.responseJsonSchema.properties.segments.items;
    assert.ok("english" in items.properties);
    // Both languages: the other one is the 2nd subtitle.
    assert.ok("burmese" in items.properties);
    assert.ok(items.required.includes("english"));
    assert.ok(items.required.includes("burmese"));
  });

  it("reads English lines from the answer", () => {
    const { segments } = parseTranscribeResponse(
      answer({
        language: "Chinese",
        segments: [
          { start: 0, end: 4, scene: "a man runs", english: "He runs." },
        ],
        skip: [],
      }),
      10,
    );
    assert.deepEqual(
      segments.map((s) => [s.start, s.text]),
      [[0, "He runs."]],
    );
  });
});

describe("2nd subtitle (the story in the other language)", () => {
  const both = answer({
    language: "Chinese",
    segments: [
      {
        start: 0,
        end: 4,
        scene: "s",
        burmese: "သူပြေးတယ်။",
        english: "He runs.",
      },
    ],
    skip: [],
  });

  it("a Burmese story: speaks Burmese, English is the 2nd subtitle", () => {
    const { segments } = parseTranscribeResponse(
      both,
      10,
      undefined,
      "burmese",
    );
    assert.equal(segments[0].text, "သူပြေးတယ်။");
    assert.equal(segments[0].second, "He runs.");
  });

  it("an English story: speaks English, Burmese is the 2nd subtitle", () => {
    const { segments } = parseTranscribeResponse(
      both,
      10,
      undefined,
      "english",
    );
    assert.equal(segments[0].text, "He runs.");
    assert.equal(segments[0].second, "သူပြေးတယ်။");
  });

  it("translated dialogue gets no 2nd subtitle", () => {
    const { segments } = parseTranscribeResponse(both, 10);
    assert.equal(segments[0].text, "သူပြေးတယ်။");
    assert.equal(segments[0].second, undefined);
  });

  it("a Burmese story asks for English too", () => {
    const prompt = recapPrompt({ length: "detailed" }, 60);
    assert.match(prompt, /"burmese": "\.\.\.", "english": "\.\.\."/);
  });
});
