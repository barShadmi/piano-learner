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
