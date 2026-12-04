# Phase 5 · tasks 1 and 2: practice history and the Progress screen

Task 1 (every run saved) was built with the history database in the phase 3 leftovers (PR 43): `history.addRun` is called by `usePlayRun` for every scored Watch/Learn run; `history.listRuns(songId?, limit)` reads them. This plan adds the screen that shows them.

## Step P1 (builder-plus): pure progress maths, `src/shared/progress.ts` (+ test, test first)
- `type Day = { day: string /* YYYY-MM-DD in the local time zone */, runs: number, bestPitch: number, bestTiming?: number }`.
- `dayOf(at: number, offsetMinutes?: number): string` (local day; tests pass an explicit offset).
- `perDay(runs: HistoryRun[]): Day[]` oldest first; a run's `score` is checked (unknown shape: accept only objects with numeric `pitchPercent`, `total`, `hit`, optional `timingPercent`; others skipped).
- `perSong(runs, songs: {id,title}[]): { songId, title, runs, firstPitch, latestPitch, bestPitch, change /* latest day best minus first day best */, days: Day[] }[]` ordered by most recent run first; runs of songs no longer in the library keep the title "A song that is gone".
- `weekSummary(runs, nowMs, offsetMinutes): { days: number /* practice days in the last 7 */, runs: number }`.
- `trendWords(change: number, days: number): string`: plain words, e.g. "Not enough days yet to see a trend." under 2 days, "Up 12 points since your first day.", "Down 5 points since your first day.", "About the same since your first day." (|change| <= 2). No jargon.

## Step P2 (builder-plus): the Progress screen
- Route `#/progress` (add to routes.ts, App.tsx, routes.test.ts); Library gets a "Progress" link button next to the others (keep the Tab-order e2e `e2e/sound.spec.ts` in step: add a Tab press if the new link sits before Sound, and keep hit areas 44 px, library layout tests green).
- Screen `src/renderer/src/screens/Progress.tsx` (+ css module, tokens only, light and dark): title "Your progress"; a week line from `weekSummary` ("You practised on 3 of the last 7 days: 9 runs."); a list of songs from `perSong`, each a card with the title, the `trendWords` sentence, "Best: N% right", and a small chart of the best pitch percent per day (SVG, drawn from `days`, no library): a line with a dot per day, a 0-100 vertical scale labelled with text, day labels as text; a visible table alternative below the chart (a `<details>` "Show the numbers" with a real table of day, runs, best right %, best on time %), so colour/shape is never the only signal. Right-hand/left-hand tokens are for hands, not charts: use `--accent` and `--text`. Empty state: "No runs yet. Play a song in Play along or Learn and your runs show up here." with a link to the library.
- Loads with `window.pianoLearner.history.listRuns(undefined, 500)` and `songs.list()`; both failures show a plain sentence and "Try again". Respect prefers-reduced-motion (no animation anyway).
- Tests first: component tests with fake bridges (empty, one song several days, gone song, error), keyboard reachability, the table; routes test; e2e `e2e/progress.spec.ts`: seed runs through `history.addRun` in the page (the real preload bridge), open `#/progress` from the Library link, check the card, the trend words and the table.
- Not allowed: touching the audio engine, Play.tsx behaviour, tokens.
