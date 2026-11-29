# Phase 3 task 4: Tempo 25% to 100% with automatic step-up
Goal: Bar can slow a song down to learn it, and the app raises the speed for him when he plays a run well. Applies to Watch, Learn and Listen. The song clock already has a speed (`SongClock.play(speed)`), and song seconds stay song seconds, so matching, the waiter and the falling notes keep working; only real time stretches.

Decisions (lead):
- Steps: 25, 40, 50, 60, 70, 80, 90, 100 percent. Default 100 for a new song; the last tempo is remembered per song in localStorage (`tempo:<songId>`; try/catch every access; works without it).
- Control on the Play screen: a "Tempo" group with a minus button, the value ("Tempo 60%"), a plus button (each at least 44 px, aria-labels "Slower" and "Faster", disabled at the ends), and a checkbox "Step up when it goes well" (on by default, remembered with the tempo).
- Step-up: when a Watch or Learn run reaches the end of the song and it went well (hit at least 90% of the notes and wrong keys at most 10% of the notes, at least 1), the tempo goes up one step for the next run, and a polite status line says "Nice run. Next time: 70%." Never steps up in Listen (nothing is played), never above 100, never when the checkbox is off, never when Bar changed the tempo himself during that run. No automatic step down.
- Changing the tempo while the song moves: Watch and Learn change the clock speed at once. Listen restarts the engine song from the current position at the new speed (stop and start the same way Listen starts, keeping the position).
- Listen at a slower tempo: engine event times are divided by the speed (a song at 50% takes twice as long); the position the engine reports is multiplied by the speed to get song time; the lead-in wait is divided by the speed. The engine's event limit (MAX_SONG_TIME_MS) can cut a slowed-down song: the existing "Listen plays only the first part" line must still be right.
- Colour is not the only signal; tokens only; hit areas 44 px.

## S1 Tempo rules, pure TypeScript (builder)
Files: `src/shared/tempo.ts`, `src/shared/tempo.test.ts`.
- `TEMPO_STEPS = [25, 40, 50, 60, 70, 80, 90, 100] as const`; `DEFAULT_TEMPO = 100`.
- `nearestTempo(percent: number): number` snaps any finite number to the nearest step (non-finite gives 100).
- `slower(percent)`, `faster(percent)`: the neighbouring step, clamped at the ends.
- `wentWell(summary: { total: number; hit: number; wrong: number }): boolean` (the 90% / 10% rule, total 0 gives false).
- `stepUpAfterRun(percent, summary, auto: boolean): number | undefined`: the next step when `auto` and `wentWell` and percent < 100, else undefined.
- `speedOf(percent) = percent / 100`.
- Storage helpers with an injected storage (`{ getItem, setItem }`): `loadTempo(storage, songId): { percent: number; auto: boolean }` (bad or missing data gives 100 and true) and `saveTempo(storage, songId, value)`. Both swallow exceptions.
- Tests first: every function, snapping, ends, a corrupt stored string, storage that throws.
Acceptance: `npx vitest run src/shared/tempo.test.ts`, typecheck, lint.

## S2 Play wiring (builder-plus; hard: true, live clock and the engine song)
Files: `src/renderer/src/screens/Play.tsx` (+css), `playState.ts` if needed, `src/renderer/src/falling/follow.ts` only if the position maths needs it, `src/renderer/src/falling/songEvents.ts` only to scale times (or scale in Play), plus tests.
- Tempo state in PlaySong, loaded from storage on mount, saved on change. All `clock.play(1)` calls become `clock.play(speed)`.
- The Tempo control as in the decisions. While Listen plays, a tempo change restarts Listen at the current song position with the new speed.
- Listen maths as in the decisions (events, position correction, lead-in). Unit-test the pure scaling (a function such as `scaleEvents(events, speed)` and the position conversion) with the tempo at 50% and 25%.
- Step-up at the end of a Watch or Learn run (use the matching summary), with the status line. Reset the "changed by hand" flag on Restart or a new run.
Acceptance: unit tests, typecheck, lint, build, the Play e2e still passes, screenshots viewed (light and dark).

## S3 e2e and screenshots (builder)
Files: `e2e/app.spec.ts`. Tempo buttons change the label and are at least 44 px; at 50% the clock runs at half speed (compare the waiting/held time or the falling notes' progress between two reads); the choice is remembered after leaving Play and coming back; a good Learn run to the end steps up the tempo and shows the status line. `TEMPO_SHOTS` screenshots in light and dark. Tick task 4 in the phase file.
Acceptance: e2e passes (Sound screen, Delay test, sound questions fail in this container; known).
