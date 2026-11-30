# Code · phase 3 · round 1
Score: 7/10. No Blocking item. Native, main and preload untouched this phase.

1. Polish · Play.tsx PlaySong ~810 lines; extract usePlayRun / usePlaySettings and small components.
2. Polish · changeHands duplicates the Listen-restart block; one restartListen helper for 5 places.
3. Polish · Two paths do the end-of-run tempo step-up (endPass inline, stepChecked effect); unify into finishRun().
4. Polish · shared/matching.ts imports a renderer type (TimedNotes); move type to src/shared.
5. Polish · Pure rules in screens/playState.ts, useMatching.ts, Play.tsx; move to src/shared/practice.ts; noteName to its own shared file.
6. Polish · Six copies of the Storage interface + try/catch pattern; one localSetting.ts.
7. Polish · Best runs only in localStorage; add to the phase 5 SQLite move in later.md; version key.
8. Polish · e2e flakiness: wall-clock assert (line 784, <520), waitForTimeout(3000) at 749, 17 fixed waits; split spec file.
9. Polish · Play.test.tsx lacks tests for changeTempo in Listen, changeHands in Listen/Watch, Pause/resume in Learn.
10. Polish · "Latest value" refs refreshed in effects with no deps; add useLatest hook.
11. Polish · EARLY_S 0.3 and hard-coded 0.25 duplicate DEFAULT_WINDOW_S; derive.
