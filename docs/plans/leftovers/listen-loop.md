# Leftover C: Listen loop uses the engine's loop (no gap)
Goal: in Listen with the loop on, the engine repeats the section by itself. The screen no longer stops and restarts the engine song at each round end.

Facts: the engine `song.play(events, fromMs, loop?)` (see src/shared/audio.ts `SongLoop`, already wired through main and preload) repeats `[startMs, endMs)` of the song it was given, in the SAME time units as the events and `fromMs` (milliseconds of engine time, i.e. song seconds divided by the speed, see `songEventsPlan` and `engineStart` in src/shared/practice.ts). `song.position()` reports the position inside the range and wraps.

Do:
- `useListenEngine.startListening` / `restartListen` take an optional `loop?: SongLoop` that they pass to `song.play`. When the engine answers with a loop, Listen keeps going across rounds with no restart.
- `useLoopRounds.endRound` for `activity === 'listen'`: do not call `restartListen`; count the round (`setRound`), seek the clock back to `now.listenStart` and keep it playing (the engine has already wrapped on its own). The 1-second position check in `useListenEngine` keeps the clock in step with the wrapped engine position (check `correction()` in src/renderer/src/falling/follow.ts handles a position that jumped back; fix it if a wrap would make the clock jump the wrong way twice).
- The places that start Listen with a loop on (`usePlayRun` listen start, `changeLoop` when Listen runs, tempo change, hands change) pass the loop range for the section in engine ms: `startMs`, `endMs` from the section start/end seconds and the speed. The events handed to the engine must then cover the whole section (the loop range needs events inside it); keep sending only the section's notes as now, so memory stays small.
- With the loop off nothing changes.
Tests first: `useListenEngine`/`Play.test.tsx` style tests (see existing tests): Listen with a loop sends one `song.play` with a loop whose bounds match the section and speed (check at 50% and 100%); a round end in Listen sends no second `song.play` and does not stop the song; a tempo change sends a new play with new bounds; turning the loop off restarts the whole song without a loop. One e2e is not needed.
Files: src/renderer/src/screens/{useListenEngine,useLoopRounds,usePlayRun}.ts, Play.test.tsx (and a new test file if cleaner), falling/follow.ts + test only if needed. Do not touch src/main, src/preload, native/.
Acceptance: affected vitest files (--maxWorkers=2), tsc web, eslint, full `npx vitest run --maxWorkers=4` passes.
