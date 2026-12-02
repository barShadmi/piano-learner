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

## From the review board (rounds 1 to 4), still open
Done in the polish (PRs 38 to 41): the Play.tsx split, one localSetting, the header, result card, panels, sheet strip, faded notes, zone chips, lesson keyboard, best run 80% rule, two clean rounds to step up, tempo-aware hit window, run feedback with "Loop these bars", fingering fixes, more lessons, the words fixes, one Pixi app, clock ceiling, memo, OSMD window, fps check.
Not done, needs other phases or the engine: the Python helper (fingering stays TypeScript), best runs and lessons progress in SQLite (phase 5/6), the other hand as a backing track in Learn and Play along (engine pause support), the small gap at each loop join in Listen (engine restarts the song).
Still open, all Polish:
Code: `usePlayRun.ts` is about 620 lines (split into Listen engine, loop rounds, rest) and repeats the new-run reset in several places; one `applyStepUp` for run and round; dead `LEARN_RESTART_OFFSET_S`; `wentWell` still allows 1 wrong key per 10 notes though only `roundWasClean` uses it; step note as a typed value instead of a string compare.
Design: Fingers panel still sits on the lanes; finger numbers missing on short notes in Notes + sheet; Back link edge on the lessons list; lesson keyboard shows R/L not finger numbers; explain-only lesson steps show a large empty keyboard; next step as a button; visible Practice group; fade for the result card; screenshots of a Learn run with slips.
Student: the waited key is not lit and has no finger in the Sheet layouts; "Waiting for you: D3." has no finger; the sheet notes in the two-staffs lesson have no letters; the beats step does not check steady timing; "#" and the sharp sign mixed; the Hands menu offers a hand with no notes in the song; "Right first time" counts key presses, not notes.
Teacher: a lesson on black keys before Canon; open-hand note for the Canon left hand; Twinkle last note; tempo stays at the last value when Bar follows the ladder (set 50% for the next step); "try one hand first" after a weak both-hands run.
Words: octave and "bar" explained in lessons and the Loop panel; Fingers panel wording; Play screen piano line without a next step; "Faded = left hand" reason.
Accessibility: focus after "Loop these bars"; arrow keys for the Loop and Fingers steppers; fewer role=status regions (tempo value, piano line); Learn finish message could tie the percent to the counts further.
Performance: OSMD window redraw during a run (do it ahead in idle time); judge key presses by event time, not arrival time; fps check asserts the median only and CI sets no FPS_MIN.
Data: best runs live only in localStorage; move them with lessons progress to SQLite in phase 6 and give the key a version. Old `score:<song>:<mode>` keys are ignored since the per-hands change, so earlier best runs on a dev PC are lost.

## From round 5/6
- The idle OSMD render still costs one 80-110 ms frame gap about every 8 bars in songs over 24 bars; a real fix needs OSMD to render in a worker or in smaller pieces.
- Sheet windows kept drawn while stopped: MAX_WINDOWS is 6. Measured with a 120-bar song in Notes + sheet (renderer working set, xvfb): 3 windows about 204-212 MB, 6 windows about 242 MB (+30 to 38 MB, under the 100 MB limit). Drawing ahead beyond the 6th window is not done.


## Done after the gate (PR 43)
- Best runs, settings and lesson progress now live in SQLite (`pianolearner.db`); every finished run is saved too (phase 5 charts it).
- Listen loops inside the engine: no gap at the loop join. From round 2 a loop that starts before bar 1 begins at 0 (no 2 s lead-in).
- The other hand plays as a backing track in Learn (segment per step) and Play along.
- The Python helper is built and bundled (phase 4 task 1). Fingering stays in TypeScript on purpose.

## Left from PR 43
- Learn backing: a step done early starts its segment 20 to 40 ms late; a tempo change during a hold cuts a ringing note; the other hand's notes on the very last step of a Learn loop round do not sound; the sound state is asked once per run.
- A Listen round can in theory be counted twice when the 1 s position check lands exactly on a wrap with more than 20 ms drift (low risk).
- Learn backing: a tempo change in the middle of a hold restarts from the clock, so notes between the step and the clock are skipped.
- A Learn backing note that crosses the next step rings until Bar plays that step, then is cut.
