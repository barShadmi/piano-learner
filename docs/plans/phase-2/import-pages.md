# Phase 2 · Task 1 · PDF and photo import screen; pages turned into images

Goal: Bar presses "Scan sheet music" on the library, picks a PDF or some photos, and sees every page as a picture. The pages are saved as image files in the user data folder, ready for the next tasks (clean-up, splitting, scanning).

Decisions (lead):
- New screen `#/scan` ("Scan sheet music"). A new secondary button "Scan sheet music" on the library header next to "Import file". Wording never names any website.
- Files: `.pdf`, `.jpg`, `.jpeg`, `.png`, `.webp`. The dialog opens in the main process (the renderer never gives a path). Limits: each file at most 50 MB, at most 40 pages in one scan; over the limit gives one plain reason ("That PDF has more than 40 pages. Scan it in parts." / "That file is too big."). A PDF and photos can be mixed; pages keep the order the files were chosen in, then page order.
- PDF pages are drawn to images in the renderer with `pdfjs-dist` (exact version, published at least two weeks ago; worker bundled by Vite with `?url`, no network). Width 1800 px per page (scale to fit), PNG. Photos are kept as they are (original bytes, original extension). The renderer sends the page images back to main, which writes them to `userData/scans/<scanId>/page-001.png` (or .jpg/.webp); scanId is a random UUID made in main. Files are written atomically; a failed write gives "The pages could not be saved."
- CSP: add `blob:` to `img-src` and `worker-src 'self' blob:` only if pdf.js needs it; keep everything else.
- The screen shows thumbnails of all pages with "Page 1", "Page 2" labels, a "Remove page" button on each (removes the file in main too), and "Choose another file" to add more. No "Continue" yet: task 2 adds it. While pages are being drawn it says "Reading page 3 of 6…" in a role="status" area. Encrypted or broken PDFs give "This PDF could not be opened." Tokens only, hit areas 44 px, light and dark.

## Step 1 · Shared types, scan store, IPC (builder)
Files: `src/shared/scans.ts` (+ test): `ScanFile {name, kind:'pdf'|'image', ext, data: Uint8Array}`, `isScanId`, limits constants, reply types. `src/main/scanStore.ts` (+ test): `createScan(folder)`, `savePages(folder, scanId, pages)`, `removePage(folder, scanId, index)`, `listPages(folder, scanId)`; ids checked as UUID; page names fixed pattern; atomic writes. `src/main/ipc.ts` (+ test): `registerScansIpc` with `scan:choose`, `scan:save-pages`, `scan:remove-page`, `scan:page` (returns one page's bytes by scanId + index). `src/main/index.ts`: register it with the dialog. `src/preload/index.ts` + `index.d.ts`: `pianoLearner.scans`.
Tests first: UUID checks, path-escape attempts refused, size/page limits, order, remove page renumbers.
Acceptance: npm test, lint, typecheck pass.

## Step 2 · Scan screen and PDF drawing (builder-plus, scanning)
Files: `package.json` + lock (pdfjs-dist exact), `src/renderer/src/scan/pdfPages.ts` (+ test with a tiny PDF built by hand in the test: file → list of PNG byte arrays, progress callback), `src/renderer/src/screens/Scan.tsx` + `Scan.module.css`, `src/renderer/src/routes.ts` + test (`#/scan`, title "Scan sheet music"), `App.tsx`, `Library.tsx` (button + empty-state wording), `src/renderer/index.html` (CSP), `e2e/app.spec.ts` (the Scan screen opens from the library; with the e2e env var the main process picks a fixture PDF; thumbnails appear; Remove page works), `scripts/screens.config.ts` (add the scan screen to the screenshots).
Acceptance: npm test, lint, typecheck, build, e2e pass; screenshots light and dark with pages shown.

## Log
| Step | Built by | Tries | Verifier |
| --- | --- | --- | --- |
| 1 | builder (Haiku) | 2 | PASS first time with 3 bugs found (page numbers after a gap, two requests at once, 40-photo limit checked too late); fixed, then PASS. Later: old empty scan folders are never cleaned up. |
| 2 | builder-plus (Sonnet) | 2 | FAIL (scanned PDFs came out blank: the picture decoders were not shipped), then PASS. Later: a damaged scanned page can still come out blank; the error does not say which PDF failed. Bar should try one real scanned PDF in the installer. Strict security rules kept: the faster wasm decoders are blocked, so decoding uses the slower built-in fallback. |
