# Phase 3 task 3: Wait-for-key mode
Goal: a third way to play a song, "Learn". The song moves silently like Watch, but at each note (or chord) the song stops and waits until Bar has pressed every key of it. Then it carries on. The sound of his keys already comes from the engine, so the screen makes no sound. Beginner-friendly: nothing is ever missed, there is no hurry.

Decisions (lead):
- Notes that start within 0.05 s of each other are one "step" (a chord). A step is done when every pitch of it has been pressed at least once while the song waits, or was already held down when the song arrived there.
- The song holds exactly at the step's start time (the clock is moved back to that time), so the falling note sits on the keyboard line. While holding, the status line names the keys: "Waiting for you: D3 and F#3." (names from `noteName` in `src/shared/review.ts`).
- Wrong keys do not block; they are counted and marked as in Watch (the live matcher from task 2 runs in Learn too, so ✓ and ✗ marks and "Hit · Missed · Wrong keys" still show; no note is ever Missed while the song waits).
- Learn has no engine song, like Watch. The lead-in (2 s before the first note) plays as normal. Pause, Restart song, and the end-of-song line work as in Watch.
- No new colours or spacing: existing tokens only. A new mode button of at least 44 px height.

## S1 Waiter, pure TypeScript (builder)
Files: `src/shared/waitForKey.ts`, `src/shared/waitForKey.test.ts`. No DOM, no Node.
- `type Step = { startS: number; pitches: readonly number[] }`
- `stepsFor(notes: readonly MatchNote[]): Step[]` (MatchNote from `./matching`): ignores unusable notes (same rules as the matcher: finite startS, pitch an integer 21..108), sorts by start, merges notes within 0.05 s of the step's first note, removes duplicate pitches in a step.
- `createWaiter(steps: readonly Step[])` returns an object with:
  - `reset(fromS)`: the current step becomes the first step with `startS >= fromS - 0.05`; nothing pressed.
  - `holdAt(nowS, down: ReadonlySet<number>)`: returns the step start time to hold at, or `undefined` when the song may go on. It returns a number when there is a current step, `nowS >= step.startS`, and the step is not done. When it first reaches a step it counts the pitches in `down` as pressed. When that completes the step it moves on (and keeps checking the next step the same way, in a loop, in case the next step is also already reached).
  - `press(pitch)`: counts the pitch if the song is holding at the current step (that is, `holdAt` last returned that step) and the pitch is in it; when the step is complete it moves to the next. Returns `true` when this press completed a step.
  - `waitingFor(): readonly number[]`: pitches of the current step still to press, or `[]` when not holding.
  - `done(): boolean`: no steps left.
  - `progress(): { step: number; total: number }`.
- Tests first: chord merge (within and beyond 0.05 s), duplicate pitches, bad notes ignored, holds at the first step after the lead-in, pressing the pitches in any order completes it, a press of a pitch not in the step does nothing, keys already down on arrival count, a press while not holding does nothing, completing the last step gives `done`, reset(fromS) mid-song, 5000 notes (`holdAt` and `press` do not scan all steps: under 50 ms for a full pass).
Acceptance: `npx vitest run src/shared/waitForKey.test.ts` passes; typecheck and lint clean.

## S2 Play wiring (builder-plus because it is live MIDI and the clock; hard: true)
Files: `src/renderer/src/screens/playState.ts` (+test), `src/renderer/src/screens/useWaitForKey.ts` (+test), `src/renderer/src/screens/Play.tsx` (+css), `useMatching.ts` only if needed.
- `playState.ts`: `Mode` gets `'learn'`; `Activity` gets `'learn'`. `playView` gets `learnPressed`, `learnClass`, status "Playing: it waits for you." for `learn`, and `pauseDisabled` false while learning. Keep existing tests passing; add tests.
- `useWaitForKey({ steps, clock, subscribe, keysDown, active })`: while `active`, a 15 ms interval calls `holdAt(clock.nowSeconds(), keysDown)`; when it returns a time, it pauses the clock and seeks it to that time (once, not every tick), and sets `holding` and `waitingFor`; every key-down event from `subscribe` goes to `press`; when a step is completed the hook calls `clock.play(1)` and clears `holding`. It restarts with `restart(fromS)`. Published values change only when they change (no render every 15 ms).
- Play.tsx: new button "Learn (wait for you)" next to Watch, with the Dot and `aria-pressed`, hint text updated ("Learn waits for you to play each note."). `learn()` works like `watch()`: stopListening, activity `learn`, mode `learn`, restart matching and waiter unless resuming a paused Learn, `clock.play(1)`. Matching is active in Watch and Learn. `onEnd` finishes matching for Watch and Learn. While holding, a role=status line says "Waiting for you: D3 and F#3." (shape/text, not colour). Pause while holding keeps the clock paused; Pause then Learn again resumes the waiting.
- The held-keys set for "already down on arrival" comes from the existing `keys.down` state.
- Tests: hook with fake clock and fake midi (holds, resumes after the right keys, chord in any order, wrong key does not release, restart, inactive does nothing, pause).
Acceptance: unit tests, typecheck, lint, build pass; Play e2e from before still passes; screenshots viewed.

## S3 e2e and screenshots (builder)
Files: `e2e/app.spec.ts`. In Learn: the song holds at the first note (clock stays), the status line names the keys, pressing them (MIDI from the main process, as the Watch test does) lets the song move on, a wrong key does not. `LEARN_SHOTS` screenshots in light and dark. Buttons at least 44 px.
Acceptance: e2e passes (Sound screen, Delay test, sound questions bridge fail in this container: known, they fail on main too).
