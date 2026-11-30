# Phase 3 task 10: Layouts: falling notes, sheet, or both
Goal: Bar picks what he sees while he practises: the falling notes, the sheet, or both together, and the choice is remembered for the song.

State now: a radio group "Show" with "Falling notes" and "Sheet" (`shown` state in `Play.tsx`, `chooseView`). The sheet view (`SheetView.tsx`) draws the music with a cursor; the falling area is `FallingNotes`. Switching to the sheet clears the lit keys. Nothing is remembered.

Decisions (lead):
- A third option "Both" (order: Falling notes, Sheet, Both). In Both the sheet sits ABOVE the falling notes inside the same stage (the stage height does not change; the keyboard stays at the bottom), the sheet takes the top 40 percent of the stage's flexible height and the falling notes the rest (CSS flex 2 : 3, each with `min-height: 0`). The sheet scrolls inside its box if the music is taller (check how SheetView already sizes and scrolls; keep the cursor visible as it does now).
- In Both the falling notes drive the end of the song, the lit keys, the fingers on the keys, the zones and the marks exactly as in "Falling notes". The sheet only draws and shows its cursor. The 100 ms end timer that the sheet-only view needs stays for 'sheet' only.
- Legend: Falling notes: unchanged. Sheet: unchanged. Both: `Blue = right hand ... · Top staff = right hand · Bottom staff = left hand` is too long: use the falling legend, then ` · Sheet above: top staff = right hand, bottom staff = left hand`, and keep the faded and loop additions. It must fit the legend's existing room without wrapping at 1024x640 (check; shorten the wording if it wraps).
- The choice is remembered per song in localStorage `layout:<songId>` (values 'falling' | 'sheet' | 'both'; bad data gives 'falling'), pure helpers in `src/shared/layout.ts` with injected storage like `hands.ts`.
- No new tab stops: the radio group stays one tab stop; arrow keys move within it as now.
- Layout rules: falling area >= 240 px in the DEFAULT layout at 1024x640 with a long title (the existing e2e test), unchanged; in Both the falling notes need at least 120 px at 1024x640: if they get less, the sheet part shrinks first (give the falling notes `min-height: 120px`-ish using tokens or the nearest scale value, and let the sheet scroll). Report the numbers for all three layouts at 1024x640 and 110% zoom.
- Words: option label "Both". The radio group's accessible name stays "Show".

## S1 Pure parts (builder-plus does it with S2): `src/shared/layout.ts` + `layout.test.ts`: `type PlayLayout`, `DEFAULT_LAYOUT = 'falling'`, `loadLayout(storage, songId)`, `saveLayout(storage, songId, layout)`, same style and tests as `hands.test.ts` (bad JSON/strings, unknown values, throwing storage). Tests first.

## S2 Play wiring (builder-plus, hard: true: live Play screen, the frame loop's container, and keys lit by the falling notes)
Files: `Play.tsx`, `Play.module.css`, `Play.test.tsx`. Replace `shown` ('falling' | 'sheet') by the layout (initial value from `loadLayout`, saved on every change). `chooseView` clears the lit keys and fingers only when the falling notes are NOT shown (layout 'sheet'). Everything that checks `shown === 'sheet'` for the falling notes must now check whether the falling notes are shown (`layout !== 'sheet'`) and for the sheet whether the sheet is shown (`layout !== 'falling'`). The sheet-only end timer runs only for 'sheet'. Verify with Both that: Learn waits and the lit keys, fingers and zones still work, the finished score still shows, Loop still works, the canvas is not re-created when switching between Falling notes and Both more than necessary (switching re-mounts FallingNotes is acceptable but must not leak: one canvas at a time).
Acceptance: unit tests, typecheck, lint, build, existing e2e (the sheet view test, Play, falling notes, Watch, Learn, Loop, Hands, Fingers, Zones, Score, smallest window) still pass, screenshots (light and dark) of Both viewed, layout numbers reported.

## S3 e2e and tick (builder)
`e2e/app.spec.ts`: choose Both with the keyboard (arrow keys in the radio group), both `[data-sheet="ready"] svg` and `[data-frames] canvas` exist, the sheet is above the falling notes (bounding boxes), the keyboard is below both, the falling notes are at least 120 px tall at 1024x640, Learn in Both waits at the first note and the lit key shows its letter; leave and come back, Both is remembered (the radio is checked); `LAYOUT_SHOTS` light and dark. Tick task 10; append a builders/verdicts log and a 'From task 10' section in `docs/reviews/phase-3/later.md`.

## Builders and verdicts
- S1 + S2 (pure helpers in `src/shared/layout.ts`, Play wiring): builder-plus, 1 try. Verified together with S3 by a Sonnet verifier, because the Opus verifier hit its weekly limit.
- S3 (e2e test, tick, log): builder (Haiku). Verified with the S1 + S2 review by the same Sonnet verifier.
- Measured at 1024x640 and 110% zoom: the Both sheet strip is about 97 px and 67 px; the falling area in Falling layout at 110% is 194.9 px, as before.
