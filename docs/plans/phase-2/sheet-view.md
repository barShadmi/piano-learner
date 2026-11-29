# Phase 2 task 7: sheet view with a moving cursor

Goal: on the Play screen Bar can switch from falling notes to the printed music (made from the song) with a cursor that follows the song clock, so he sees the sheet of anything he scanned or imported and where he is in it. Uses OpenSheetMusicDisplay (OSMD, drawn in the screen, never touches sound).

Decisions (lead):
- The sheet is drawn from the Song, not from the photo: the app writes MusicXML from the Song (a pure function), OSMD draws it. That way edits from the review screen show up and imports without sheets work too.
- Falling notes stay the default. A two-button switch "Falling notes | Sheet" on the Play screen (a radio group, 44 px hit areas, remembered per session only). The keyboard stays visible under both.
- The cursor is OSMD's own cursor, moved by our code from the song clock. It never drives the clock. No sound or MIDI code is touched.
- The sheet is plain ink on the page background in both themes (text colour token). Hand colours are not used on the sheet (staff position already shows the hand).
- OSMD is loaded only when Bar opens the sheet (dynamic import), so the app starts as fast as now.

## Step 1: Song to MusicXML (pure) `src/shared/song/toMusicXml.ts` + tests (builder-plus)
- `songToMusicXml(song): { xml: string; onsets: number[] }`. `onsets` = every beat where a note or rest entry starts, ascending, de-duplicated (OSMD's cursor stops on exactly these).
- One part, two staves (staff 1 treble = right hand, staff 2 bass = left hand), divisions 48 per quarter. Starts and lengths are rounded to 1/48 beat (never 0 length).
- Per hand: notes with the same start and length are one chord; notes that overlap otherwise go to extra voices (right hand voices 1-4, left hand 5-8; more than 4 overlapping: drop the shortest and count it in a returned `dropped` number). Gaps are rests. `<backup>` between staves/voices.
- Notes crossing a bar line are split and tied; lengths that are not one note value (or dotted/double-dotted) are split into tied pieces. Each note has `<type>` and `<dot/>` as needed.
- Spelling from keyFifths: sharp keys spell black keys with sharps, flat keys with flats; key and time signatures and tempo (`<sound tempo>` plus `<metronome>`) written at their measures; time signature changes handled. Title from song.title, composer if any. Fingers are written as `<technical><fingering>` when set.
- Tests first: single notes, chord, tie across a bar, dotted values, a triplet-ish 1/3 beat (rounded, no crash), overlapping voices, gaps become rests, both hands, key signatures, tempo change, 6/8, pickup/short last bar, empty song (one measure of rests), `onsets` correct.
- Round trip test in `src/main/import/musicxml.test.ts` or a new file there: `songToMusicXml` then the existing MusicXML importer gives the same notes (pitch, hand, start, duration within 1/48) for the Canon sample `src/shared/song/samples/canon-opening.json` and a small constructed song.
Acceptance: npm test, lint, typecheck.

## Step 2: cursor positions (pure) `src/renderer/src/sheet/cursorSteps.ts` + tests (builder)
- `stepAtBeat(onsets, beat): number` = index of the last onset <= beat (0 before the first, last at the end), binary search.
- `beatAtSeconds(song, seconds)` using the existing helpers in `src/renderer/src/falling/songTime.ts` (look for an existing seconds-to-beat function; add one there if missing, with tests, handling tempo changes).
- `planCursor(current, target): { reset: boolean; advance: number }`: moving forward advances; moving backward (seek, restart) resets to the start then advances. Never more than onsets.length steps.
- Tests for each, including tempo changes and seeking back.
Acceptance: npm test, lint, typecheck.

## Step 3: the sheet view (builder-plus)
- Add `opensheetmusicdisplay` (exact version published at least two weeks ago; check with `npm view`), as a dependency bundled by Vite.
- `src/renderer/src/sheet/SheetView.tsx` + css module: takes `song` and the `SongClock`; dynamic `import('opensheetmusicdisplay')`; `load(xml)`, render, show cursor; one requestAnimationFrame loop that calls `planCursor` and `cursor.next()` / `cursor.reset()`; keeps the cursor scrolled into view (smooth scroll only when `prefers-reduced-motion` is not set); stops the loop and disposes on unmount; re-renders when the song or the width changes (debounced). Shows "Drawing the music..." while loading and a plain message ("The music could not be drawn.") on any error, never a blank box. Ink colour from the `--text` token, cursor colour from `--accent`, background transparent, so light and dark both work.
- `Play.tsx` gets the "Falling notes | Sheet" radio group. The sheet area replaces the falling notes area only; the clock, Start, Listen, Pause, modes and keyboard stay as they are.
- Check the app's Content-Security-Policy still allows what OSMD needs (SVG, inline styles) with the smallest change; report any change.
- Tests: component test with OSMD mocked (cursor steps are called in order, dispose on unmount, error text); e2e: open Play on the sample, switch to Sheet, an `svg` with note heads appears, press Start, the cursor element moves from its first position (check its position changes), switch back to falling notes. Screenshots light and dark at 1280x800 of the sheet with the cursor.
Acceptance: npm test, lint, typecheck, electron-vite build, e2e (3 known engine failures at :118 :362 :407 are expected here: no sound engine).

## Log
- Step 1 (song to MusicXML): builder-plus, 2 tries (verifier PASS with fixes: triplets written as triplets, no stray 64ths). Step 2 (cursor steps): builder (Haiku), 2 tries (NaN/negative seconds fix). Step 3 (sheet view): builder-plus, 2 tries (verifier PASS with fixes: triplet brackets only on beat boundaries, legend wording on the sheet).
- Lead: npm test 1225 passed, lint, typecheck, electron-vite build clean; e2e 25 pass, 3 known engine failures (need the sound engine). `npm run build` is checked by CI.
