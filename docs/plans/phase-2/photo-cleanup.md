# Phase 2 · Task 2 · Photo clean-up: crop, straighten, contrast

Goal: after Bar has chosen his pages, the app tidies each page so the later steps (splitting into lines, scanning) read it well: it straightens a tilted photo, cuts away the table or wall around the paper, and makes the paper white and the notes dark. Bar sees before and after, can nudge the tilt, or keep the original.

Decisions (lead):
- All pure image work happens in plain TypeScript on pixel arrays (no new libraries, no network), so it can be tested with made-up images in Node. The OpenCV helper arrives in phase 3; this task must not need it.
- Order: grey → straighten → crop → contrast.
  - Straighten: staff lines are long horizontal lines. Try tilt angles from -10° to +10° (coarse 1° steps on a small copy, then 0.1° steps near the best); the angle whose row sums are most "spiky" (highest variance) wins. A page with no clear peak is left alone (angle 0) and Bar is told "Could not find the staff lines, so this page was not straightened."
  - Crop: find the paper as the large bright area (threshold on the blurred grey image, biggest bright rectangle by row and column projections), then trim to the dark ink bounds plus a margin of 3% of the width. A page that is already clean (an exported PDF page) stays almost unchanged.
  - Contrast: flatten uneven light with a big-blur background divide, then stretch levels so paper is near white and ink near black. Output is grey PNG.
- Working size: analysis on a copy no wider than 600 px; the final result is made at the page's own size, capped at 2400 px wide.
- Files: cleaned pages are saved next to the originals as `clean-001.png` in the same scan folder. The originals stay, so Bar can "Use original". Later tasks use the clean file when it exists, else the original.
- Screen: after at least one page is on the Scan screen, a "Clean up pages" button opens `#/scan/<scanId>/clean`. Each page shows Original and Cleaned side by side, a tilt control ("Tilt left" / "Tilt right" buttons, 0.5° per press, 44 px), "Use original" and "Use cleaned". Cleaned is chosen by default. A "Done" link goes back to the Scan screen (next tasks will carry on from here). Wording is plain, light and dark, tokens only.

## Step 1 · Image functions (builder-plus, hard: scanning)
Files: `src/renderer/src/scan/cleanup.ts` and `cleanup.test.ts`: `type Gray = {width, height, data: Uint8ClampedArray}`; `toGray(rgba)`, `findTilt(gray): {angle:number, confident:boolean}`, `rotate(gray, angle)`, `cropToPaper(gray): Rect`, `flattenAndStretch(gray)`, and `cleanPage(rgba, {tiltOverride?}): {gray, angle, confident, crop}`. Pure, no DOM, no canvas.
Tests first, with made-up images built in the test: ruled staff lines drawn on white and then rotated by 3°, -4°, 0° (found within 0.3°); a dark table border around a paper (cropped to the paper); uneven brightness gradient (flattened, paper > 230, ink < 80); blank page and a noisy page (not confident, angle 0, no crash); a page of 2400 px runs in under 3 s.
Acceptance: npm test, lint, typecheck pass.

## Step 2 · Saving clean pages (builder)
Files: `src/shared/scans.ts` (+test) add `CLEAN_NOT_SAVED` text; `src/main/scanStore.ts` (+test): `saveClean(folder, scanId, index, bytes)` writes `clean-NNN.png` atomically inside the per-scan queue, `readClean`, `removeClean`; removing or renumbering a page renumbers/removes its clean file too; `src/main/ipc.ts` (+test): `scan:save-clean`, `scan:clean-page`; `src/preload/index.ts`, `index.d.ts`: `scans.saveClean`, `scans.cleanPage`. Index is checked like the existing ones; bytes must start with the PNG signature and be at most 30 MB.
Tests first: path escape, wrong index, not a PNG, renumbering on remove, two saves at once.
Acceptance: npm test, lint, typecheck pass.

## Step 3 · Clean-up screen (builder-plus)
Files: `src/renderer/src/screens/Clean.tsx` + css, `src/renderer/src/scan/cleanPages.ts` (+test; loads a page into RGBA with an offscreen canvas, runs `cleanPage`, encodes PNG), `routes.ts` + test (`#/scan/<id>/clean`, title "Clean up pages"), `App.tsx`, `Scan.tsx` (the "Clean up pages" button; the Scan screen must keep its scan id when Bar comes back, so pass it in the hash `#/scan/<id>` and reload the pages with `scans.page`), `e2e/app.spec.ts` (a tilted fixture photo made in the test is straightened; Use original works; tilt buttons change the picture), `scripts/screens.config.ts`.
Acceptance: npm test, lint, typecheck, `npx electron-vite build`, e2e (xvfb-run -a; three Sound/Delay/MIDI tests fail only where the native engine cannot build) pass; screenshots light and dark.

## Log
| Step | Built by | Tries | Verifier |
| --- | --- | --- | --- |
| 1 | builder-plus (Sonnet) | 4 | FAIL (crop threw music away on small clean pages), FAIL (lighting falloff mistaken for a table), FAIL (faint table plus strong falloff, accepted by the lead as a known limit, see docs/reviews/phase-2/later.md), accepted. |
| 2 | builder (Haiku) | 2 | PASS with small asks (leftover clean file, removeClean route), then PASS. |
| 3 | builder-plus (Sonnet) | 2 | FAIL ("Use original" was forgotten on reopening; fixed with an original-NNN marker file), then PASS. Later: PNG encoding could move into the worker for very large photos. Real-photo tuning of the clean-up numbers is still to do. |
