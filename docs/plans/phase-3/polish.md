# Phase 3 polish: the later.md items

Bar asked (2026-11-30) to fix what is in docs/reviews/phase-3/later.md and to use the Opus reviewer. One PR per batch, in this order (they share Play.tsx). Each step: tests first, then code; builder (Haiku) or builder-plus (Sonnet, `hard: true`), then the verifier (Opus, now available), escalation as in build-task. Hard limits for every step: falling area stays 241.64 px at 1024x640 with the long title (test "smallest window"; stress with `body{letter-spacing:0.04em}` because CI fonts are wider); nothing in `native/`, `src/main` audio or `src/preload` changes; tokens only; 44 px hit areas.

Not done here, because they need other phases or the engine (told to Bar): the Python helper (fingering stays TypeScript), moving lessons progress and best runs to SQLite (phase 5/6 history database), other hand as a backing track in Learn/Play along (needs engine pause support), the small gap at each loop join in Listen (engine restarts the song).

## Batch A: split Play.tsx and code cleanups (hard)
A1 Move `TimedNotes` to `src/shared` (import fix in matching.ts, matching.test.ts, renderer); move the pure practice rules (`practiceStartS`, `loopLeadStartS`, `engineStart`, `nextTempoAfterRun`, `stepUpText`, `isOtherHandKey`, begin-point logic) to `src/shared/practice.ts`; `noteName` to `src/shared/noteName.ts` (keep re-exports out; fix imports).
A2 One `src/shared/localSetting.ts` (`readSetting`, `writeSetting`, storage interface) used by tempo, hands, loop, layout, fingers, score; one `appStorage()` in the renderer. Behaviour and keys unchanged.
A3 `useLatest` hook; derive `EARLY_S` and the 0.25 gap from `DEFAULT_WINDOW_S`.
A4 (done; `restartRun` waived: the new-run reset is still repeated in five places, behaviour identical, noted for later) Split `PlaySong`: `usePlaySettings` (tempo, hands, loop, fingers, layout) and `usePlayRun` (restartRun, restartListen, finishRun; one place for the tempo step-up so the `stepChecked` effect goes), plus small components for the header controls, the song strip and the score block. `Play.tsx` becomes wiring under about 300 lines.
A5 Missing tests: `changeTempo` while Listen runs, `changeHands` while Listen and Play along run, Pause then resume in Learn.
A6 Split e2e/app.spec.ts into files by area with a shared helpers file; replace fixed `waitForTimeout` and the wall-clock assert (line ~784) with polling. Same tests, same names.

## Batch B: Play layout (design)
B1 Header: title gets its own full line (wraps, never cut; the full title is also readable without hover); Tempo, Step up, Hands, Loop, Fingers grouped as one "Practice" cluster; "Back to your songs" a quieter 44 px control. Falling area must not shrink.
B2 Mode hint sits directly under the mode buttons; status line heavier than the legend.
B3 End-of-run block: big right-note percent, "New best" with an icon, the timing note smaller; "Keys down" cleared after a finish; a finished screen lights the mode that was used; a next-step line ("Try 60% speed" / "Try the left hand" / "Loop these bars").
B4 Fingers panel does not cover lanes or keys (docks as a side/below block or shrinks the lanes while open); rows read "Bar 1, note 1: D3"; Hands popover stays off the lanes; menu panel top recomputed on resize.
B5 "Notes + sheet": strip at least one grand-staff system tall when the window is tall enough, a one-line hint under about 800 px height; the sheet fades the other hand; a visible "Show:" label if the falling area allows it.
B6 Faded other-hand notes get a dashed edge; zone letter chips at least 12 px with a visible fill for the R zone on dark; disabled Pause and tempo "+" get a title explaining why; `fingerByPitch` shows a later finger for a repeated pitch; both hands on the same pitch lights the key.
B7 Lessons: lesson keyboard zoomed to the lit keys (about two octaves) so Next stays above the fold; lessons list capped at about 720 px; staff box fits its drawing.
B8 Smaller-window pass: at 1100x640 and at +1 zoom the Play controls do not wrap into the falling area.

## Batch C: teaching rules (teacher)
C1 Best run: a run needs at least 80% right notes to take the best slot and show "New best"; tests.
C2 Step-up only after two clean rounds in a row (Learn: no wrong keys; Play along: also at least 70% on time); loops of 4 notes or fewer allow no slip; after a poor Play along run (under 60% right) say "Try 70% speed next".
C3 Hit window tempo-aware: the smaller of 0.3 s and half a beat (also Learn's early allowance).
C4 Run feedback: "Clean run" at 0 wrong keys; "Most slips in bars 3 and 4" with a "Loop these bars" button; a perfect Learn round still shows its count.
C5 Missed ✗ / hit ✓ shown on short falling notes.
C6 Fingering (hard): repeated key keeps one finger; broken-chord arpeggios no longer give one finger to two different keys in a row; Bb/Eb/Ab major scales, harmonic A minor, chromatic runs, E major left hand down, thumb under 5 after leaps; Canon left hand D3 A3 D4 no longer all finger 2 (5 3 2 1 per beat as the teacher expects). Tests per case.
C7 Lessons: hand shape and posture step; middle C wording and feedback when another C is pressed; clef and reading a note from line or space; beats and note lengths lesson; a wrong key in an in-order step says "That was not the key, start again"; the last lesson ends with a "Practice Canon in D" button.

## Batch D: words, accessibility, performance
D1 Words: "The piano could not be checked." plus a next step; octave numbers explained once ("D3 = the D above C3"); "Play along (song silent)" shortened if it fits; internal "pass" names renamed to "round".
D2 Accessibility: verify the nested `aria-live="off"` in the status (take the counts out of the status region and hide them while a run goes if unsure); arrow keys move the Loop and Fingers steppers; fewer role=status regions.
D3 Performance (hard): FallingNotes creates the Pixi app once per mount and reads `timed` through a ref (rebuild tracker and pool only); wait-for-key clock gets a ceiling (`clock.setCeiling`); memo HandsMenu, LoopMenu, FingersMenu, SheetView; OSMD draws a window of bars around the cursor (`drawFromMeasureNumber`/`drawUpToMeasureNumber`) for long songs; a Playwright check that `data-fps` stays at 55 or more in Learn and in Notes + sheet.

## Then
Opus review board round 3 on everything (code, design, student, teacher, words, accessibility, performance), fixes if Blocking, summary update, installer.
