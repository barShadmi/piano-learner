# Performance and audio latency · phase 3 · round 1
Score: 9/10. No Blocking item. Sound path untouched (no changes in native/, src/main, src/preload). Matching and fingering costs are milliseconds. Timers and listeners clean up.

1. Polish · FallingNotes effect depends on [timed, clock]; every finger edit or loop change re-creates the Pixi app. Create once, read timed through a ref, rebuild tracker and pool only. (FallingNotes.tsx:166-493, Play.tsx:134-167)
2. Polish · OSMD renders the whole song in one synchronous call; render a window of bars around the cursor; add an fps test in Both.
3. Polish · useWaitForKey stops the clock with a 15 ms interval, causing a one-frame wobble; give the clock a ceiling.
4. Polish · No automated fps/key-cost check; memo HandsMenu/LoopMenu/FingersMenu/SheetView; add Playwright data-fps check.
