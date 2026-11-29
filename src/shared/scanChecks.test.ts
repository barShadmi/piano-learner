import { describe, expect, it } from "vitest";
import {
  checkReading,
  markUnsure,
  problemSummary,
  type ReadProblem,
} from "./scanChecks";
import type {
  LineReading,
  ReadItem,
  ReadMeasure,
  ReadStaff,
} from "./scanResult";

function note(
  pitch: string,
  start: number,
  duration: number,
  extra: Partial<ReadItem> = {},
) {
  return {
    kind: "note",
    pitches: [pitch],
    start,
    duration,
    ...extra,
  } as ReadItem;
}

function rest(start: number, duration: number): ReadItem {
  return { kind: "rest", start, duration };
}

function measure(number: number, items: ReadItem[], voice = 1): ReadMeasure {
  return { number, voices: [{ voice, items }] };
}

function staff(name: "treble" | "bass", measures: ReadMeasure[]): ReadStaff {
  return { staff: name, measures };
}

function reading(
  staves: ReadStaff[],
  extra: Partial<LineReading> = {},
): LineReading {
  return {
    clef: { treble: "treble", bass: "bass" },
    keyFifths: 0,
    startMeasure: 1,
    staves,
    measureCount: Math.max(0, ...staves.map((s) => s.measures.length)),
    ...extra,
  };
}

const bar4 = (n: number, pitch = "C4"): ReadMeasure =>
  measure(n, [note(pitch, 0, 1), note(pitch, 1, 1), note(pitch, 2, 2)]);

describe("checkReading", () => {
  it("finds nothing wrong in a clean 4/4 bar", () => {
    expect(checkReading(reading([staff("treble", [bar4(1)])]))).toEqual([]);
  });

  it("counts rests as part of the bar", () => {
    const m = measure(1, [note("C4", 0, 1), rest(1, 3)]);
    expect(checkReading(reading([staff("treble", [m])]))).toEqual([]);
  });

  it("flags a bar that is short by half a beat, in plain words", () => {
    const short = measure(5, [
      note("C4", 0, 1),
      note("D4", 1, 1),
      note("E4", 2, 1.5),
    ]);
    const problems = checkReading(
      reading([staff("treble", [short])], { startMeasure: 5 }),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      kind: "bar-sum",
      measure: 5,
      staff: "treble",
      voice: 1,
      reask: true,
      message:
        "Bar 5, right hand: the notes add up to 3.5 quarter-note beats, the bar holds 4.",
    });
  });

  it("names the left hand for the bass staff", () => {
    const short = measure(2, [note("C3", 0, 3)]);
    const [p] = checkReading(reading([staff("bass", [short])]));
    expect(p.message).toBe(
      "Bar 2, left hand: the notes add up to 3 quarter-note beats, the bar holds 4.",
    );
  });

  it("flags a gap between two notes", () => {
    const gap = measure(1, [note("C4", 0, 1), note("D4", 2, 2)]);
    const problems = checkReading(reading([staff("treble", [gap])]));
    expect(problems.map((p) => p.kind)).toEqual(["gap"]);
    expect(problems[0].reask).toBe(true);
  });

  it("flags an overlap between two notes in one voice", () => {
    const over = measure(1, [note("C4", 0, 2), note("D4", 1, 3)]);
    const problems = checkReading(reading([staff("treble", [over])]));
    expect(problems.map((p) => p.kind)).toEqual(["overlap"]);
    expect(problems[0].reask).toBe(true);
  });

  it("sorts items by start before checking", () => {
    const shuffled = measure(1, [
      note("E4", 2, 2),
      note("C4", 0, 1),
      note("D4", 1, 1),
    ]);
    expect(checkReading(reading([staff("treble", [shuffled])]))).toEqual([]);
  });

  it("reports only the voice that is wrong when two voices are used", () => {
    const m: ReadMeasure = {
      number: 3,
      voices: [
        { voice: 1, items: [note("E5", 0, 4)] },
        { voice: 2, items: [note("C4", 0, 3)] },
      ],
    };
    const problems = checkReading(reading([staff("treble", [m])]));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ kind: "bar-sum", voice: 2 });
  });

  it("ignores a voice with no items", () => {
    const m: ReadMeasure = {
      number: 1,
      voices: [
        { voice: 1, items: [note("E5", 0, 4)] },
        { voice: 2, items: [] },
      ],
    };
    expect(checkReading(reading([staff("treble", [m])]))).toEqual([]);
  });

  it("uses the signature of the reading: 3/4 holds 3 beats", () => {
    const ok = measure(1, [note("C4", 0, 3)]);
    const bad = measure(2, [note("C4", 0, 4)]);
    const r = reading([staff("treble", [ok, bad])], {
      timeSignature: { beats: 3, beatUnit: 4 },
    });
    const problems = checkReading(r);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({ measure: 2, kind: "bar-sum" });
    expect(problems[0].message).toContain("the bar holds 3");
  });

  it("uses 6/8 as 3 quarter-note beats", () => {
    const ok = measure(1, [note("C4", 0, 1.5), note("D4", 1.5, 1.5)]);
    const bad = measure(2, [note("C4", 0, 1.5), note("D4", 1.5, 1)]);
    const problems = checkReading(
      reading([staff("treble", [ok, bad])], {
        timeSignature: { beats: 6, beatUnit: 8 },
      }),
    );
    expect(problems.map((p) => p.measure)).toEqual([2]);
  });

  it("uses the fallback signature when the reading has none, and 4/4 without either", () => {
    const three = measure(1, [note("C4", 0, 3)]);
    const r = reading([staff("treble", [three])]);
    expect(checkReading(r, { beats: 3, beatUnit: 4 })).toEqual([]);
    expect(checkReading(r)).toHaveLength(1);
  });

  it("prefers the reading signature over the fallback", () => {
    const three = measure(1, [note("C4", 0, 3)]);
    const r = reading([staff("treble", [three])], {
      timeSignature: { beats: 3, beatUnit: 4 },
    });
    expect(checkReading(r, { beats: 4, beatUnit: 4 })).toEqual([]);
  });

  it("accepts a short pickup first bar", () => {
    const pickup = measure(0, [note("G4", 0, 1)]);
    const r = reading([staff("treble", [pickup, bar4(1)])], {
      startMeasure: 0,
      startsMidMeasure: true,
    });
    expect(checkReading(r)).toEqual([]);
  });

  it("flags a pickup first bar that is longer than the bar", () => {
    const pickup = measure(0, [note("G4", 0, 5)]);
    const r = reading([staff("treble", [pickup])], {
      startMeasure: 0,
      startsMidMeasure: true,
    });
    const problems = checkReading(r);
    expect(problems).toHaveLength(1);
    expect(problems[0].kind).toBe("bar-sum");
  });

  it("accepts a short last bar when the line ends mid-measure", () => {
    const cut = measure(2, [note("C4", 0, 2)]);
    const r = reading([staff("treble", [bar4(1), cut])], {
      endsMidMeasure: true,
    });
    expect(checkReading(r)).toEqual([]);
  });

  it("still checks a middle bar on a line that ends mid-measure", () => {
    const short = measure(1, [note("C4", 0, 2)]);
    const cut = measure(2, [note("C4", 0, 2)]);
    const r = reading([staff("treble", [short, cut])], {
      endsMidMeasure: true,
    });
    expect(checkReading(r).map((p) => p.measure)).toEqual([1]);
  });

  it("ignores items whose start or duration is out of range", () => {
    const m = measure(1, [
      note("C4", 0, 4),
      note("D4", -1, 1),
      note("E4", 1, 0),
      note("F4", 99, 1),
    ]);
    expect(checkReading(reading([staff("treble", [m])]))).toEqual([]);
  });

  it("flags a swapped clef on either staff", () => {
    const a = checkReading(
      reading([], { clef: { treble: "bass", bass: "bass" } }),
    );
    expect(a.map((p) => p.kind)).toEqual(["clef-swap"]);
    expect(a[0]).toMatchObject({ staff: "treble", reask: false });
    const b = checkReading(
      reading([], { clef: { treble: "treble", bass: "treble" } }),
    );
    expect(b[0]).toMatchObject({
      kind: "clef-swap",
      staff: "bass",
      reask: false,
    });
  });

  it("asks again only when both clefs are swapped", () => {
    const p = checkReading(
      reading([], { clef: { treble: "bass", bass: "treble" } }),
    );
    expect(p.map((x) => x.kind)).toEqual(["clef-swap", "clef-swap"]);
    expect(p.every((x) => x.reask)).toBe(true);
  });

  it("does not ask again for a leading gap", () => {
    const m = measure(1, [note("C4", 1, 3)]);
    const [p] = checkReading(reading([staff("treble", [m])]));
    expect(p).toMatchObject({ kind: "gap", reask: false });
  });

  it("does not ask again for a gap in voice 2 but does for voice 1", () => {
    const items = [note("C4", 0, 1), note("D4", 2, 2)];
    const m: ReadMeasure = {
      number: 1,
      voices: [
        { voice: 1, items },
        { voice: 2, items },
      ],
    };
    const p = checkReading(reading([staff("treble", [m])]));
    expect(p.map((x) => [x.voice, x.kind, x.reask])).toEqual([
      [1, "gap", true],
      [2, "gap", false],
    ]);
  });

  it("allows rounding: triplets written as 0.333 / 0.667 and sums like 3.996", () => {
    const items: ReadItem[] = [];
    for (let i = 0; i < 12; i++)
      items.push(note("C4", Math.round(i * 333.33) / 1000, 0.333));
    items[2] = note("C4", 0.667, 0.333);
    expect(
      checkReading(reading([staff("treble", [measure(1, items)])])),
    ).toEqual([]);
    const m = measure(1, [note("C4", 0, 1.998), note("D4", 1.998, 1.998)]);
    expect(checkReading(reading([staff("treble", [m])]))).toEqual([]);
  });

  it("still flags a real gap of 0.05 beat", () => {
    const m = measure(1, [note("C4", 0, 1), note("D4", 1.05, 2.95)]);
    expect(
      checkReading(reading([staff("treble", [m])])).map((p) => p.kind),
    ).toEqual(["gap"]);
  });

  it("marks by position, so two bars with the same printed number differ", () => {
    const r = reading([
      staff("treble", [measure(1, [note("C4", 0, 2)]), bar4(1)]),
    ]);
    const problems = checkReading(r);
    expect(problems).toHaveLength(1);
    expect(problems[0].measureIndex).toBe(0);
    const out = markUnsure(r, problems);
    expect(out.staves[0].measures[0].voices[0].items[0].unsure).toBeTruthy();
    expect(
      out.staves[0].measures[1].voices[0].items.every(
        (i) => i.unsure === undefined,
      ),
    ).toBe(true);
  });

  it("does not flag alto or tenor clefs", () => {
    const m = measure(1, [note("C2", 0, 4)]);
    const r = reading([staff("treble", [m])], {
      clef: { treble: "alto", bass: "tenor" },
    });
    expect(checkReading(r)).toEqual([]);
  });

  it("flags a note below C3 on the treble staff without a re-ask", () => {
    const m = measure(1, [note("B2", 0, 2), note("C3", 2, 2)]);
    const problems = checkReading(reading([staff("treble", [m])]));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      kind: "hand-range",
      staff: "treble",
      measure: 1,
      voice: 1,
      itemIndex: 0,
      reask: false,
    });
  });

  it("flags a note above C5 on the bass staff but not C5 itself", () => {
    const m = measure(1, [note("C#5", 0, 2), note("C5", 2, 2)]);
    const problems = checkReading(reading([staff("bass", [m])]));
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      kind: "hand-range",
      staff: "bass",
      itemIndex: 0,
    });
  });

  it("looks at every pitch of a chord", () => {
    const chord: ReadItem = {
      kind: "chord",
      pitches: ["E4", "A2"],
      start: 0,
      duration: 4,
    };
    const problems = checkReading(
      reading([staff("treble", [measure(1, [chord])])]),
    );
    expect(problems.map((p) => p.kind)).toEqual(["hand-range"]);
  });

  it("flags a tie between two different pitches as a slur misread", () => {
    const m = measure(1, [
      note("C4", 0, 1, { tieToNext: true }),
      note("D4", 1, 1),
      note("E4", 2, 2),
    ]);
    const problems = checkReading(reading([staff("treble", [m])]));
    expect(problems.map((p) => p.kind)).toEqual(["tie", "tie"]);
    expect(problems.map((p) => p.itemIndex)).toEqual([0, 1]);
    expect(problems.every((p) => p.reask === false)).toBe(true);
    expect(problems[0].message).toMatch(/tie/i);
  });

  it("accepts a tie between the same pitch, and a chord that keeps one tied pitch", () => {
    const same = measure(1, [
      note("C4", 0, 2, { tieToNext: true }),
      note("C4", 2, 2),
    ]);
    const chord: ReadItem = {
      kind: "chord",
      pitches: ["C4", "E4"],
      start: 0,
      duration: 2,
      tieToNext: true,
    };
    const keeps: ReadItem = { kind: "chord", pitches: ["C4", "G4"], start: 2, duration: 2 };
    expect(checkReading(reading([staff("treble", [same])]))).toEqual([]);
    expect(checkReading(reading([staff("treble", [measure(1, [chord, keeps])])]))).toEqual([]);
  });

  it("treats the same sound spelled differently as the same pitch", () => {
    for (const [a, b] of [["C#4", "Db4"], ["F#4", "F\u266f4"], ["E#4", "F4"]]) {
      const m = measure(1, [
        note(a, 0, 2, { tieToNext: true }),
        note(b, 2, 2),
      ]);
      expect(checkReading(reading([staff("treble", [m])])), `${a} ${b}`).toEqual([]);
    }
  });

  it("words a wrong tie as a tied note that looks wrong", () => {
    const m = measure(1, [note("C4", 0, 2, { tieToNext: true }), note("D4", 2, 2)]);
    const r = reading([staff("treble", [m])]);
    const out = markUnsure(r, checkReading(r));
    expect(out.staves[0].measures[0].voices[0].items[0].unsure).toBe("a tied note looks wrong");
  });

  it("marks both notes of a wrong tie as unsure and leaves the others", () => {
    const m = measure(1, [
      note("C4", 0, 1, { tieToNext: true }),
      note("D4", 1, 1),
      note("E4", 2, 2),
    ]);
    const r = reading([staff("treble", [m])]);
    const items = markUnsure(r, checkReading(r)).staves[0].measures[0].voices[0].items;
    expect(items[0].unsure).toBeTruthy();
    expect(items[1].unsure).toBeTruthy();
    expect(items[2].unsure).toBeUndefined();
  });
});

describe("markUnsure", () => {
  const short = (): ReadMeasure => ({
    number: 1,
    voices: [
      { voice: 1, items: [note("C4", 0, 1), note("D4", 1, 1)] },
      { voice: 2, items: [note("E3", 0, 4)] },
    ],
  });

  it("marks every item of the wrong voice in the wrong bar, and no others", () => {
    const r = reading([staff("treble", [short(), bar4(2)])]);
    const problems = checkReading(r);
    const out = markUnsure(r, problems);
    const voice1 = out.staves[0].measures[0].voices[0].items;
    expect(
      voice1.every((i) => typeof i.unsure === "string" && i.unsure.length > 0),
    ).toBe(true);
    expect(out.staves[0].measures[0].voices[1].items[0].unsure).toBeUndefined();
    expect(
      out.staves[0].measures[1].voices[0].items.every(
        (i) => i.unsure === undefined,
      ),
    ).toBe(true);
  });

  it("marks only the one item for a hand-range problem", () => {
    const m = measure(1, [note("C4", 0, 2), note("A2", 2, 2)]);
    const r = reading([staff("treble", [m])]);
    const out = markUnsure(r, checkReading(r));
    const items = out.staves[0].measures[0].voices[0].items;
    expect(items[0].unsure).toBeUndefined();
    expect(items[1].unsure).toBeTruthy();
  });

  it("keeps an unsure reason that is already there", () => {
    const m = measure(1, [note("C4", 0, 1, { unsure: "smudged" })]);
    const r = reading([staff("treble", [m])]);
    const out = markUnsure(r, checkReading(r));
    expect(out.staves[0].measures[0].voices[0].items[0].unsure).toBe("smudged");
  });

  it("does not change the input", () => {
    const r = reading([staff("treble", [short()])]);
    const copy = JSON.parse(JSON.stringify(r));
    markUnsure(r, checkReading(r));
    expect(r).toEqual(copy);
  });

  it("never changes pitches, starts or lengths", () => {
    const r = reading([staff("treble", [short()])]);
    const out = markUnsure(r, checkReading(r));
    const strip = (x: LineReading) =>
      x.staves.map((s) =>
        s.measures.map((m) =>
          m.voices.map((v) =>
            v.items.map((i) => [i.kind, i.pitches, i.start, i.duration]),
          ),
        ),
      );
    expect(strip(out)).toEqual(strip(r));
  });

  it("ignores a clef-swap problem (nothing to mark)", () => {
    const r = reading([staff("treble", [bar4(1)])], {
      clef: { treble: "bass" },
    });
    const out = markUnsure(r, checkReading(r));
    expect(out).toEqual(r);
  });
});

describe("problemSummary", () => {
  const p = (message: string): ReadProblem => ({
    kind: "bar-sum",
    measure: 1,
    measureIndex: 0,
    staff: "treble",
    message,
    reask: true,
  });

  it("gives the messages without repeats", () => {
    expect(problemSummary([p("a"), p("b"), p("a")])).toEqual(["a", "b"]);
  });

  it("caps the list at 20 by default and at max when given", () => {
    const many = Array.from({ length: 30 }, (_, i) => p(`m${i}`));
    expect(problemSummary(many)).toHaveLength(20);
    expect(problemSummary(many, 3)).toEqual(["m0", "m1", "m2"]);
  });
});
