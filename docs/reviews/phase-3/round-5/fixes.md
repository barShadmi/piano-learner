# Round 5 fix list (all Polish; goal: 10 from every reviewer)

Out of scope (hard limits or other phases): Python helper, SQLite history, backing track in Learn, Listen loop-join gap, anything in `native/`, `src/main`, `src/preload` (so the engine-event-age idea of the performance reviewer is NOT done; only judging each key press by its own event time inside a batch), merging all "back" buttons into one style, merging the lesson "Well done" step into the done card.

## Batch E: code (files: usePlayRun.ts, score.ts, tempo.ts, practice.ts, useMatching.ts, Play.tsx, ScoreBlock.tsx, local settings types, FallingNotes.tsx)
E1. Bug: the next-step line says "once more to step up" when the streak was reset by a hand tempo change. Make the decision ONE typed value (`StepNote`), produced in one place; `nextStepText` takes it instead of `streak`; remove the two sentence compares (Play.tsx ~178, score.ts ~213). Test: change tempo during a run, finish clean, the card does not say "to step up".
E2. One `startFresh({keepStreak})` helper replaces the 7 copies of the new-run reset in usePlayRun.ts.
E3. One `applyStepUp(...)` for run and round.
E4. `nextStepText(result)` and `finishAnnouncement(result, stepNote)` take a `RunResult`, not positional args.
E5. Delete dead `LEARN_RESTART_OFFSET_S` (move tests to `learnRestartOffsetS(DEFAULT_WINDOW_S)`); merge `wentWell` into `roundWasClean` as one documented rule.
E6. Fix the `active` comment in useMatching.ts. Delete the six `*Storage` type aliases; use `SettingStorage`.
E7. Split usePlayRun.ts (602 lines) into `useListenEngine.ts` and `useLoopRounds.ts` (each under about 250 lines); usePlayRun keeps the run. Play.test.tsx unchanged and green.
E8. Split the 370-line effect in FallingNotes.tsx: per-note drawing into `falling/drawNote.ts`, theme/font setup into `falling/pixiSetup.ts`. No change to frame loop timing.

## Batch F: lessons (files: src/shared/lessons.ts, Lesson.tsx, MiniStaff, Lessons.module.css, lesson tests, e2e lessons)
F1. New lesson 6 "Black keys and sharps" after `beats`; the Practice Canon button moves onto it. Steps: black keys come in groups of 2 and 3; a sharp is the black key just right (play F then F#, in-order [65,66]); C# [61]; "Canon is in D major: every F and C is played as F# and C#"; D major five-finger position D E F# G A with fingers 1 to 5 (in-order [62,64,66,67,69]).
F2. "Four steady beats": keep press times; after 4 presses pass only if each gap is within 25% of the median and the median is 0.4 to 1.5 s; else "Keep the gaps even. Count out loud and try again." and reset. Unit tests: even, rushed, dragged.
F3. Two-staffs step "On a line or in a space": light E F G A (show notes 64,65,67,69, right hand, fingers 1 to 4), MiniStaff prints the letter under each note, play in-order those four; add a bass-clef step (G2 on the bottom line, A2 in the first space).
F4. Beats lesson text: "The 4 over 4 at the start means 4 beats in each bar. A bar is the space between two upright lines." Put the bar sentence before "It fills a whole bar."
F5. Posture step: add "Sit so your forearms are level with the keys and your elbows are a little in front of your body. Keep your feet flat on the floor."
F6. `wrongKeyHint` names the key: any-of steps "That was D4. Middle C is the white key just left of the two black keys."; in-order steps "That was E4, not C4. Start again from the first key."
F7. Words in lessons.ts: list summary "Learn which staff each hand reads."; swap to "Each set of five lines is called a staff. Piano music has two staffs, joined together."; bass clef "The sign like a backwards C with two dots, at the start of the bottom staff, is the bass clef."; "Many songs start from this position."; add the sharp line next to the octave note: "♯ (sharp) means the black key just right of the white key: F♯ is the black key right of F."
F8. Lesson keyboard passes `fingers` (Map from `step.show.fingers`) so keys read R1 R2 R3 / L5 L4 ...; steps with no `show.notes` hide the keyboard and let the text use the full width.
F9. `Lessons.module.css` `.panel` gets `box-sizing: border-box` (Back link lines up).

## Batch G: Play screen (files: Play.tsx, PlayControls.tsx, SongStrip, HandsMenu.tsx, FingersMenu.tsx, LoopMenu.tsx, playState.ts, soundText.ts, noteName.ts, layout.ts, score.ts compactCounts, falling/label.ts, Play.module.css)
G1. Sheet layouts in Learn: build `lit` from `waitForKey.waitingFor` while holding, with hand and finger, as in Falling notes.
G2. `waitingText`: "Waiting for you: F♯5 (right hand, finger 3)." from `fingeredTimed`; chords "D3 (L5) and F♯3 (L3)".
G3. Use ♯ everywhere Bar sees a note name (noteName.ts, soundText.ts).
G4. HandsMenu disables a hand with no notes in the song (title "This song has no left-hand notes"); useMatching with 0 notes shows "No notes for this hand in this song" instead of "0 of 0".
G5. Early press (`ok && !counts`): status line "A bit early: wait until the note reaches the keys." (short, once).
G6. Loop button label from the range ("Loop bar 6", "Loop bars 3 and 4"); the slip line says "Most slips in bar 6 (the 6th group of 4 beats)" style wording only where the beats per bar are known; plain "bar" otherwise.
G7. Words: legend "· Faded = {hand} hand (not practicing)"; short piano lines with a next step ("No piano found. Check USB and power." / "Can't reach the piano. See Sound."); Fingers panel text ("Pick a finger for any note. The falling notes and the keyboard show your choice."), rows "Note N: pitch" with the hand as a heading per group, finger options "1 thumb ... 5 little"; `compactCounts` says "Wrong keys N"; tempo label "Speed 50%" with "Speed is already at the top/bottom" and step-up box "Speed up after 2 clean runs" (update every test and e2e locator); drop the repeated "waits for you" (Learn button label "Learn").
G8. Notes + sheet legend: one wording in both layouts, one line at 1024x640: "Blue = right (R) · Orange = left (L) · Top staff = right, bottom = left".
G9. Practice group frame (1 px border, radius, "Practice" label at text-sm); the chosen layout radio looks like the chosen mode button (accent fill); disabled no longer looks like selected.
G10. Fingers panel anchored to the right edge of the stage; outline the falling note of the selected row if cheap.
G11. Finger digit on short notes: `chooseLabel` draws the digit above the box instead of falling back to the stripe.
G12. Result card fades in with the global reduced-motion guard.
G13. "Right first time" counts notes whose first key press was right, divided by all notes; "Wrong keys" stays the press count.

## Batch H: teaching rules (files: score.ts nextStepText, usePlaySettings.ts, ScoreBlock.tsx, Play.tsx, fingering.ts)
H1. The next-step line is a button that applies the step: "Try the left hand at 50% speed" (hands, mode and tempo set together, streak reset), "Play along at 50% speed". Test: tempo is 50 after the button.
H2. Hands Both and under 60% right: "Try one hand first." with the button setting Hands: Right.
H3. Twinkle fingering: right hand 1 1 4 4 5 5 4 | 4 4 3 3 2 2 1; left hand ends without crossings (5 5 1 1 ... 3 3 4 4 5). A step down must not use a higher finger unless there is no room. Tests for both hands (last finger 1 right, 5 left).
H4. Canon left hand: when the left-hand zone spans more than 12 semitones, a hint line "Left hand: let go of each note as you play the next and move your hand up. You do not need to hold them."

## Batch I: accessibility and performance
I1. Focus moves to the Loop header button after "Loop these bars".
I2. Arrow keys, Home and End on the Loop and Fingers steppers.
I3. Fewer live regions: remove `role="status"` from tempo value, loop value, Fingers bar value, step note; put values in button names; add the step note to the main status; at most 2 `[role="status"]` on Play.
I4. Judge each key press by its own event time inside a batch (`at - (lastEv.timeUs - ev.timeUs)/1e6 * clock.speed`). Unit test with a fake clock.
I5. SheetView: cache the wrap rect (refresh in ResizeObserver). Draw the next OSMD window ahead in `requestIdleCallback` into a second host and swap at the boundary; the tick does only cursor steps.
I6. fps check: record `data-max-frame-ms` in FallingNotes; assert every fps sample and max frame gap (50 ms, env `FRAME_GAP_MAX`); a case with a song over 24 bars in Notes + sheet across a window boundary; `FPS_MIN: 55` set in ci.yml.
I7. MIDI import error: "This file could not be read as MIDI. Try another file ending in .mid, .musicxml or .mxl." (src/main/import/midi.ts is import code, not audio).
I8. Screenshots of Learn runs with slips (1024x640 and 1280x800, falling and both, light and dark) and full-window zoom 110% shots into round-5/states.
