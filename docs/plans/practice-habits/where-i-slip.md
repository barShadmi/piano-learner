# "Where I slip" per song

From the "Next, small and cheap" list of the practical plan.

## What Bar gets
On the Progress screen, each song card with saved runs gets a small "Where I slip" part: up to three bars (from his last 10 scored runs of that song with a saved detail) where he missed notes or pressed wrong keys most, as "Bar 5: missed 4 of 6 times". Each has a "Loop bar 5" style button: "Practise bars 5 to 6" sets the loop for that song (same saved loop setting Play uses) and opens Play. Songs with no slips, or fewer than 2 runs with detail, show nothing (no empty state noise). Calm wording, no guilt.

## Design
- Pure `src/shared/slipSummary.ts`: `slipSummary(details: readonly { detail: RunDetail }[], notes: readonly { id: string; startBeat... }[], measures, ...)`: look at `src/shared/slips.ts` (slipBars already finds the bars with the most slips for one run) and reuse its bar maths; this one adds up over several runs: per bar `missed` count over runs, `wrong` presses (by song seconds -> bar through measureStartSeconds), `runs` counted; returns the worst up to 3 bars (ties: earlier bar first), only bars with at least 2 slips, each as `{ bar, slips, runs, text }` and a suggested loop `{ fromBar, toBar }` of that bar and the next bar when it exists.
- Progress.tsx card: loads the runs lazily (history.listRuns(songId, 10) then getRun for each id, in small parallel batches, ignoring failures); shows nothing while loading or on failure. Song structure comes from window.pianoLearner.songs.get (look at how Replay.tsx loads a song and its run detail).
- The loop button: saveLoop(appStorage(), songId, { on: true, fromBar, toBar }) from src/shared/loop.ts then navigates to `#/play/<id>` (`#/play` for the sample canon-opening).
- Tokens only, 44 px hit areas, calm wording, no "!".

## Steps
A. pure + tests. B. Progress card + tests + e2e-safe.
