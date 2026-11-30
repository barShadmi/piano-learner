# Phase 3 task 6: Loop a section
Goal: Bar picks a stretch of bars and the song plays it again and again until he has it. Works in Watch, Learn and Listen, at any tempo and with one hand or both.

Decisions (lead):
- A section is a range of whole bars `fromBar..toBar` (1-based bar numbers as shown on the review screen/staff; `song.measures`). It runs from the start of bar `fromBar` to the end of bar `toBar` (start of bar `toBar + 1`, or the song end).
- Control: a "Loop" button in the Play controls opens a small menu (same style as the Hands menu in `HandsMenu.tsx`: button with aria-expanded, panel closed on Escape/focus-out/click-out, 44 px hit areas) with: a switch "Loop on/off", "From bar" and "To bar" number steppers (minus/plus buttons plus a text readout, "Bar 5"; keyboard operable), and a "Whole song" button that resets the range. The button reads "Loop: off" or "Loop: bars 5 to 8". Default: off, range whole song. The range is remembered per song in localStorage (`loop:<songId>`), try/catch, like tempo and hands. Placement: the room on the Play screen is very tight (falling area is 241.6 px at 1024x640, must stay >= 240): put the Loop button in the header next to Tempo and Hands only if it fits; otherwise merge the Tempo, Hands and Loop into one "Practice" row/menu. Verify at 1024x640 with a long title and at 110% zoom (not worse than main: 193.41 px).
- Behaviour: when the clock reaches the section end while Watch/Learn is running, the clock jumps back to `fromS - leadS` (a one-second lead-in before the section so the notes fall in; if the section starts at the song start use the normal lead-in) and the matcher and waiter restart for the new pass (restart on every seek). Marks and counts from the pass before are cleared at the start of each pass but the pass number is shown as text "Pass 3" in the status line. Only notes inside the section count (matcher notes and waiter steps are filtered to the section, like the hands filter).
- A pass that goes well steps the tempo up like the end of a run does (reuse `nextTempoAfterRun`/`stepUpAfterRun` with the pass summary; the existing "changed by hand" flag rules apply) and keeps looping. Wording "Nice pass. Next time: 70%." reuse the step-up text style.
- Listen: the engine song plays only the section, repeated: schedule by restarting the engine song at the section start when the clock reaches the end (same restart helper the tempo change uses). A small gap at the join is acceptable; log it. If the engine event limit applies, the existing cut line still tells the truth.
- Falling notes/keyboard show the section; the sheet view just keeps its cursor behaviour (loop still works from the clock). The legend gets "Looping bars 5 to 8" (text, not colour).
- Turning the loop off while running keeps going to the end of the song from where it is. Changing the range restarts at the section start (idle keeps idle).
- Words: plain English. No colour-only signals. Tokens only.

## S1 Loop rules, pure TypeScript (builder)
Files: `src/shared/loop.ts`, `src/shared/loop.test.ts`.
- `type LoopSetting = { on: boolean; fromBar: number; toBar: number }`; `DEFAULT_LOOP = { on: false, fromBar: 1, toBar: <song length> }` is built by `defaultLoop(barCount)`.
- `clampLoop(setting, barCount)`: integers, 1 <= fromBar <= toBar <= barCount (swap or clamp so from <= to; non-finite gives the whole song).
- `barSeconds(measureStartsS: readonly number[], songEndS: number, bar: number)` or `loopSpan(setting, measureStartsS, songEndS): { startS, endS }`: seconds of the section. (The caller builds `measureStartsS` from `song.measures` and the tempo map: read `src/renderer/src/falling/songTime.ts` `beatToSeconds` and how measures store their start; if a pure helper `measureStartSeconds(song)` is needed put it in `src/renderer/src/falling/songTime.ts` with a test.)
- `inSection<T extends {startS:number}>(notes, span)`: notes whose start is within `[startS - 1e-6, endS)`.
- `loadLoop(storage, songId, barCount)` / `saveLoop(storage, songId, value)`: injected storage, swallow exceptions, bad data gives the default. Follow `src/shared/tempo.ts` and `src/shared/hands.ts` style.
- Tests first: every function, bad data, one-bar loops, last bar, song with one bar, tempo changes inside the section (spans in seconds), unsorted measures ignored safely.
Acceptance: vitest on the file, typecheck, lint.

## S2 Play wiring (builder-plus, hard: true: live clock, matcher, waiter and the engine song)
Files: `Play.tsx` (+css), a new `LoopMenu.tsx` (+test, modelled on `HandsMenu.tsx`), `playState.ts` if needed, `useMatching.ts`/`useWaitForKey.ts` only if needed, tests.
- As in Decisions. Ensure: the jump back happens at most once per pass (guard against the 15 ms and frame loops firing twice), `seek` is always followed by matcher and waiter restart, the Learn waiter never holds at a step outside the section, a pass ends only when the last step of the section is done (in Learn) or the clock reaches the section end (Watch/Listen), and Pause/Restart/Back work in a loop. Restart song goes to the section start (when the loop is on) or the song start.
- The end-of-song "Finished" line is not shown while the loop is on; the status line shows "Pass N · Hit H · Missed M · Wrong keys W".
Acceptance: unit tests, typecheck, lint, build, the earlier Play/Learn/Tempo/Hands e2e still pass, screenshots (light/dark) viewed, layout numbers reported.

## S3 e2e and screenshots (builder)
Files: `e2e/app.spec.ts`. Open the Loop menu with the keyboard, set bars 1 to 2, start Learn, play the right keys for the section, see "Pass 2" appear and the song waiting at the first step of the section again; the range is remembered after leaving and coming back; `LOOP_SHOTS` screenshots light and dark; the button is 44 px. Tick task 6.
