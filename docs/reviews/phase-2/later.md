# Phase 2 · leftovers for later

- Photo clean-up crop: a light table (about 0.8 of the paper's brightness) together with strong uneven light (falling to 0.7) can cut the shaded side of the page. Brightness alone cannot tell shaded paper from a faint table. Bar can press "Use original" on the clean-up screen. Fix later with the OpenCV helper (phase 3) or by flattening the light before looking for the paper edge.
- Clean-up numbers (confidence of the tilt, crop and contrast tuning) were tuned on made-up images only. Tune on real photos of Bar's music.
- Scan folders that Bar abandons are never deleted.
- A damaged scanned PDF page can still come out blank; the error does not say which PDF failed.
- Line splitting: two verses of lyrics under a staff, with staves only 7 to 8 staff-spacings apart, can put the second verse into the next line's picture (row gaps alone cannot tell). Bar can nudge edges on the Lines screen. Piano pages (8va, pedal, dynamics, tempo marks) pass.
- Line boxes are not checked against the page's real size on save (only a 20000 px cap).
- When Bar switches a page between "Use original" and "Use cleaned", the lines found on the other picture are not cleared by the store; the Lines screen must find them again.
- Scan reading: a note struck again while a held note of the same pitch from another voice is still sounding is not trimmed (overlap on one key); the checks in task 5 may trim. Add the 64-beat limits to LINE_READING_SCHEMA so Claude and the checker agree.
- Claude Code on Windows must be the standard `claude.exe` install; a `.cmd` shim is refused for scanning (quotes in the schema argument). The check screen says so.
- `--allowedTools Read(...)` does not restrict reading inside the working folder; every call runs in a private temp folder holding one picture.

## From task 6 (review screen)
- "Play the right key" still starts waiting with no piano connected (the note explains); disabling it would be clearer.
- Esc does not cancel waiting while the note-name field has focus (the button still does).
- Piano listener is re-created on every redraw while waiting (harmless; a ref would be tidier).
- Bar numbers on the review screen are song positions, not the numbers printed on the sheet (differs with a pickup bar).
- A draft is kept when pages or lines change afterwards, so it may no longer match the pictures.

## From task 7 (sheet view)
- The sheet view does not light the keyboard keys for the notes of the song (falling notes do); consider lighting the next keys under the sheet.
- Triplet eighths are bracketed but not beamed by OSMD.
- The first system is cut by the scroll area and the keyboard (only about 1.5 systems fit); about 60 px of blank space sits above the tempo mark; the cursor band covers the note under it (lower its alpha).
- A resize shows the old drawing at the old width for 250 ms.
- The importer reads a right-hand-only exported file by splitting at middle C instead of trusting staves.

## From task 8 (song library)
- `songs:saveReviewed` keeps a `groupId` from the review draft; the screen could join a song to another family. Task 9 (made in the main process) should be the only place that sets `groupId`: clear it on save from the screen.
- Two songs with the same title have identical accessible names; a broken family member file stays on disk as a hidden file after a family delete.
- Wording: "Remove this song and its simpler versions?" is slightly off for a family with no full version.

## From task 9 (simplified versions)
- A scan and a simplify run use separate locks, so Bar can run two Claude processes at once (both count toward his plan).
- Simplified left-hand bass is checked only by range and count, not against the original song.
- Not-signed-in wording differs a little between the Read screen ("check again") and the Library ("try again").
- Windows needs the standard claude.exe (not an npm .cmd shim) for scanning and simplifying; untested on a real Windows PC.

## From task 10 (Canon in D test, see canon-test.md)
- A slur between two notes was read as a tie (bar 36), which dropped a note; one bass bar (97) lost its first note. About 98% of notes were right on the clean digital PDF.
- The unsure marks caught only 2 of the 8 real mistakes. Ideas: ask Claude to mark slur/tie doubts, check the known four-bar bass pattern, or read each line twice and compare (costs double).
- Reading takes about 47 s per line (3.5 minutes per page) on Opus; the whole 6-page Canon took 21 minutes. Pages per day on Pro could not be measured from the CLI; the app should show the limit message when it is reached.
- Photos and poor scans were not tested.

## From the phase 2 review board (rounds 1 and 2)
Code
- Review.tsx is over 1,000 lines: split into `useReviewDraft`, `useListen`, `usePianoStatus`, `NoteEditor`, `BarList`; one `ReviewHeader` (copied three times); move `pitchFromName` and `NOTE_BASES` to `shared/review.ts`.
- IPC channels are typed by hand in `preload/index.ts`, `index.d.ts` and `ipc.ts` and use three naming styles: one `shared/ipcChannels.ts` map.
- `ScannerCheckReply` (shared/scans.ts) copies `ClaudeCheck` (check.ts); `scanRunner` and `simplifyRunner` repeat `short()`, `LEFTOVER_AGE_MS`, `ATTEMPTS`, folder clean-up and texts (move to `claude/common.ts`, rename `ScanArgsInput`); `fakeClaudeTools` and `fakeClaude.mjs` live in the production folder (move to `claude/testing/`).
Performance
- SheetView redraws the whole score on every width/theme change, even while playing; `keepInView` reads `getBoundingClientRect` twice per note step; going backward replays the cursor from the start (use `previous()` or stored positions).
- `pdfPages.ts` draws each page on the screen thread (1800 px canvas): yield between pages or use `OffscreenCanvas`.
- `songStore.deleteSong` uses `readFileSync` on the main loop (`songStore.ts:113-116`); add the 100-song speed test from phase 1.
- No start-up or memory table yet: record at Bar's gate (cold start, memory with the piano loaded, after the Canon sheet, with Review open).
- LineStaff: the sounding cursor is reset and walked for every note change (split the two cursors, move by the difference); the next line is drawn straight away when whole-song listening changes line (reuse one OSMD instance); two `scrollIntoView` calls per note change.
- `listUnfinishedScans` reads every scan folder one after the other, including the whole draft: `Promise.all` or a small `meta.json`.
Security
- One shared "Claude Code is busy" lock for scan and simplify (two Claude processes can run on Bar's plan at once); a `scans:remove` and `scanner:start` race (set the active scan id before the first await, re-check inside the remove queue).
Teaching
- Chips show no beat position and no rests (the staff now shows both); a selected or changed note is not played once through the engine; clicking a note on the staff to select it.
Design and words
- Pitch row of the note editor uses a different layout from Length and Hand; Play mode buttons use three different "selected" styles; the Falling notes/Sheet toggle sits alone on a row at 1920x1080; the sheet view still cuts the second line (see task 7).
- A failed line on the Read screen shows the raw error; show plain words and put the technical text under "Details".
- Scans finished before the "finished" marker existed (none exist in Bar's install) would list as unfinished.
- The e2e "review-sounding" picture sets the marks by hand; the staff's sounding line has never been seen in a picture. Check it at the gate.
