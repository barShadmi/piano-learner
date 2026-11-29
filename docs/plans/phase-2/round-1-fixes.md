# Phase 2 review round 1 fixes
Source of truth for the wording and the file places: docs/reviews/phase-2/round-1/{words,design,accessibility,security,student,teacher,performance,code}.md. Each step below names the items. Keep tests green (npx vitest run, npx tsc via `npm run typecheck`, `npx eslint .`), update tests whose text changes, use only tokens. Do not commit; the lead commits.

## S1 Words and flow (Clean, Lines, Read, Library, run.ts)
- words.md items 1-5, 12-17 (item 6-11 belong to S4); design.md items 1, 6, 7, 8, 9; student.md item 9.
- Clean/Lines: filled forward button "Next: find the lines" (Clean) / "Next: read the music" (Lines); back link "Back to pages" as outline button placed first.
- run.ts:14: message with the install steps (words.md item 2 text).
- Read: PLAN_NOTE with timing; no raw path (show path only inside a "Details" disclosure when there is a problem); "Claude Code" naming; ready text "Claude Code is ready."
- Library: "Play:" label before the version buttons, "Stop making" button, hide the "from your song" sentence while running; same "try again" ending as Read.
- Clean: aria-pressed on Use original/Use cleaned with pressed style; "Tilt: automatic". Lines: hint "A line is one row of music, both hands together.", NO_LINES "No music found on this page.", no "8 pixels".
- Dark picture frame uses --surface-raised, paper colour only on the image box.

## S2 Hardening and checks
- security.md 1: add `--strict-mcp-config` and `--disable-slash-commands` to scan, simplify and check arg lists; ALSO `--setting-sources project` only if a real `claude -p` probe here still answers (try it; if sign-in breaks, leave it out and say so). Extend scanArgs/simplifyArgs tests with exact lists.
- security.md 2: check.ts uses `--tools ""` (no Read) and a private empty folder.
- security.md 3: pdfPages.ts getDocument gets `isEvalSupported: false, enableXfa: false` + unit test. performance.md 4: Scan.tsx imports pdfPages lazily (dynamic import in the PDF branch).
- student.md 8: a damaged image (decode fails) is refused with the FILE_NOT_READ text and "Try another photo." instead of being saved as a page (Scan.tsx ~121).
- teacher.md 8: in scanChecks.ts a tie between different pitches marks the notes unsure (new test).
- code.md 4: fix the Library.tsx:218 exhaustive-deps warning and make the lint script `eslint . --max-warnings 0`.

## S3 Sheet view and Play (small)
- accessibility.md 1, 6: SheetView wrapper tabIndex 0, role region, aria-label "Sheet music", visible focus ring (do not let `.wrap` outline hide it); cursor band alpha ~0.2 so the note shows. design.md 10: "Listen" label centred (reserve dot space only on active). design.md 11: trim top padding so two lines fit if easy.

## S4 Review small fixes (Review.tsx, Review.module.css, shared/review.ts)
- words.md 6-11, design.md 2-5, accessibility.md 2-5, 7, teacher.md 2, 6, performance.md 6, student.md 6-7, 11 (title wording: empty box with prompt "Name this song" only if simple; else skip and say so).
- Line tabs "Line 1", "Line 2 · 1 to check". One name "note to check" ("Previous/Next note to check", "Notes to check: N"). Key line "? = Claude Code was not sure about this note." Edit panel words: "One key up/down", "Octave up (8 white keys)", lengths "quarter (1 beat)" etc.; "Redid the change."; disable "Play the right key" with a visible reason when no piano; Esc cancels waiting even in the name field; remove aria-label on the note-name field (label supplies name); selected chip uses border+bold, not the focus ring; Next/Previous note to check announce the note in the status line; after Delete move focus to the neighbour chip or "Add a note"; noteName flats when keyFifths<0; lengthName names triplets; onKeys via ref subscribed once; editor grouped in rows Pitch / Length / Hand / Delete (own row, --wrong border); left column (picture + editor) sticky on wide screens.

## S5 Review: play-along highlight and "Listen to this bar" (teacher.md 1)
- While a line or the song plays on the Review screen, the chip that is sounding gets a clear marker (outline + bold + a "▶"-style or other non-colour signal, not the selected-chip style and not the focus ring), and its bar box too, scrolled into view (respect prefers-reduced-motion: no smooth scrolling then). The Review already plays through `song:play`; use the existing playback clock/position the Play screen uses (SongClock) to know which notes sound. Add a "Listen to this bar" button in each bar box that plays just that bar through the engine. Screen readers: do not announce every note while playing. Tests first for the pure logic (which note ids sound at time t; bar range).

## S6 Review: staff of the current line (student.md 1, teacher.md 4)
- Under the line picture show the notes Claude Code read as a small read-only staff for the current line, drawn with the existing OSMD + `toMusicXml` (dynamic import, like SheetView; no cursor needed). It redraws when the draft changes (debounced), never blocks the screen, has an aria-label and a text alternative (the existing chips already carry the text). The selected note and the sounding note should be marked on the staff if easy (OSMD graphical note by onset index); if not easy, mark the current bar only and say so. Tokens only, both themes. 

## S7 Library: unfinished scans (student.md 4)
- The Library shows an "Unfinished scans" section (only when there are any) listing scans in userData/scans that have no saved song yet: title or "Scan from <date>", page count, furthest step reached (pages, lines, read, check), with "Carry on" (goes to that step's route: clean/lines/read/review) and "Remove" (confirm Yes/Keep like the song remove; deletes the scan folder). Main process adds `scans:list` and `scans:remove` (ids checked with isScanId, never paths; async fs). Saving a reviewed song marks that scan finished so it leaves the list. Tests first.

## S8 Round 2 quick Polish (no Blocking left; these are real small bugs and cheap words)
Source: docs/reviews/phase-2/round-2/*.md. Take exactly these:
- code 1, 2 (LineStaff: remove old drawing on failed draw; place marks only when the drawing on screen is the current line; tests).
- accessibility 1 (sticky editor must not hide focused/playing chips: scroll-padding-top equal to the editor's measured height via ResizeObserver custom property, drop the fixed scroll-margin on .bar; e2e at 1280x800 that a chip reached by arrow key is below the editor), 3 (focus ring on the playing chip).
- design 1 (no bold shift on the sounding chip), 6 and student 8 (Back to your songs is an outline button on Play and Sound), design 9 (chosen picture frame on Clean gets the 2px --text border), design 5/student 4/words 7/accessibility 2 (unfinished scan names include the time; accessible names include page count and step; "Carry on" outline; step labels as "Next: ..." per words.md 7 and "Reading: N of M lines read" per student.md 5 when the read is partial).
- teacher 2, 3, student 1, 3 (line staff: show the real bar numbers matching "Bar N" groups on every bar; hide the tempo mark).
- words 1, 2, 3, 4, 5, 6, 9, 10 exactly as worded in round-2/words.md. (words 8 later.)
- student 6 (hide "Start reading" when no lines are waiting).
Update tests and e2e. Everything else goes to later.md (the lead writes that).
