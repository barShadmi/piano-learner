# Phase 2 task 5: bar-sum and hand checks

Goal: after Claude reads a line, the app checks the reading itself. A bar whose notes do not add up to the time signature, or a hand that looks swapped, is asked again once. What still looks wrong is marked "unsure" so the review screen can show it. All steps are `hard: true` (scanning), built by builder-plus.

Decisions (lead, Bar was not asked: these do not change what he gets):
- One re-ask per line at most, to keep scans inside the Pro limit. The better of the two readings (fewer problems) is kept.
- Only bar sums and a swapped clef/hand re-ask. A note outside the usual range for its hand only marks it unsure (real music crosses hands).
- Bars cut by a line break (startsMidMeasure / endsMidMeasure) and a pickup bar are only checked for "not longer than the bar".

## Step 1: the checker (pure, `src/shared/scanChecks.ts` + `scanChecks.test.ts`)
`hard: true`. Test first.
- Types: `ReadProblem { kind: 'bar-sum' | 'gap' | 'overlap' | 'clef-swap' | 'hand-range'; measure: number (printed number); staff: StaffName; voice?: number; itemIndex?: number; message: string (plain words, e.g. "Bar 5, right hand: the notes add up to 3.5 beats, the bar holds 4."); reask: boolean }`.
- `checkReading(reading: LineReading, fallbackSignature?: {beats, beatUnit}): ReadProblem[]`. Signature = reading.timeSignature ?? fallback ?? 4/4; bar length = beats*4/beatUnit.
  - Per staff, per measure, per voice with items: sort by start. A gap (next.start > previous end + 0.001), an overlap (next.start < previous end - 0.001) or an end that is not the bar length (±0.001) gives a problem (reask true). Empty voices are ignored. First/last bar cut by a line break or a pickup: only a problem if the voice end is longer than the bar.
  - Items with `start`/`duration` outside the usual ranges are ignored here (the checker of the reading already limits them).
  - `clef-swap`: clef.treble is 'bass' or clef.bass is 'treble' (reask true).
  - `hand-range`: on the treble staff (clef treble) a pitch below C3 (MIDI 48), on the bass staff (clef bass) a pitch above C5 (72) (reask false). Alto/tenor clefs: skip.
- `markUnsure(reading, problems): LineReading`: returns a copy where items named by the problems get `unsure` set to the problem's short reason (keeps an existing `unsure`). A bar-sum/gap/overlap problem marks every item of that voice in that measure; hand-range marks that one item. Never changes pitches or lengths.
- `problemSummary(problems, max = 20): string[]`: the messages, de-duplicated, capped.
- Tests: a clean 4/4 bar; a bar short by half a beat; a gap; an overlap; two voices where one is fine; empty voice; 3/4 and 6/8 signatures; pickup first bar; endsMidMeasure last bar; clef swap; range flags; markUnsure does not mutate the input; summary cap.
Acceptance: `npx vitest run src/shared/scanChecks.test.ts`, lint and typecheck pass; no DOM/Node imports.

## Step 2: use it in the runner (`src/main/claude/scanRunner.ts`, `src/shared/scans.ts`, `Read.tsx`)
`hard: true`. Depends on step 1. Test first.
- In `readOneLine`, after a call gives an OK reading: run `checkReading(reading, context?.timeSignature)`. If any problem has `reask` and no check re-ask was used yet for this line, call again once with a retry note built from the messages ("Please check again: <messages, at most 5>. Count the beats in each bar.") and keep the reading with fewer re-ask problems (ties: the first). This extra call does not count as a failed attempt and does not use the failure attempts.
- Then `markUnsure` on the kept reading with the remaining problems; store `problems: string[]` (from `problemSummary`) on the ok `ScanLineResult` (add optional field, keep it in the loader in `scans.ts` that rebuilds entries, drop it if not an array of strings, max 20 strings of max 200 chars each).
- The `result` progress event gets `problems: number`. Read screen: a finished line says "N bars may not add up" (use plain words, singular/plural) beside the unsure count; the final summary stays as it is.
- fakeClaude e2e: add a control option so the first call for a line returns a short bar and the second a correct one; the e2e shows no problem for that line.
- Tests: runner with a fake `run` that returns a short bar first then a good one (2 calls, kept the good one, no problems); both bad (2 calls only, notes of that bar unsure, problems saved); no problem (1 call); a re-ask answer that is not valid JSON keeps the first reading; stop during the re-ask stops cleanly; loader keeps `problems`.
Acceptance: `npm test`, `npm run lint`, `npm run build` pass; e2e for the Read screen passes.

## Log
- Step 1 (checker): builder-plus, 2 tries (first build, then 5 verifier fixes: 0.01 tolerance, clef-swap only when both swapped, voice 2/leading gaps no re-ask, exact bar position, wording). Verifier: PASS.
- Step 2 (runner): builder-plus, 2 tries (build, then 3 verifier fixes: counts by kind, keep first reading when stopped during re-ask, separate re-ask wording). Verifier: PASS. Lead re-ran npm test (1029), lint, typecheck; e2e Read screen passes under xvfb. `npm run build` is checked by CI (no ALSA here).
