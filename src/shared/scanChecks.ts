// Checks a LineReading for things that cannot be right (a bar whose notes do not add up, a
// swapped clef, a note far outside its hand's range) and marks the doubtful notes "unsure".
// Pure: no DOM, no Node APIs. It never changes a pitch or a length.
import {
  pitchNameToMidi,
  type LineReading,
  type ReadItem,
  type StaffName,
} from "./scanResult";

export interface ReadProblem {
  kind: "bar-sum" | "gap" | "overlap" | "clef-swap" | "hand-range" | "tie";
  /** The printed measure number. */
  measure: number;
  /** Position of the measure in its staff's measures list (the printed number can repeat). */
  measureIndex: number;
  staff: StaffName;
  voice?: number;
  /** Index into the voice's items, for a problem about one note. */
  itemIndex?: number;
  /** Plain words for Bar and for the retry note. */
  message: string;
  /** True when asking Claude to read the line again could fix it. */
  reask: boolean;
}

const TOLERANCE = 0.01;
const MAX_BEATS = 64;
const LOW_TREBLE = 48; // C3: below this is odd for the right hand
const HIGH_BASS = 72; // C5: above this is odd for the left hand
const SHORT_REASON: Record<ReadProblem["kind"], string> = {
  "bar-sum": "the bar does not add up",
  gap: "a gap in the bar",
  overlap: "notes overlap in the bar",
  "clef-swap": "the clef may be swapped",
  "hand-range": "unusual note for this hand",
  tie: "a tied note looks wrong",
};

const isNum = (v: unknown): v is number =>
  typeof v === "number" && Number.isFinite(v);
const handName = (staff: StaffName): string =>
  staff === "treble" ? "right hand" : "left hand";
const beats = (x: number): string => String(Math.round(x * 1000) / 1000);

function usable(item: ReadItem): boolean {
  return (
    isNum(item.start) &&
    item.start >= 0 &&
    item.start < MAX_BEATS &&
    isNum(item.duration) &&
    item.duration > 0 &&
    item.duration <= MAX_BEATS
  );
}

function barLength(
  reading: LineReading,
  fallback?: { beats: number; beatUnit: number },
): number {
  const good = (s?: {
    beats: number;
    beatUnit: number;
  }): s is { beats: number; beatUnit: number } =>
    !!s && isNum(s.beats) && isNum(s.beatUnit) && s.beats > 0 && s.beatUnit > 0;
  const sig = good(reading.timeSignature)
    ? reading.timeSignature
    : good(fallback)
      ? fallback
      : null;
  return sig ? (sig.beats * 4) / sig.beatUnit : 4;
}

/** Looks for things that cannot be right in one line of music. Nothing found gives an empty list. */
export function checkReading(
  reading: LineReading,
  fallbackSignature?: { beats: number; beatUnit: number },
): ReadProblem[] {
  const problems: ReadProblem[] = [];
  const length = barLength(reading, fallbackSignature);

  const bothSwapped =
    reading.clef?.treble === "bass" && reading.clef?.bass === "treble";
  for (const side of ["treble", "bass"] as const) {
    const wrong = side === "treble" ? "bass" : "treble";
    if (reading.clef?.[side] === wrong) {
      problems.push({
        kind: "clef-swap",
        measure: reading.startMeasure,
        measureIndex: 0,
        staff: side,
        message: `The ${side} staff looks like it has a ${wrong} clef. The hands may be swapped.`,
        reask: bothSwapped,
      });
    }
  }

  for (const s of reading.staves) {
    const clef = reading.clef?.[s.staff] ?? s.staff;
    const hand = handName(s.staff);
    s.measures.forEach((m, mi) => {
      const cut =
        (mi === 0 && (reading.startsMidMeasure === true || m.number === 0)) ||
        (mi === s.measures.length - 1 && reading.endsMidMeasure === true);
      for (const v of m.voices) {
        const all = v.items ?? [];
        const items = all
          .map((item, index) => ({ item, index }))
          .filter((x) => usable(x.item))
          .sort((a, b) => a.item.start - b.item.start);
        if (items.length === 0) continue;

        const where = `Bar ${m.number}, ${hand}`;
        const base = {
          measure: m.number,
          measureIndex: mi,
          staff: s.staff,
          voice: v.voice,
          reask: true,
        };
        const end = Math.max(
          ...items.map((x) => x.item.start + x.item.duration),
        );

        let found: ReadProblem | undefined;
        if (!cut) {
          let cursor = 0;
          for (const { item } of items) {
            if (item.start > cursor + TOLERANCE) {
              found = {
                ...base,
                reask: cursor > 0 && v.voice < 2,
                kind: "gap",
                message: `${where}: there is a gap before beat ${beats(item.start + 1)}.`,
              };
              break;
            }
            if (item.start < cursor - TOLERANCE) {
              found = {
                ...base,
                kind: "overlap",
                message: `${where}: notes overlap at beat ${beats(item.start + 1)}.`,
              };
              break;
            }
            cursor = item.start + item.duration;
          }
        }
        const badEnd = cut
          ? end > length + TOLERANCE
          : Math.abs(end - length) > TOLERANCE;
        if (!found && badEnd) {
          found = {
            ...base,
            kind: "bar-sum",
            message: `${where}: the notes add up to ${beats(end)} quarter-note beats, the bar holds ${beats(length)}.`,
          };
        }
        if (found) problems.push(found);

        // A tie joins two notes of the same pitch. A tie into a different pitch is a slur read as a tie.
        items.forEach(({ item, index }, at) => {
          const next = items[at + 1];
          if (!item.tieToNext || !next) return;
          const mine = item.pitches ?? [];
          const theirs = next.item.pitches ?? [];
          if (mine.length === 0 || theirs.length === 0) return;
          // The same sound counts as the same pitch however it is spelled (C#4 and Db4).
          const sound = (p: string): string | number => pitchNameToMidi(p) ?? p;
          const heard = theirs.map(sound);
          if (mine.some((p) => heard.includes(sound(p)))) return;
          const message = `${where}: the tie at beat ${beats(item.start + 1)} joins different notes (${mine.join(" ")} to ${theirs.join(" ")}). It may be a slur.`;
          for (const itemIndex of [index, next.index]) {
            problems.push({ ...base, kind: "tie", itemIndex, message, reask: false });
          }
        });

        if (clef === "treble" || clef === "bass") {
          for (const { item, index } of items) {
            const low = (item.pitches ?? [])
              .map((p) => ({
                p,
                midi: typeof p === "string" ? pitchNameToMidi(p) : undefined,
              }))
              .find((x) =>
                x.midi === undefined
                  ? false
                  : clef === "treble"
                    ? s.staff === "treble" && x.midi < LOW_TREBLE
                    : s.staff === "bass" && x.midi > HIGH_BASS,
              );
            if (low) {
              problems.push({
                kind: "hand-range",
                measure: m.number,
                measureIndex: mi,
                staff: s.staff,
                voice: v.voice,
                itemIndex: index,
                message: `${where}: ${low.p} is unusually ${clef === "treble" ? "low" : "high"} for the ${hand}.`,
                reask: false,
              });
            }
          }
        }
      }
    });
  }
  return problems;
}

/** Returns a copy with the doubtful notes marked unsure. An existing reason is kept. */
export function markUnsure(
  reading: LineReading,
  problems: ReadProblem[],
): LineReading {
  const copy = JSON.parse(JSON.stringify(reading)) as LineReading;
  for (const p of problems) {
    if (p.kind === "clef-swap") continue;
    const staff = copy.staves.find((s) => s.staff === p.staff);
    if (!staff) continue;
    {
      const m = staff.measures[p.measureIndex];
      if (!m) continue;
      for (const v of m.voices) {
        if (v.voice !== p.voice) continue;
        const items = v.items ?? [];
        const targets =
          p.kind === "hand-range" || p.kind === "tie"
            ? [items[p.itemIndex ?? -1]]
            : items;
        for (const item of targets) {
          if (item && item.unsure === undefined)
            item.unsure = SHORT_REASON[p.kind];
        }
      }
    }
  }
  return copy;
}

/** The messages, without repeats, at most `max` of them. */
export function problemSummary(problems: ReadProblem[], max = 20): string[] {
  return [...new Set(problems.map((p) => p.message))].slice(0, max);
}
