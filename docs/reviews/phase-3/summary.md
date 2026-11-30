# Phase 3 review board summary

Two rounds. No Blocking item is left. The reviewers ran on Sonnet because the Opus weekly limit was reached; the fix steps were checked by a Sonnet verifier for the same reason.

## Scores
| Reviewer | Round 1 | Round 2 |
|---|---|---|
| Code | 7 | 7 |
| Design | 7 | 7 |
| Student | 7 | 8 |
| Teacher | 7 | 9 |
| Words | 7 | 8 |
| Accessibility | 8 | 9 |
| Performance | 9 | 9 |

No score went down. Reviews and fix list: `round-1/`, `round-2/`.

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
Everything not fixed is in `docs/reviews/phase-3/later.md` under "From the review board". The biggest: split `Play.tsx`, regroup the crowded Play header, a stronger score block, and the best-run rule that a very sloppy fast run should not count as "New best".
