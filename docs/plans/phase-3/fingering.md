# Phase 3 task 7: Auto fingering, editable
Goal: every note Bar must play has a finger number he can trust. Printed fingers are kept; the others are suggested; Bar can change any suggestion and his choice is remembered.

Decisions (lead):
- **No Python helper.** The phase file says "in the Python helper", but no helper exists yet and bundling Python into the Windows installer cannot be checked here. The algorithm is pure TypeScript in `src/shared/fingering.ts`, tested with vitest, so it runs in the screen code and in tests. The Python helper stays for phase 3's later vision work if it is ever needed. This is noted in the phase summary for Bar.
- Rules, per hand, simple and teachable (a beginner method, not a concert one): a hand has a position of five fingers; moves between neighbouring notes minimise a cost. Dynamic programming (Viterbi) over the notes of one hand in time order, with chords handled as a group (a chord of n notes uses n distinct fingers, thumb on the lowest for the right hand and on the highest for the left, pinky on the other end).
  - Right hand: a higher pitch normally takes a higher finger. Left hand is the mirror (finger 1 is the thumb, which sits on the higher side for the left hand).
  - Cost of stepping from note a (finger fa) to note b (finger fb), d = semitones moved in the hand's direction: the finger distance must fit the interval (a 1-semitone to 2-semitone step wants adjacent fingers, a third wants a finger gap of 2, up to a fifth: gap 4); a mismatch adds a penalty; crossing (thumb under, or a finger over the thumb) is allowed only for steps of 2 semitones or less and costs a lot; repeating the same pitch should keep the same finger (free); leaps beyond a fifth cost a "hand move" penalty and any finger is allowed afterwards; avoid finger 4 and 5 on black keys slightly; avoid thumb on a black key slightly; start and end fingers are free.
  - Notes shorter than a rest gap (next note starts more than 2 beats after the previous ends) restart the position: no cost between them.
- Output: `suggestFingering(notes): Map<noteId, Finger>` for notes of ONE hand; `fingerSong(song, overrides)` returns a new song where each note has a finger: printed stays (`fingerSource: 'printed'`), then `overrides` (user, `'user'`), then suggested (`'auto'`). The suggestion for a hand is computed on all of the hand's notes with printed/user fingers fixed as constraints (so the suggestion fits around them).
- Edits: `fingers:<songId>` in localStorage, a map noteId -> finger 1..5, loaded and saved with injected storage (try/catch, bad data = none), same style as `hands.ts`.
- UI: a "Fingers" button in the Play header area opens a panel (same pattern as HandsMenu/LoopMenu: aria-expanded, Escape and focus-out close it, 44 px hit areas) with a bar chooser (previous/next bar, "Bar 3") and a list of the bar's notes: "Right hand D4" and a native select "Finger" 1..5 with the current finger; changing it saves and the keyboard/falling notes update. "Reset this bar to suggested" button. The select shows "(printed)" text in the option name when the finger came from the sheet; printed fingers can be changed too (his choice wins).
  - Room is tight: if the header does not fit, Tempo + Hands + Loop + Fingers merge into one "Practice" menu row; the falling area must stay >= 240 px at 1024x640 and not worse than main at 110% zoom.
- Where fingers show: the notes carry `finger` already (`songNotesInSeconds`), so the existing falling-note label and Learn use them. Task 8 adds finger numbers on the keyboard.
- Scanned songs without fingers get suggestions; MIDI/MusicXML too. Songs are not rewritten on disk; fingers are computed when Play loads the song (cheap, memoised on the song and overrides).

## S1 The algorithm (builder-plus, hard: true: fingering)
Files: `src/shared/fingering.ts`, `src/shared/fingering.test.ts`. Tests first: C major five-finger scale up and down (right hand 1 2 3 4 5, left hand 5 4 3 2 1 going up from C3), the same note repeated, a chord triad (right: 1 3 5; left: 5 3 1), a leap, a thumb-under crossing in a full C major scale (right hand 1 2 3 1 2 3 4 5), black key avoidance, the first Canon in D bars (left hand D3 A3 B3 F#3 ... gets distinct sensible fingers, never finger 0 or 6), fixed (printed) fingers are kept and the rest fit around them, empty input, one note, notes unsorted, two notes at the same time in one hand (chord), long songs run fast (2000 notes under 200 ms).
Acceptance: vitest on the file, typecheck, lint.

## S2 Song and edits, pure (builder)
Files: `src/shared/fingering.ts` (add `fingerSong`), `src/shared/fingers.ts` + test (`loadFingers`, `saveFingers`, `setFinger`, `clearBar`). Tests first; follow `hands.ts` style.
Acceptance: vitest, typecheck, lint.

## S3 Play and the Fingers panel (builder-plus, hard: true: touches the live Play screen)
Files: `Play.tsx` (+css), new `FingersMenu.tsx` (+test), small helpers in `playState.ts` if needed. `PlaySong` computes `fingerSong(song, overrides)` once (useMemo) and uses it for `timed`, so falling notes, Learn and the keyboard see the fingers; changing a finger updates them without restarting a run.
Acceptance: unit tests, typecheck, lint, build, existing e2e still pass, layout numbers reported.

## S4 e2e and tick (builder)
`e2e/app.spec.ts`: open the Fingers panel with the keyboard, see a finger on the first note of the sample, change it, leave and come back, it is remembered; the panel button is 44 px; `FINGERS_SHOTS` screenshots light and dark. Tick task 7 and note the Python decision in `docs/reviews/phase-3/later.md`.

## Log (builders and verdicts)
- S1 (algorithm): builder-plus, 3 tries. Verifier: FAIL, FAIL, PASS.
- S2 (song and edits, pure): builder, 1 try. Verifier: PASS.
- S3 (Play and the Fingers panel): builder-plus, 1 try. Verifier: PASS.
- S4 (e2e and tick): builder. Verifier: pending (not yet checked).
