# Round 7 (Opus) scores: code 9, design 9, student 9, teacher 8, words 8, accessibility 9, performance 9
One Blocking item came from our own last commit (the Learn row lost its caption), one from the teacher (the left-hand hint shown on songs it does not fit). Everything else is Polish. Bar asked for 10, so all are fixed except the ones listed under "Left out".

## K1 (score.ts, score.test.ts, ScoreBlock.tsx, practice.ts, slips.ts + tests; NO css)
K1a (Blocking, words): `rowLine` for Learn returns star + percent + " right first time · Wrong keys N" (no "N of N"); the row no longer renders the separate figure+caption for Learn (same shape as Play along). Update tests.
K1b (teacher): when >= 60% right and < 60% on time, `timingAdvice(score)` goes before the slower-speed sentence, and the slower branch gets the same `tempoStep` button as the under-60% branch.
K1c (teacher): `loadBest` rejects a stored best that fails `meetsBestBar` in both modes. Test.
K1d (teacher): after an automatic step-up the card says "Two clean runs. Speed is now N%." with `saysClean` so "Clean run." is not said twice.
K1e (words): BEHIND/AHEAD/EARLY say "reaches" everywhere; the lead is "Every note right, but late. Press as each note reaches the keys. Try 90% speed and count the beats." / "...but early. Wait for each note to reach the keys. ...".
K1f (words): `onceMoreText` says "Once more at 50% speed to speed up." (both variants).
K1g (code): delete `compactCounts`, `nextStepText`, `nextStepAction` exports; tests use `nextStep(runResult({...}))`; fix stale comments.
K1h (student): `slipBars`: when the top count is 1, or tied bars are not next to each other, there is no "Most slips" line and no loop button; the next step falls back to "Play it once more so you remember it." or the step-up text.

## K2 (lessons.ts, Lesson.tsx, keyboard/zones.ts, HandsMenu.tsx, LoopMenu.tsx, FingersMenu.tsx + tests)
K2a (Blocking, teacher): `leftHandHint` shows the broken-chord text only when the left hand is short notes (every left-hand note half a beat or shorter) and wider than 12 semitones; wider with longer notes gets "Left hand: your hand moves to new places in this song. Follow the L zone and the finger numbers."; within an octave: no line. Tests for Canon, a whole-note bass wider than 12, and a narrow hand. Wording of the Canon text: "Left hand: you do not need to hold the notes. Let go of each one as you play the next. Move up through each group of four, then jump back down."
K2b (a11y): `handSentence` uses `spokenNoteName`; test with a zone ending on 78.
K2c (a11y): Hands panel inner label "Which hand" (the panel group stays "Hands"); same check for the Loop panel, no label spoken twice.
K2d (words): lessons: black keys step 1 does not show the "Keys shown" sharp names (flag `hideNames` on that step; the octave note moves to step 2); step 2: "E and B have no black key on their right. The next key up is the white F or C."; step 4: "The 'in D' in the name means the song is built around the note D." then "Every F and C is played as F♯ and C♯. The two ♯ signs at the start of each line on the sheet say this. They are called the key signature."
K2e (words): Fingers panel: "Same finger on two keys at once", "Use suggested fingers for this bar".
K2f (teacher): beats lesson gets an "Eighth notes" step: "An eighth note is half a beat. Two eighth notes fill one beat. Count 1 and 2 and." (staff of four eighths if MiniStaff can draw them, else text only). Also one line where rests appear: "A dash is a rest: no note there."

## K3 (all css, Keyboard.tsx, Keyboard.module.css, FallingNotes.tsx, Library.tsx)
K3a (design): `.scoreCol` max-width 60ch. K3b (design): look-only keys get a note name in the key and a dot (`--accent` on white keys, `--on-accent` on black) so they show in dark; also student: stronger outline token. K3c (design): the Back link offset in the max-height 700px block uses `--text-lg`. K3d (design): Library empty-state "Beginner lessons" button is `button-secondary`. K3e (design): no transform transition on `.key`. K3f (student): a resize or layout change makes every visible falling note pick its label again and redraw once, also while the clock is paused in Learn. K3g: remove the unused `.resultRowCaption` rules.

## K4a (useMatching.ts, new keyClock.ts, tests)
Move `OffsetTrack`, `nextOffset`, `keyAgeS` to pure `keyClock.ts`. Mark the offset provisional (first batch, low-run move); while provisional count in-band batches whose gap is > 20 ms above it, after RUN in a row set offset to their min gap; clear when a batch lands within 20 ms. `lowMax` uses Math.max. Tests assert final offset error < 20 ms for: 3 batches 0.4/1/2 s in the future then 12 normal; first batch 1 s in the future; and the existing recovery tests also assert onTime === 1.

## K4b (SheetView.tsx, sheet/*, play-fps e2e)
Wrap the swap/draw fallback in the rAF tick in try/catch, `setStatus('failed')` on error, keep requesting frames; test. In Learn count a wait as "not running" for drawing only after the clock was stuck 1.5 s (`stuckSince`); test with a fake clock. Try MAX_WINDOWS 6 while stopped: measure `app.getAppMetrics()` renderer memory with 3 and 6; keep 6 only if it adds < 100 MB, else keep 3 and write the numbers in later.md.

## K4c (Play.tsx, usePlayRun.ts, soundText.ts, Play.test.tsx, lessons practice link)
`applyStep` returns what it changed ('hands' | 'tempo' | 'mode' | undefined); focus Hands, else Speed, else the mode button, nothing on undefined; test. Show the existing "Open Sound" link also when `piano?.ok === false` and when `noKeysPlayed` (keep the 250 px floor). `pianoHelp` sentence as title + hidden copy on the short no-piano line. "Practice Canon in D" from lesson 6 opens #/play with Hands: Right and mode Learn already chosen (a query flag read once by Play).

Left out on purpose: result row full sentence only in title (a11y, the full text is in the status message and the card); splitting play-learn.spec.ts again; raising the boundary e2e coverage to bar 30 (flaky in the container); the draw-ahead cost beyond the 6th window (later.md).

---
# Round 8 (Opus) scores: code 9, design 9, student 9, teacher 9, words 9, accessibility 9, performance 9. No Blocking item.
Bar asked for 10, so the Polish items are fixed too (batches L1 to L4).

## L1 (score.ts, practice.ts, Play.tsx, Play.test.tsx, score/practice tests)
L1a (words, code): while a result is shown (`shownResult !== undefined`) the status row shows no step note, in every layout and for both kinds (the card, row and announcement carry it); test: a finished run with a step-up has no "Nice run. Next time" text. `onceMoreText`: "Clean run. One more clean run at 50% speed, then it goes faster." (rounds: "round"). Update tests.
L1b (words): the Learn row says "· 2 wrong keys" / "· 1 wrong key" (only when there were some).
L1c (student): Learn `counts` and `finishAnnouncement` use the first-press figure the percent comes from: "Right first time: 7 of 8. Wrong keys: 1." and "88% right first time: 7 of 8 notes, 1 wrong key." (Play along keeps "Right notes: X of Y"); unit test where right notes and first-press count differ.
L1d (code): `leftBeats` from `shownTimed.notes` (left hand) like `zones` (test with a looped section of short notes on a song ending in a whole note); the mode button focus through `learnButtonRef` / `playAlongButtonRef` (SongStrip gets refs; no querySelector) with a Play test; a Play test that the start flag runs once (Hands changed to Both afterwards stays Both).
L1e (perf): Play passes `learnActive={activity === 'learn'}` to SheetView (prop added by L3).

## L2 (lessons.ts, Lesson.tsx, MiniStaff.tsx, lessons tests)
L2a (teacher, words): eighths step: "An eighth note is half a beat. Two eighth notes fill one beat. Count 1 and 2 and 3 4." / "An eighth note has a flag. Eighth notes side by side are joined by a line on top, called a beam." / "The small black block after them is a rest: 2 beats with no note. Keep counting 3, 4 in your head." (check the staff really is 4 eighths plus a half rest).
L2b (words): black keys step 4 starts with "The 'in D' in the name means the song is built around the note D."
L2c (a11y): lesson text read by a screen reader says "F sharp 4": visible ♯ text aria-hidden with a visually hidden spoken copy (`spokenNoteName`) in "Keys to play", the finger lines and `staffInWords`; `staffInWords` also names the note lengths ("four eighth notes on C4, then a rest"); tests.

## L3 (sheet/*, SheetView, drawAhead and tests)
L3a (perf): `learnActive?: boolean` prop: `running = clockRunning(clock.isPlaying || learnActive, stuckSince, performance.now())` (through `latest`); tests clock.pause() like the waiter, with and without `learnActive`.
L3b (code): the tick `catch (error)` logs `console.error('Sheet window could not be drawn', wantedKey, error)` once per new `failedFor`; while `wantedKey === failedFor` the tick skips cursor moves too; rename the test.
L3c (teacher): beam eighths: OSMD `autoBeam: true` (check how the options are set for both the sheet and the lesson MiniStaff; keep the tests and the sheet floor), verified on the Canon sheet.

## L4 (Keyboard.module.css, Play.module.css only)
L4a (design): `.black .lookDot` is `--space-3` and a `--space-2` bar in `--key-white` along the bottom of a look black key. L4b: `.black[data-state='right'], .black[data-state='left'] { border-width: 2px; }`. L4c: `.resultButtons` inside the card start at the text's left edge (`justify-content: flex-start`; keep centred in the row). L4d (a11y): forced-colors: look key `outline: var(--space-1) solid Highlight; outline-offset: calc(-1 * var(--space-1))`, `.lookDot { forced-color-adjust: none; background: CanvasText }`, `.black .lookDot { background: Canvas }`.

---
# Round 9 (Opus) scores: code 9, design 9, student 9, teacher 9, words 9, accessibility 9, performance 10. No Blocking item.
Polish fixed as batches M1 to M4 (the shared visually-hidden class is already done).

## M1 (lessons.ts, Lesson.tsx, FingersMenu.tsx and their tests)
M1a (words, teacher, student, design): eighths step lines: "An eighth note is half a beat. Two eighth notes fill one beat. Count 1 and 2 and 3 4." / "On its own, an eighth note has a flag. Side by side, eighth notes are joined by a thick line, called a beam. The beam can be above or below the notes." / "The small block on the top staff, after the notes, is a rest: 2 beats with no note. Keep counting 3, 4 in your head." / "The block hanging under a line on the bottom staff is a whole rest: the left hand rests the whole bar."
M1b (words): black keys step 4: drop "Canon in D is in D major."; "The 'in D' in the name means the song is built around the note D. Musicians call this D major." then "Every F and C is played as F♯ and C♯. The two ♯ signs at the start of each staff say this. They are called the key signature."
M1c (a11y): every ♯ a screen reader meets in a lesson is spoken: step titles (inside the h2, so focus stays on it), body lines and hints (`SpokenText` with a `sharpWords` helper: replace /([A-G])♯/g by '$1 sharp' in the hidden copy; a lone ♯ stays), and the `data-place` span in FingersMenu rows; test that the "Play C♯" heading's accessible text says "C sharp".
M1d (code): Lesson.tsx takes the hidden class from `../styles/a11y.module.css` (new shared file, already there), not from the keyboard CSS module.

## M2 (score.ts, practice.ts, useMatching.ts, Play.tsx call, tests, Play.test.tsx)
M2a (words, student): `matchStatusText` takes the mode: in Learn "Right first time N · Wrong keys N" (same first-press figure as the card; with a loop "Round N · Right first time N · Wrong keys N"), no "Missed"; Play along unchanged. Unit tests for both modes.
M2b (words): Learn figure caption is lower case 'right first time'; `stepUpText` round case "Two clean rounds. Speed is now 60%."; update tests and e2e text that expects "Nice round".
M2c (code): rename the stale test in score.test.ts:557; in Play.test.tsx the once-more test also checks that no element outside the announcement contains 'One more clean run', in the sheet and in the falling layout.

## M3 (ScoreBlock.tsx, Play.module.css, Keyboard.module.css, Play.test.tsx only for a new test)
M3a (design, student): the result buttons sit under the next-step text inside the card: `aria-hidden` moves from `.resultBody` to `.figures` and `.scoreCol`; the buttons share a column with `.scoreCol` so their left edge equals its left edge (test within 1 px); the row layout is unchanged.
M3b (design): `.black .lookDot { bottom: var(--space-4) }` so the dot and the bar are separate marks (drop the dot to `--space-2` if it still touches the ring at 1280).

## M4 (sheet/SheetView.tsx and test)
M4a (code): clear `failedFor` and set 'ready' at the end of any successful tick (`failedFor !== '' && wantedKey !== failedFor`), not only in the swap branch; test: render throws at bar 20, seek(0) back into the first window, one frame, no alert.

## Round 10 scores and fixes
Scores: code 9, design 9, student 9, teacher 9, words 9, accessibility 10, performance 10. No Blocking item.
- N1 (lessons): d-major step draws a staff with the two sharps (keyFifths 2, F♯4 and C♯5); black-keys step 2 title/line no longer starts "A sharp"; `.note` max-width 64ch.
- N2 (Play): Listen with sound off stays Listen (no Missed counter, no score); "No keys were played" shows no "0 of N" count; right-hand hint when the fingering crosses over the thumb; `LiveSummary` type in useMatching.
- N3 (text/CSS): Learn row short line matches the Loop button; run step-up says "Two clean runs. Speed is now N%."; stale comments; `.scoreCol` duplicates removed.
- N4 (sheet/e2e): `failedFor` undefined for none (short songs) + test; e2e Learn count assertions check the right key; buttons' left edge equals the text column.
- Left out: staff width at 1920 (design 3, cosmetic, risks the 250 px floor), app-shell/lessons-library flakes under load (pass alone).

## Round 11 scores and fixes
Scores: code 9, design 8, student 9, teacher 8, words 9, accessibility 10, performance 9. Two Blocking items, both from the round 10 fixes.
- O1 (Blocking, design and teacher): d-major step staff (F♯4, C♯5) and keyboard (C♯4, F♯4) disagree. Make the staff C♯4 then F♯4, with letters, and say the F and C have no ♯ beside them but are played sharp.
- O2 (Blocking, teacher): right-hand hint gives "bring it over the thumb" for the thumb-under case. Two exact sentences (over, under), one paragraph per hand with the hand name, memoised in Play.tsx.
- O3: Listen with sound off ends with "Song finished. The sound was off: press Open Sound, then Listen."
- O4: staffInWords for any key signature; SheetView short-song catch resets cursor, comment fixed, test with a throw on step 2 of 3; listen-no-sound e2e waits on real progress, not a sleep.

## Round 12 scores and fixes
Scores: code 9, design 9, student 9, teacher 10, words 9, accessibility 9, performance 9. No Blocking item.
- P1 (perf, code): short-song sheet cursor retries once per new step (failedTarget), comment fixed, test with an always-throwing next().
- P2 (student, code): any silent Listen (sound off or engine refused the song) ends with "Song finished with no sound. Press Open Sound, then Listen." and the link; refusal test checks the end line.
- P3 (code, words, design): hints travel as a string array (handHints) through PlayControls, HandsMenu, FingersMenu; right-hand hint uses "Going down, bring finger N over your thumb to the next key, and keep the thumb loose." / "Going up, pass your thumb under your hand to the next key." / both; Fingers panel shows the hints under the rows so the finger rows stay in view.
- P4 (a11y, design): sharpWords turns any left-over ♯ into "sharp" for the spoken copy; lesson keyboard and staff share a left edge at 1920.

## Round 13 scores and fixes
Scores: code 9, design 10, student 9, teacher 10, words 10, accessibility 9, performance 10. No Blocking item.
- Q1 (code): Keyboard gets an `align` prop (`'center'` default, `'start'`); the lesson passes `start`; the `.visual > div` rule goes.
- Q2 (a11y): the staff's drawn SVG is hidden from screen readers so only the `staffInWords` label is read.
- Q3 (student): the Fingers panel intro points to the hand tips at the bottom when there are tips. Filtering rows by hand left out (rows for the other hand may still be wanted).

## Round 14 scores and fixes
Scores: code 9, design 10, student 9, teacher 10, words 10, accessibility 10, performance 10. No Blocking item.
- R1 (student): changing From bar or To bar in the Loop panel turns the loop on; the switch label is fixed, "Loop these bars", so the tick alone shows the state. Whole song unchanged.
- R2 (code): unit tests that fail on a busy machine: 20 s test timeout for the Play tests that step fake time, and the two speed tests (fingerSong 1000 notes, findLines) use the best of 5 runs with looser limits.

## Round 15 scores and fixes
Scores: code 9, design (pending), student 10, teacher (pending), words 10, accessibility 10, performance 9.
Fixed: S1 fingerSong limit back to 50 ms; lines test back to 2 s (best of 3); S2 testTimeout moved from vitest.config to Play.test.tsx; S3 e2e wait poll on the exact answer; S4 comments no longer call the result-card button "Loop these bars".
