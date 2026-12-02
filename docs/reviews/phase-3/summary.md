# Phase 3 review board summary

Four rounds. No Blocking item is left. Rounds 1 and 2 ran on Sonnet (the Opus weekly limit was reached); rounds 3 and 4 ran on Opus, after Bar asked for the later.md items to be fixed.

## Scores
| Reviewer | Round 1 | Round 2 | Round 3 (Opus) | Round 4 (Opus) |
|---|---|---|---|---|
| Code | 7 | 7 | 8 | 8 |
| Design | 7 | 7 | 8 | 8 |
| Student | 7 | 8 | 7 | 9 |
| Teacher | 7 | 9 | 7 | 8 |
| Words | 7 | 8 | 8 | 9 |
| Accessibility | 8 | 9 | 9 | 9 |
| Performance | 9 | 9 | 9 | 9 |

Round 3 had four Blocking items, all brought in by the polish work (Canon left-hand fingering, a next-step line that swapped hands forever, "Clean run" praising weak runs, Learn showing 100% and "New best" after many wrong keys). Bar chose to fix and review again; round 4 found one more (the "Almost clean" line ignored timing), fixed at once. Scores dropped in round 3 for student and teacher only because of those new problems. Reviews and fix list: `round-1/`, `round-2/`, `round-3/` (scores, fix list, digest), `round-4/` (screenshots).

## What changed after round 1 (five Blocking items and quick Polish)
- "Watch (no sound)" is now "Play along (song silent)", with a hint that says what each mode does. "Pass" became "Round". Percentages carry units ("Next time: 70% speed", "at 100% speed"). The live count says "Right" like the score does. "Practise" became "Practice".
- A song with no saved settings opens at 50% speed with step-up on, and shows "New? Choose Hands: Right, then press Learn." With no piano connected, Learn and Play along say "Connect your piano and switch it on" instead of waiting forever, and a run with no key pressed is not scored.
- The best run is kept per song, mode and hands choice, and a faster run beats a slower one first. The line says "right hand only" when it is.
- Fingers and Loop panels have a one-line hint. The loop switch name matches its text. Panels no longer close when a click lands on their text. The layout choice "Both" is now "Notes + sheet". The keyboard has a hidden sentence for screen readers about the hand zones.
- The end-of-run result is one announcement, and the running counts are not read out.
- After round 2: "Best Watch run" became "Best Play along run", "Finished: hit 12 of 14" became "12 of 14 notes right", "Lit keys" became "Keys to play".

## Decisions
- The Python helper for fingering was replaced by TypeScript (`src/shared/fingering.ts`). Bar needs to be told. Bundling Python in the Windows installer was never possible to check here.
- A visible "Show:" label next to the layout choice was tried and dropped: it pushed the falling area under 240 px at the smallest window.
- The Hands default stays "Both" (no song-specific defaults); the first-time hint covers it.

## Left for later
Everything not fixed is in `docs/reviews/phase-3/later.md` under "From the review board". The biggest: split `usePlayRun.ts`, the Fingers panel over the lanes, lighting the waited key in the Sheet layouts, a black-keys lesson before Canon, arrow keys for the steppers.

## Rounds 5 to 16 (PR 42)
Twelve more rounds of the board. Scores at round 14: code 9, design 10, student 9, teacher 10, words 10, accessibility 10, performance 10. Round 15: code 9, performance 9, the rest 10. Round 16 (after the last Polish fixes): all seven at 10. No Blocking item was open from round 12 on.
- Lessons: a D major lesson step with a staff and the key signature, sharps spoken as "sharp" for screen readers, one octave note per lesson.
- Teaching: step-up after two clean rounds, 80% right for a best run, "Right first time" in Learn, the next-step ladder (one hand, other hand, both hands in Learn, then Play along at 50%).
- Honesty: Listen with sound off stays Listen and says "Song finished with no sound"; no score for a run with no keys played.
- Loop: the switch is always "Loop these bars" and changing a bar turns the loop on.
- Fingers panel: tips on how the hand moves (thumb under, finger over) under the rows.
- Tests: speed tests use the fastest of several runs with tight limits; the 20 s timeout applies only to the Play screen tests.
Still not done: Python helper (fingering stays TypeScript), SQLite history, the other hand as a backing track in Learn, the Listen loop-join gap.
