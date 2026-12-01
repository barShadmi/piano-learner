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
