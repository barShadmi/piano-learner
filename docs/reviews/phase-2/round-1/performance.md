# Performance and audio latency · phase 2 · round 1
Score: 8/10. No Blocking. Audio engine untouched; no Web Audio in renderer; heavy picture work in workers; Claude runs async. Findings from reading code, not measured on Windows.
## Polish
1. SheetView.tsx:58-80: whole score reloaded/redrawn on every width/theme change, even while playing; time it; redraw only on >10% width change; wait while playing.
2. SheetView.tsx:85-96 keepInView: getBoundingClientRect twice per note step; check only on new system.
3. SheetView.tsx:101-103 + cursorSteps.ts:39-44: backward seek replays N cursor.next(); use previous() or stored positions; test reset < 16 ms.
4. Scan.tsx:13: import pdfPages lazily (pdf.js is in main bundle, 2.57 MB).
5. pdfPages.ts:27-41: 1800 px canvas per page on screen thread; yield between pages / OffscreenCanvas.
6. Review.tsx:103: onKeys new each render; MIDI listener resubscribed; use ref + [] deps.
7. songStore.ts:110-126: deleteSong uses readFileSync on main loop; use fs.promises or an index.
8. No start-up/memory report; add table (cold start, memory with piano, after Canon sheet, after 6-page PDF).
