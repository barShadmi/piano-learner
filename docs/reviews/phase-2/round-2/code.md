# Code · phase 2 · round 2
Score: 8/10 (round 1: 8). No Blocking. Typecheck, lint (--max-warnings 0) and 1456 tests pass.
## Polish
1. LineStaff.tsx:167-169: on a failed draw the old staff stays; removeDrawing() in catch + test.
2. LineStaff.tsx:206-218: marks placed on the old drawing before the new one is on screen; track the line index of the drawing on screen.
3. Review.tsx now 1081 lines; split into hooks and components.
4. Review.tsx header block copied three times; one ReviewHeader; Prettier.
5. pitchFromName / NOTE_BASES still in Review.tsx; move to shared/review.ts.
6. IPC channel names: three styles; typed by hand twice; one shared ipcChannels.ts.
7. later.md lacks round 1 code items 1-3, 5-8.
