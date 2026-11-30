# Phase 3 task 9: Score per run for pitch and timing
Goal: when a Watch or Learn run reaches the end, Bar sees how it went in two plain numbers (right notes and on-time notes), and the app remembers his best run of each mode for the song.

State now: at the end the status line says "Finished: hit 12 of 14 notes." The matcher already counts hit, on time, early, late, missed and wrong keys (`MatchSummary`).

Decisions (lead):
- **Pitch score** = notes played right / notes asked, as a whole percent (hit / total). A note is "right" when its key was pressed within the matcher window (0.30 s), whichever the timing. **Timing score** = on-time notes / right notes (on time is within 0.12 s), whole percent; early and late are shown as counts. Wrong keys are a count, not part of the percentages (a clear signal, and a beginner is not punished twice).
- Learn waits for Bar, so its timing is always on time and means nothing: Learn shows only the pitch score and the words "Learn waits for you, so timing is not scored." Listen has no score. A run with no notes (nothing asked) has no score.
- The score is for a whole run to the end of the song, not a loop pass: while a loop is on, nothing new is shown (the pass line already shows Hit, Missed, Wrong keys).
- Wording (plain English, no colour-only signals): `Finished. Right notes: 12 of 14 (86%). On time: 10 of 12 (83%). Early 1, late 1. Wrong keys: 1.` and in Learn `Finished. Right notes: 14 of 14 (100%). Wrong keys: 2. Learn waits for you, so timing is not scored.`
- Best run: `score:<songId>:<mode>` in localStorage (mode watch or learn), the better of the old and new by: more right notes (percent), then higher timing percent, then fewer wrong keys; a tie keeps the old one. Shown after the finished line as `Best Watch run: 92% right, 80% on time.` or `New best!` when this run beat it (text, not colour). Tempo is not part of the score in this version (the step-up already rewards speed); the best line therefore also shows the tempo it was played at: `at 70%`.
- Space on Play is very tight: the falling area must stay >= 240 px at 1024x640 (241.64 now) and not worse than main at 110% zoom (194.86). Put the score text in the existing match line and add one line only after a finished run, inside the `soundLine` block; measure.

## S1 Pure parts (builder)
Files: `src/shared/score.ts` + `score.test.ts`. Tests first.
- `scoreRun(summary: MatchSummary, mode: 'watch' | 'learn', tempoPercent: number): RunScore | undefined` (undefined when total is 0): `{ mode, total, hit, pitchPercent, onTime, early, late, timingPercent?: number, wrong, tempoPercent }`; percent = Math.round(100 * a / b); timingPercent undefined for learn or hit 0.
- `scoreText(score): string` giving the exact sentences above (plural and zero cases: "1 of 1", "0 of 14 (0%)", no timing sentence when hit is 0: `On time: none played.`).
- `isBetter(a, b): boolean` by the rule above.
- `loadBest(storage, songId, mode): RunScore | undefined`, `saveBest(storage, songId, score)`, `bestText(best, isNew)`; injected storage like `src/shared/hands.ts`, try/catch, bad data (wrong types, percents outside 0..100, unknown mode) gives undefined.
Acceptance: vitest, typecheck, lint.

## S2 Play wiring (builder-plus, hard: true: the live Play screen run end)
Files: `Play.tsx` (+css, +test). At `onEnd` (not looping) for watch/learn, after `finishMatching()`: score from the matcher's own summary (read it with `readSummary()` at that moment, not the published state), load best, save if better, show the finished text and the best line. The score must be computed once per run (guard like `stepChecked`). Restart, a new run, a mode change, a loop change clear the score text. The step-up note still shows (separate line or joined; keep readable). Report the layout numbers.
Acceptance: unit tests, typecheck, lint, build, existing e2e (Play, Watch, Learn, Tempo, Loop, Hands, Fingers, Zones) still pass, screenshots viewed.

## S3 e2e and tick (builder)
`e2e/app.spec.ts`: a Learn run through the sample at a fast tempo (look at how the Tempo step-up test finishes a run) shows the Finished score sentence with `Right notes: N of N (100%)`, `Learn waits for you, so timing is not scored`, `New best!`; leaving and coming back and finishing again shows `Best Learn run: 100% right` without `New best!`; `SCORE_SHOTS` screenshots; the falling area test still passes. Tick task 9.

## Builders and verdicts (log)
- S1 (`src/shared/score.ts` + test): builder, 1 try. Verdict: PASS by a Sonnet verifier, because the Opus verifier had hit its weekly limit.
- S2 (Play wiring): builder-plus, 1 try. Verified together with S3.
- S3 (e2e and tick): builder, 1 try. Verdict: pending, for the lead's verifier. The new e2e test was written after the S2 code was already in place, so it was not seen failing first; it checks S2's behaviour.
