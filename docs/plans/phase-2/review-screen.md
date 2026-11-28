# Phase 2 task 6: review screen

Goal: after reading, Bar sees each line's picture beside the notes Claude found, fixes mistakes by clicking or by playing the right key on the P-121, hears his fixes, and saves the song to the library. Route `#/scan/<id>/review` (the "Next: check the notes" link on the Read screen, hidden until now, shows when at least one line was read). All steps `hard: true` except step 4 UI polish, built by builder-plus.

Interaction design (lead, from the interaction-design skill):
- Posture: sovereign for a few minutes. No pop-up questions: every change has Undo/Redo (Ctrl+Z / Ctrl+Y and buttons), nothing asks "are you sure". Deleting a note is undoable.
- Layout (1280x800 and up): left column is the picture of the current line (zoomable by fit width). Right column lists the notes of that line bar by bar, right hand row then left hand row, each note as a chip (name like "C#4", length, finger if printed). A line strip on top (1, 2, 3 ...) shows which lines have notes to check (a count badge). Unsure notes have a dashed outline AND a "?" label (colour is never the only signal).
- Selecting a note: click, or arrow keys inside the list. The selected note shows an editor: pitch (up/down semitone, up/down octave, type a name), length (shorter / longer on the note-value steps), hand (left / right), delete. Buttons are at least 44 px.
- Play to replace (one-off mode, always visible): the button "Play the right key" on the selected note turns on a clearly marked state "Waiting for your key"; the next key played on the P-121 replaces the pitch, plays that sound, leaves the mode and moves the selection to the next unsure note. Esc or the button again cancels.
- Add note: "Add a note" in a bar adds one at the end of the bar's notes after the selected note (default C4 right hand, quarter note), then it is selected.
- "Next problem" and "Previous problem" jump between unsure notes, across lines. A calm progress line: "7 notes to check".
- "Listen to this line" and "Listen to the whole song" play through the audio engine (the same song play used by the Play screen). Stop button.
- Save: title (from scan, editable) and composer, then "Save to my songs" (saves a song with source sheet) and goes to the library. The draft is saved on every change so leaving and coming back loses nothing. Unfixed unsure notes do not block saving; the saved notes keep confidence so later screens can show them.
- Empty state (no lines read) explains and links to the Read screen.

## Step 1: draft model (pure) `src/shared/review.ts` + tests
- `buildDraft(readings: {page, line, reading}[] ordered, meta): { song: Song; lines: LineSpan[] }`, where `LineSpan { page; line; startBeat; endBeat; firstMeasure; lastMeasure }`. Reuse `assembleSong`; add an exported helper in `scanResult.ts` that also returns, per reading, the beat range it covers (a bar cut by a line break belongs to both lines).
- Edit functions, all pure and returning a new draft: `setPitch(id, midi)`, `nudgePitch(id, semitones)`, `setHand(id, hand)`, `setDuration(id, beats)`, `stepDuration(id, +1|-1)` (note values 4, 3, 2, 1.5, 1, 0.75, 0.5, 0.375, 0.25, 0.125), `deleteNote(id)`, `addNote(afterId or {measure, hand})`. An edited note gets `confidence: 1` and `fingerSource` is untouched; deleting never leaves ids reused.
- `undoStack`: `History<T>` with `push`, `undo`, `redo`, capped at 200.
- Selectors: `notesOfLine(draft, spanIndex)` grouped by measure and hand, sorted; `unsureNotes(draft)` (confidence < 1) in song order with the line index; `noteName(midi)`.
- All edited drafts must pass `validateSong` (pitch 21..108, duration > 0, start inside measures); edits that would break it return the draft unchanged.
- Tests for each function, the spans with a cut bar, history.

## Step 2: saving and the screen's data path
- `scanStore.ts`: `saveReviewDraft(scanId, draft)`, `readReviewDraft(scanId)` (file `review-draft.json`, atomic, per-scan queue, UUID-checked, size cap 5 MB, validated on read with `validateSong`; a broken file is ignored). IPC `scans:saveReview`, `scans:review`, and `songs:saveReviewed` (takes `{scanId, title, composer?}`, the MAIN process builds the song from the saved draft, validates, saves with `saveSong`, returns the summary; the renderer never sends a path). Preload `scans.saveReview/review` and `songs.saveReviewed`. Main-process tests with a temp folder.
- Where the draft starts: `scanner.result` gives the readings; if no saved draft exists the renderer builds one with `buildDraft`. If the readings changed since (picture hashes), keep the saved draft and show nothing odd (later.md note).

## Step 3: the screen (read-only plus click-to-edit)
- `src/renderer/src/screens/Review.tsx` + css module (tokens only) + test, route in `routes.ts` and `App.tsx`, link from `Read.tsx` ("Next: check the notes") when a result with at least one ok line exists.
- Left: the line picture via `scans.lineImage`. Right: note chips, selection, editor controls, undo/redo, next/previous problem, add note, line strip with badges, title/composer fields, Save to my songs. Autosave (debounced 500 ms) through `scans.saveReview`.
- Light and dark, reduced motion, keyboard: Tab order, arrows move selection, Delete removes, Ctrl+Z/Y.
- Component and e2e tests with the fake Claude: open a scanned test scan, find an unsure note, change its pitch, undo it, save, see it in the library.

## Step 4: play to replace and listening
- Use `midi.onEvents` (note on only) for "Play the right key"; sound is made by the audio engine as usual (Bar hears his key); use `song.play` / `song.stop` for "Listen to this line" and "Listen to the whole song" with the draft's notes (same event builder as the Play screen). Never route sound through Web Audio. The mode shows "Waiting for your key" with Esc to cancel; leaving the screen cancels it and stops sound.
- Tests: fake midi events in a component test; e2e without a device checks the button state and cancel.

## Log
- Step 1 (draft model): builder-plus, 2 tries (build, then 4 verifier fixes: ids after undo, 64-beat cap, notes past last line, draftFromSong). Verifier: PASS.
- Step 2 (saving, IPC): builder-plus, 2 tries (verifier FAIL: line spans not checked against the song; also known-fields copy, symlink, size first). Verifier: PASS after fix (lead re-ran npm test 1104).
- Step 3 (screen): builder-plus, 2 tries (verifier FAIL: blank title broke autosave, focus lost on load; also save queue, flush on close). Fixed, lead re-ran npm test 1136.
- Step 4 (play to replace, listen): builder-plus, 1 try. Verifier: PASS.
- Lead: npm test 1154 passed, lint, typecheck, electron-vite build clean; e2e 24 pass, 3 known engine failures need the sound engine (not available here). `npm run build` is checked by CI.
