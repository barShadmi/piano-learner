# Phase 3: leftovers (Polish, not Blocking)

## From task 1 (beginner lessons)
- On the "Middle C between the staffs" step at 1280x800 the Next button is below the fold (page about 1000 px tall); it scrolls and the step heading takes focus, but a two-column layout or a sticky Back/Next bar would be better.
- The staff box on a lesson step is full width around a drawing about 250 px wide.
- A wrong key in an in-order lesson step only resets the count ("0 of 3"); a short "that was not the key, start again" hint would help.
- The lessons keep progress in the browser storage of the window (`pianoLearner.lessons.v1`); phase 5 should move it into the history database.
- The Library header now has a "Beginner lessons" link and the empty message has a second one.

## From task 2 (live note matching)
- A short note's missed "✗" is never visible on the falling note: the note ends (leaves the screen at the keyboard line) at the moment it becomes missed, about 0.3 s after its start. Only long notes show the "✗". The status count ("Missed N") still includes every missed note.
- Task 2: the hit ✓ is also not drawn on very short falling notes (about 30 px tall with a hand label); the key badge and ring still show the hit.

## From task 3 (wait-for-key mode)
- Measured on Play at 1024x640: the falling area is 241.6 px at 100% zoom and 193 px at 110% (the window then has 582 css px of height; the keyboard takes 30vh). The 240 px rule only holds at 100%. This is the same on main (195 px at 110%).
- At a window of 1100x640 the falling-notes area is tighter than at 1024x640, and with one more zoom step (+1) the Play controls wrap and the area falls under 240 px. The 1100x640 case is the same on main. At +1 zoom the fourth/fifth button makes the row wrap: about 101 px with Learn against about 140 px on main, so Learn costs about 39 px there. The Play layout should get a smaller-window pass.

## From task 5 (one-hand mode)
- In Watch and Learn the app does not play the other hand as a backing track: Learn stops and waits, and that needs engine pause support. "Other hand: Hear it / Mute it" works in Listen only.
- The sheet view does not fade the other hand.
- When both hands sound the same pitch at once, `SoundingTracker.byPitch` keeps only the first hand; if that is the faded hand, the key is not lit.
- Faded notes are told apart by lower opacity, no label and the legend text; there is no shape cue (for example a dashed edge).

## From task 6 (loop a section)
- In Listen there is a small gap at each join of the loop, because the engine song is stopped and started again at the section start.
- A perfect Learn pass never shows "Hit 16": the counts reset with the next pass, so only the step-up line ("Nice pass. Next time: ...") shows how the pass went.
- Arrow keys do nothing in the loop menu; the steppers and the switch are buttons and a checkbox (Tab and Space/Enter only).
- The Play header is crowded (Tempo, Hands, Loop and the way back, with the title cut to a few characters at 110% zoom). A single "Practice" menu is worth a design pass.

## From task 7 (auto fingering, editable)
- Fingering is pure TypeScript (`src/shared/fingering.ts`), not the Python helper. No helper exists yet, and bundling Python into the Windows installer cannot be checked yet. The task title still says "Python helper"; the phase 3 summary for Bar must say it is TypeScript.
- Known first-version gaps in the suggestions: Bb and Eb major scales, harmonic A minor, chromatic runs, the thumb under finger 5 after leaps in random tunes, and E major for the left hand going down.
- Changing a finger restarts the falling-notes canvas (the notes are drawn again with the new finger; the song clock is not affected).
- Task 8 (finger numbers on the keyboard and falling notes) must read the fingered notes (`fingeredTimed` in Play), not `timed`, or it shows the printed or missing fingers and ignores Bar's choices.

## From task 8 (finger numbers and hand zones)
- The zone letters ("R", "L") are small (about 9 px caps), so they are hard to read at a glance on a small window.
- `fingerByPitch` leaves a pitch out when the first note of that pitch has no finger, so a later finger for the same pitch is not shown.
- The zones show the whole song, or the loop section when the loop is on, not just the notes near the playhead.

## From task 9 (score per run)
- The score ignores tempo: the best line only shows the tempo it was played at (`at 70%`), and a faster run does not beat a slower one.
- Watch is the only mode with timing. Learn shows only the right-note score and the words "Learn waits for you, so timing is not scored."
- "Press Listen to hear it again" is hidden while a score shows, so the score block has the room.
- No score for loop passes: while a loop is on, only the pass line shows (Hit, Missed, Wrong keys).
- Scores are not yet a history list. The best run per song and mode is kept, but the list of every run belongs to the phase 6 progress screen.
- After a finished run no mode button looks pressed (`playState.ts` lights none in the finished state), so Listen looks selected on the finished screen. Pre-existing from before task 9.

## From task 10 (layouts: falling notes, sheet, or both)
- In Both the sheet strip is small: about 97 px tall at 1024x640 and 67 px at 110% zoom. It scrolls inside its box, so a bigger window shows more of the music.
- The Both legend is shortened to the falling legend plus "Sheet above: top staff = right, bottom = left". It still has to fit the legend's room at 1024x640 without wrapping; check this again if the wording changes.
- The falling area at 110% zoom in the Falling layout is 194.9 px, as before this task (the 240 px rule still only holds at 100%).
- Both works best in a tall window (about 900 px or more): a whole grand-staff system needs about 200 px for the sheet plus 120 px or more for the falling notes. Idea for the review board: a hint "Both works best in a taller window" under about 800 px.

## From the review board (rounds 1 and 2), not yet done
Code: split `Play.tsx` (now ~984 lines) into `usePlayRun` / `usePlaySettings` and small components; one `restartListen` and one `finishRun`; move `TimedNotes` and the pure practice rules from `screens` into `src/shared`; one `localSetting.ts` for the six storage copies; `useLatest` hook; derive `EARLY_S` and the 0.25 gap from `DEFAULT_WINDOW_S`; split `e2e/app.spec.ts` and replace fixed waits; add tests for tempo or hands change in Listen and for Pause/resume in Learn.
Design: header regroup (Practice cluster, quiet Back, full title); score result block with more visual weight and a "New best" icon; Fingers panel should not cover lanes and keys, and rows labelled "Bar 1, note 1: D3"; sheet strip in "Notes + sheet" needs a hint or bigger minimum height below ~900 px; faded other-hand notes need a shape cue; zone chips bigger and a visible fill for the R zone on dark; lesson keyboard zoomed to the lit keys and a narrower lessons list; title text for disabled Pause and tempo "+"; mode hint closer to the mode buttons.
Performance: reuse the Pixi app when notes or loop change; render only a window of bars in OSMD; give the wait-for-key clock a ceiling; memo the three menus and SheetView; add an fps check in Learn and in "Notes + sheet".
Teacher: best run needs a minimum right-note percent before it counts as "New best" (a fast sloppy run now beats a slow clean one); step up only after two clean rounds; fingering cases (repeated key gets two fingers, broken-chord arpeggios, Canon left hand D3 A3 D4 all get finger 2, flat-key scales, chromatic); lessons on hand shape, clefs and note reading, beats and note lengths, and feedback for a wrong C; run feedback ("Clean run", bars with most slips, "Loop these bars"); tempo-aware hit window.
Words: "The piano could not be checked." needs a next step; octave numbers (D3) unexplained; internal "pass" names; last lesson has no "Practice Canon in D" button; "Keys down" still shows after a run; the layout switch has no visible "Show:" label (dropped to keep the falling area at 241.64 px).
Accessibility: show the full title; recompute menu panel top on resize; test with NVDA whether the counts line (`aria-live="off"` inside the status) is read out; stepper arrow keys.
Data: best runs live only in localStorage; move them with lessons progress to SQLite in phase 6 and give the key a version. Old `score:<song>:<mode>` keys are ignored since the per-hands change, so earlier best runs on a dev PC are lost.
