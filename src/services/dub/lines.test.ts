// Run with: npm test
/// <reference types="node" />
import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { DubSegment } from "../../types/edit.ts";
import {
  addTypedLine,
  autoLineSeconds,
  deleteLine,
  keepTypedLines,
  soundsRepeated,
  strangeLetters,
  speakSeconds,
  typedLinePlan,
  typedStartAt,
  hasVoiceChanges,
  lineAt,
  removeSegment,
  restoreLine,
  subtitlesAsText,
  swapLanguages,
  hasBothLanguages,
  updateSegment,
  voiceChanges,
} from "./lines.ts";

const seg = (
  id: string,
  start: number,
  end: number,
  text = id,
): DubSegment => ({
  id,
  start,
  end,
  original: "",
  text,
});
const lines = [seg("a", 1, 3, "က"), seg("b", 4, 6, "ခ"), seg("c", 7, 9, "ဂ")];
const voiced = Object.fromEntries(
  lines.map((s) => [
    s.id,
    { uri: `file:///${s.id}.wav`, text: s.text, start: s.start, end: s.end },
  ]),
);

describe("editing Burmese lines", () => {
  it("changes the words and trims spaces", () => {
    const next = updateSegment(lines, "b", { text: "  ခခ " }, 40);
    assert.equal(next[1].text, "ခခ");
    assert.equal(next[0], lines[0]);
  });

  it("keeps times inside the video, a minimum length, and time order", () => {
    assert.deepEqual(
      updateSegment(lines, "c", { end: 99 }, 40).map((s) => s.end),
      [3, 6, 40],
    );
    const short = updateSegment(lines, "a", { end: 1.1 }, 40).find(
      (s) => s.id === "a",
    )!;
    assert.ok(short.end - short.start >= 0.3 - 1e-9);
    assert.deepEqual(
      updateSegment(lines, "c", { start: 0.5, end: 0.9 }, 40).map((s) => s.id),
      ["c", "a", "b"],
    );
  });
});

describe("which voice pieces must be redone", () => {
  it("nothing changed: nothing to do", () => {
    assert.equal(hasVoiceChanges(voiceChanges(lines, voiced)), false);
  });

  it("only the edited words are spoken again; moved lines cost nothing", () => {
    let edited = updateSegment(lines, "b", { text: "ခခခ" }, 40);
    edited = updateSegment(edited, "c", { start: 7.5 }, 40);
    const changes = voiceChanges(edited, voiced);
    assert.deepEqual(changes.respeak, ["b"]);
    assert.deepEqual(changes.moved, ["c"]);
    assert.deepEqual(changes.removed, []);
  });

  it("deleted lines drop their piece; voices without pieces respeak everything", () => {
    assert.deepEqual(voiceChanges(removeSegment(lines, "a"), voiced).removed, [
      "a",
    ]);
    assert.deepEqual(voiceChanges(lines, undefined).respeak, ["a", "b", "c"]);
  });

  it("finds the subtitle for a time", () => {
    assert.equal(lineAt(lines, 4.5)?.id, "b");
    assert.equal(lineAt(lines, 3.5), null);
  });
});

describe("long subtitles are split into parts", () => {
  it("groups wrapped lines two at a time, preferring sentence ends", async () => {
    const { groupIntoParts } = await import("./subtitleStyle.ts");
    assert.deepEqual(groupIntoParts(["က ", "ခ"]), ["က ခ"]);
    // Joined exactly as wrapped (no spaces added between syllables).
    assert.deepEqual(groupIntoParts(["a ", "b ", "c ", "d ", "e"]), [
      "a b",
      "c d",
      "e",
    ]);
    assert.deepEqual(groupIntoParts(["ခိုး", "သူ"]), ["ခိုးသူ"]);
    // "a။" ends a sentence and the next one would be cut: part ends after it.
    assert.deepEqual(groupIntoParts(["a။ ", "b ", "c"]), ["a။", "b c"]);
    // Never split a word across two subtitles: "ခိုး" moves to join "သူ".
    assert.deepEqual(groupIntoParts(["ငါ အရမ်း ", "ခိုး", "သူ ငါ မ", "လွတ်စေရဘူး။"]), [
      "ငါ အရမ်း",
      "ခိုးသူ ငါ မလွတ်စေရဘူး။",
    ]);
  });

  it("shares the time by how much text each part has (min 0.8 s each)", async () => {
    const { timeParts } = await import("./subtitleStyle.ts");
    const cues = timeParts(["ကခဂဃငစဆဇ", "ကခ"], 10, 16);
    assert.equal(cues[0].start, 10);
    assert.equal(cues[1].end, 16);
    assert.equal(cues[0].end, cues[1].start);
    assert.ok(cues[0].end - cues[0].start > cues[1].end - cues[1].start);
    assert.ok(cues[1].end - cues[1].start >= 0.8 - 1e-9);
    // Too short for the minimum: equal shares.
    const tight = timeParts(["a", "b", "c"], 0, 1.5);
    assert.deepEqual(
      tight.map((c) => Math.round((c.end - c.start) * 100) / 100),
      [0.5, 0.5, 0.5],
    );
  });

  it("marks and spaces don't count as text", async () => {
    const { visibleLength } = await import("./subtitleStyle.ts");
    assert.equal(visibleLength("ငါ့ခြေအိတ်"), 4);
    assert.equal(visibleLength("a b"), 2);
  });
});

describe("Auto voice: each line by its speaker", () => {
  it("picks Charon / Aoede / Leda, and a fixed voice for every line", async () => {
    const { voiceForLine } = await import("./geminiTts.ts");
    assert.equal(voiceForLine("Auto", { speaker: "man" }), "Charon");
    assert.equal(voiceForLine("Auto", { speaker: "woman" }), "Aoede");
    assert.equal(voiceForLine("Auto", { speaker: "child" }), "Leda");
    assert.equal(voiceForLine("Auto", {}), "Charon");
    assert.equal(voiceForLine("Kore", { speaker: "child" }), "Kore");
    // Picked in Edit: that voice even when one voice is used for all.
    assert.equal(
      voiceForLine("Charon", { speaker: "woman", speakerFixed: true }),
      "Aoede",
    );
  });

  it("only lines whose voice changes are spoken again", () => {
    // Made with Charon for every line (older pieces don't record a voice).
    const withSpeakers = [
      { ...lines[0], speaker: "man" as const },
      { ...lines[1], speaker: "woman" as const },
      lines[2],
    ];
    const toAuto = voiceChanges(withSpeakers, voiced, {
      setting: "Auto",
      madeWith: "Charon",
    });
    assert.deepEqual(toAuto.respeak, ["b"]);
    // Speaker changed later in Auto: just that line.
    const autoLines = Object.fromEntries(
      Object.entries(voiced).map(([id, l]) => [
        id,
        { ...l, voice: id === "b" ? "Aoede" : "Charon" },
      ]),
    );
    const edited = updateSegment(withSpeakers, "a", { speaker: "child" }, 20);
    assert.deepEqual(
      voiceChanges(edited, autoLines, { setting: "Auto", madeWith: "Auto" })
        .respeak,
      ["a"],
    );
  });
});

describe("deleted lines can be restored", () => {
  it("delete keeps the line in a list; restore puts it back in time order", () => {
    const track: { segments: DubSegment[]; deleted?: DubSegment[] } = {
      segments: lines,
    };
    const after = deleteLine(track, "b");
    assert.deepEqual(
      after.segments.map((s) => s.id),
      ["a", "c"],
    );
    assert.deepEqual(
      after.deleted?.map((s) => s.id),
      ["b"],
    );
    const back = restoreLine(after, "b");
    assert.deepEqual(
      back.segments.map((s) => s.id),
      ["a", "b", "c"],
    );
    assert.deepEqual(back.deleted, []);
  });

  it("a restored line reuses its kept voice piece (no Gemini)", () => {
    // Voice was rebuilt after deleting "b": its piece is in `spare`.
    const { b, ...withoutB } = voiced;
    const changes = voiceChanges(
      lines,
      withoutB,
      { setting: "Charon", madeWith: "Charon" },
      { b },
    );
    assert.deepEqual(changes.respeak, []);
    assert.deepEqual(changes.moved, ["b"]);
  });
});

describe("adding a commentary", () => {
  it("freezes at the moment; a line playing over it now ends there", async () => {
    const { addCommentary } = await import("./lines.ts");
    const segs = addCommentary(lines, 5, " ပြီးတော့… ", 4, "c1");
    const c = segs.find((s) => s.id === "c1")!;
    assert.equal(c.freeze, 4);
    assert.equal(c.text, "ပြီးတော့…");
    assert.ok(Math.abs(c.end - c.start - 0.04) < 1e-9);
    assert.equal(
      segs.find((s) => s.id === "b")!.end,
      5,
      "line b (4-6) cut at 5",
    );
    assert.deepEqual(
      segs.map((s) => s.id),
      ["a", "b", "c1", "c"],
    );
  });
});

describe("subtitles as text", () => {
  it("one line each, in time order, inside the exported part", () => {
    const seg = (id: string, start: number, end: number, text: string) => ({
      id,
      start,
      end,
      original: "",
      text,
    });
    const text = subtitlesAsText(
      [
        seg("b", 5, 8, "ဒုတိယ"),
        seg("a", 0, 4, "ပထမ\n  စာကြောင်း "),
        seg("c", 20, 22, "နောက်ဆုံး"),
        seg("e", 9, 10, "   "),
      ],
      { start: 0, end: 12 },
    );
    assert.equal(text, "ပထမ စာကြောင်း\nဒုတိယ");
  });
});

describe("✏️ typed subtitles", () => {
  it("guesses the voice length from the text (Burmese a little slower)", () => {
    assert.equal(speakSeconds("   "), 0);
    assert.equal(speakSeconds("a".repeat(30)), 2.3);
    assert.equal(speakSeconds("က".repeat(26)), 2.3);
    assert.equal(autoLineSeconds("hi"), 2);
    assert.equal(autoLineSeconds("a".repeat(300)), 10);
  });

  it("is added at the playhead, marked typed; a line playing there is cut", () => {
    const out = addTypedLine(lines, 2, 3.5, "  Hello  ", "t1");
    assert.deepEqual(
      out.map((s) => [s.id, s.start, s.end]),
      [
        ["a", 1, 2],
        ["t1", 2, 3.5],
        ["b", 4, 6],
        ["c", 7, 9],
      ],
    );
    const typed = out.find((s) => s.id === "t1")!;
    assert.equal(typed.text, "Hello");
    assert.equal(typed.typed, true);
  });

  it("stops before the next line and inside the video", () => {
    assert.equal(typedLinePlan(lines, 3, "hi", 5, 20).end, 4);
    assert.equal(typedLinePlan([], 18.5, "hi", 3, 20).end, 20);
  });

  it("says what happens to a long voice", () => {
    // 2.3 s voice, 3 s free: fits.
    assert.equal(typedLinePlan([], 0, "a".repeat(30), 3, 20).fit.kind, "fits");
    // 2.3 s voice, 2 s before the next line: the video slows a little.
    assert.equal(
      typedLinePlan([seg("n", 2, 3)], 0, "a".repeat(30), 2, 20).fit.kind,
      "slows",
    );
    // Way too long before the next line: later voices start late.
    const pushed = typedLinePlan([seg("n", 2, 3)], 0, "a".repeat(150), 2, 20);
    assert.equal(pushed.fit.kind, "pushes");
    // Way too long at the end of the video: the end holds still.
    const held = typedLinePlan([], 19, "a".repeat(150), 3, 20);
    assert.equal(held.fit.kind, "holds");
    assert.ok(held.fit.kind === "holds" && held.fit.hold > 5);
  });

  it("never starts on top of another line; add after a line with no gap", () => {
    // Playhead on line b's start (just tapped): the new line goes after b.
    assert.equal(typedStartAt(lines, 4), 6);
    assert.equal(typedStartAt(lines, 5), 5);
    // After a, b starts right away: no room (warned), b moves a little later.
    const touching = [seg("a", 1, 3), seg("b", 3, 6)];
    const plan = typedLinePlan(touching, 3, "hello there", 3, 20);
    assert.equal(plan.fit.kind, "pushes");
    const out = addTypedLine(
      touching,
      plan.start,
      plan.end,
      "hello there",
      "t",
    );
    assert.deepEqual(
      out.map((s) => [s.id, s.start, s.end]),
      [
        ["a", 1, 3],
        ["t", 3, 3.3],
        ["b", 3.3, 6],
      ],
    );
  });

  it("typed lines are kept when the video is translated again", () => {
    const typed = { ...seg("t", 5, 6, "Mine"), typed: true };
    const out = keepTypedLines(
      [seg("x", 1, 2), seg("y", 8, 9)],
      [seg("old", 1, 2), typed],
    );
    assert.deepEqual(
      out.map((s) => s.id),
      ["x", "t", "y"],
    );
  });
});

describe("a voice line said twice", () => {
  const text = "ဒီနေ့ သူ အလုပ်ကို စောစော သွားခဲ့တယ်"; // about 3 s
  it("normal length: fine", () => {
    assert.equal(soundsRepeated(text, speakSeconds(text)), false);
    assert.equal(soundsRepeated(text, speakSeconds(text) * 1.4), false);
  });
  it("about twice as long: said twice", () => {
    assert.equal(soundsRepeated(text, speakSeconds(text) * 2 + 0.5), true);
  });
  it("a very short line is not flagged for a small pause", () => {
    assert.equal(soundsRepeated("ဟုတ်", 2), false);
  });
});

describe("strangeLetters", () => {
  it("finds Arabic letters Gemini mixed into a Burmese word", () => {
    assert.deepEqual(strangeLetters("ခြေထرفကောင်တွေ"), ["ر", "ف"]);
  });

  it("accepts clean Burmese, English, numbers, punctuation and emoji", () => {
    assert.deepEqual(
      strangeLetters("ပိုက်ကနေတစ်ဆင့် အောက်ဘက်ကို ၁၂ နာရီ… “OK” 3D – ဟုတ်ကဲ့! 😀👍"),
      [],
    );
  });

  it("lists each strange letter once, and finds Chinese and Thai too", () => {
    assert.deepEqual(strangeLetters("ကား车车 ไป"), ["车", "ไ", "ป"]);
  });
});

describe("editing the 2nd subtitle", () => {
  const withSecond = [{ ...seg("a", 1, 3, "က"), second: "Car" }];

  it("changes it and trims spaces", () => {
    const [a] = updateSegment(withSecond, "a", { second: "  Bus " }, 40);
    assert.equal(a.second, "Bus");
    assert.equal(a.text, "က");
  });

  it("keeps it when only the words are edited", () => {
    const [a] = updateSegment(withSecond, "a", { text: "ကား" }, 40);
    assert.equal(a.second, "Car");
  });

  it("an emptied 2nd subtitle is removed", () => {
    const [a] = updateSegment(withSecond, "a", { second: "  " }, 40);
    assert.equal(a.second, undefined);
  });
});

describe("speak the story in its other language", () => {
  const story = {
    sourceLanguage: "Chinese",
    mode: "recap" as const,
    storyLanguage: "english" as const,
    model: "m",
    generatedAt: "x",
    segments: [
      { ...seg("a", 1, 3, "He runs."), second: "သူပြေးတယ်။" },
      { ...seg("b", 4, 6, "typed by me"), typed: true },
    ],
  };

  it("the 2nd language becomes the spoken one (and back)", () => {
    const burmese = swapLanguages(story);
    assert.equal(burmese.storyLanguage, undefined);
    assert.equal(burmese.segments[0].text, "သူပြေးတယ်။");
    assert.equal(burmese.segments[0].second, "He runs.");
    const english = swapLanguages(burmese);
    assert.equal(english.storyLanguage, "english");
    assert.deepEqual(english.segments, story.segments);
  });

  it("a line without a 2nd language stays as it is", () => {
    assert.deepEqual(swapLanguages(story).segments[1], story.segments[1]);
  });

  it("knows when a story has both languages", () => {
    assert.equal(hasBothLanguages(story), true);
    assert.equal(
      hasBothLanguages({ ...story, segments: [story.segments[1]] }),
      false,
    );
    assert.equal(hasBothLanguages(null), false);
  });
});
