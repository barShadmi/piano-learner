# Phase 2 · Task 3 · Split each page into lines of music

Goal: after the pages are cleaned, the app finds every line of music (a "system": for piano, the two staves joined by the brace) on each page, and cuts one picture per line. The scanner (task 4) reads one line at a time, so Claude sees a small, clear picture and mistakes stay small. Bar sees the lines on the page and can fix them.

Decisions (lead):
- Pure TypeScript on grey pixel arrays, tested with made-up pages; no new libraries. Input is the page Bar chose to use (cleaned if a clean file exists and he did not choose "Use original", else the original).
- Finding staves: make the page black and white (adaptive threshold), find rows where a long run of dark pixels spans most of the page width (staff lines), estimate the staff line spacing from the gaps, group lines into staves of 5 (tolerate one missed line), and measure each stave's height.
- Systems: neighbouring staves belong to one system when the gap between them is small (grand staff, gap under about 3 staff heights) and the left edge shows a joining bar or brace; staves far apart are separate systems. A page of single-line melody gives one stave per system. Gaps are tested by clustering, not one fixed number.
- Line picture: from halfway between the previous system and this one, to halfway to the next system, full page width trimmed to ink; at the top and bottom of the page up to the ink. At least 12% of the staff height of padding above and below so high and low notes are kept.
- Page with no staves found: zero lines and "No staff lines found on this page." Bar can still add a line by hand (draw box not required; "Add a line" adds a full-width box he can nudge).
- Storage in the scan folder: `lines.json` (per page: the lines' boxes, in order, on the picture used) and `line-PPP-LL.png` (the cut picture). Changing the pages (add, remove) deletes all line files of that scan, because the lines no longer match; the screen says so. Max 40 pages × 12 lines.
- Screen `#/scan/<id>/lines` ("Split into lines"): reachable from "Next: find the lines" on the clean-up screen's Done area (add a "Find the lines" link next to Done). Page by page: the page picture with numbered boxes laid over it (boxes drawn with an outline and number label, not colour alone), a list under it: each line with its small picture, "Move top edge up/down", "Move bottom edge up/down" (8 px steps, 44 px buttons), "Remove line". Buttons: "Add a line", "Find the lines again". "Done" goes back to the Scan screen.

## Step 1 · Finding lines (builder-plus, hard: scanning)
Files: `src/renderer/src/scan/lines.ts` + `lines.test.ts`: `findLines(gray): {lines: Rect[], staves: number, confident: boolean}`, plus helpers `binarize`, `findStaffLines`, `groupStaves`, `groupSystems`, `cutRects`. Pure, no DOM.
Tests first with made-up pages: one page with 4 grand-staff systems (two staves each, brace, noteheads), one page with 6 single melody staves, a page with a title and text above the first system (title not a line), one with a staff at a slight 0.5° tilt, a page with 3 systems where the last one is short (ends halfway across), one noisy page with no staves (zero lines, no crash), a 2400 px page runs under 2 s.
Acceptance: npm test, lint, typecheck.

## Step 2 · Saving lines (builder)
Files: `src/shared/scans.ts` (+test), `src/main/scanStore.ts` (+test), `src/main/ipc.ts` (+test), `src/preload/index.ts`, `index.d.ts`: `scan:save-lines` (scanId, pageIndex, lines [{x,y,width,height,data PNG}]) writes line PNGs and updates `lines.json` atomically in the per-scan queue; `scan:lines` returns lines.json content; `scan:line-image` returns one line PNG; `savePages` and `removePage` delete all line files and lines.json. Validate everything (UUID, index, ints in range, PNG signature, 30 MB max per line, at most 12 lines per page).
Tests first: path escape, bad boxes, not a PNG, reset on remove/save pages, two writes at once.
Acceptance: npm test, lint, typecheck.

## Step 3 · Lines screen (builder-plus)
Files: `src/renderer/src/screens/Lines.tsx` + css, `src/renderer/src/scan/cutLines.ts` (+test: cropping a Gray/RGBA by a rect to PNG), `routes.ts` + test (`#/scan/<id>/lines`, title "Split into lines"), `App.tsx`, `Clean.tsx` ("Find the lines" link), `e2e/app.spec.ts` (made-up page with 2 systems in a fixture PNG: two boxes appear, nudging changes the saved line picture, Remove line, Add a line, Find again, reopening shows the saved lines), `scripts/screens.config.ts`. Heavy work in the existing worker pattern.
Acceptance: npm test, lint, typecheck, `npx electron-vite build`, e2e (xvfb-run -a; the three Sound/Delay/MIDI tests fail only where the native engine cannot build), screenshots light and dark.

## Log
| Step | Built by | Tries | Verifier |
| --- | --- | --- | --- |
| 1 | builder-plus (Sonnet) | 5 | FAIL x4 (first/last box cut off high or low notes; light grow rule cut pedal and second verse; 8va put in the box above; each fixed), then PASS. Lyrics-only limit accepted (see docs/reviews/phase-2/later.md). |
| 2 | builder (Haiku) | 2 | PASS, small ask (a bad box empties the page's list; clearLines), PASS. |
| 3 | builder-plus (Sonnet) | 2 | FAIL (touching boxes could not be moved, confusing), then PASS. Minor: presses while busy are dropped without a word. |
