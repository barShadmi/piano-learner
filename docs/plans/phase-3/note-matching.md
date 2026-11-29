# Phase 3 task 2: Live note matching (hard)
Goal: compare what Bar plays on the P-121 with the song, live, while the song plays silently in Watch mode ("Playing without sound"): each song note becomes Hit (on time / early / late), Missed, and every key Bar plays that matches no note is Wrong. This is the engine that wait-for-key (task 3), one-hand (5), loop (6) and the score (9) build on. Plain feedback with shape/label as well as colour; no sound is made in the screen code (the engine already plays his keys). Nothing here may delay the audio thread: matching runs in the renderer from MIDI events that already arrive.

Decisions (lead): window rules: a press matches the nearest unmatched song note of the same pitch whose start is within -0.30 s (early) .. +0.30 s (late) of the press; |delta| <= 0.12 s is "on time", otherwise "early"/"late". A song note is Missed when the clock passes its start + 0.30 s with no match. Chords: each chord note is matched separately. A press with no matching note (wrong pitch or outside every window) is Wrong. Pedal events are ignored. Same pitch repeated quickly matches the earliest unmatched note first. Timestamps are in song seconds (the SongClock reading when the key event arrives); the lead-in is just negative time.

## S1 Matcher (builder-plus, hard) - pure TypeScript
Files: `src/shared/matching.ts`, `src/shared/matching.test.ts`. No DOM, no Node.
- `type MatchNote = { id: string; pitch: number; startS: number; durationS: number; hand: 'right'|'left' }`.
- `type NoteResult = { id: string; status: 'waiting'|'hit'|'missed'; timing?: 'on-time'|'early'|'late'; deltaS?: number }`.
- `type WrongPress = { pitch: number; atS: number }`.
- `createMatcher(notes: readonly MatchNote[], opts?: { onTimeS?: number; windowS?: number })` returns `{ press(pitch, atS): { kind: 'hit'; id; timing; deltaS } | { kind: 'wrong' }, tick(nowS): string[] /*ids newly missed*/, results(): readonly NoteResult[], wrongPresses(): readonly WrongPress[], summary(): { total, hit, onTime, early, late, missed, wrong, waiting }, reset() }`.
- `press` and `tick` must be O(log n) or O(window) per call (index notes by pitch, sorted by start); 5000-note songs must be fast. Ids are the song note ids (`Note.id`); `matchNotesFor(song, timed)` helper builds `MatchNote[]` from the song and `songNotesInSeconds` output (look at `src/renderer/src/falling/songTime.ts`; if it lives in the renderer, import its types only or move the pure part to shared without breaking its tests).
- Tests first: on-time/early/late boundaries, a press outside the window is wrong, wrong pitch is wrong, chord of three notes all pressed, only two pressed (third missed after the window), repeated same pitch twice quickly matches two successive notes in order, one press never matches two notes, a late press after a note was already marked missed is wrong (not a hit), tick is idempotent and returns each missed id once, reset, summary numbers add up (total = hit + missed + waiting), 5000 notes under 50 ms total for a full pass.
Acceptance: `npx vitest run src/shared/matching.test.ts` passes; typecheck/lint clean.

## S2 Play wiring and feedback (builder-plus, hard: live MIDI and clock)
Files: `src/renderer/src/screens/Play.tsx` (+css), a hook `src/renderer/src/screens/useMatching.ts` (+test), falling/ and keyboard/ files as needed for marks.
- In Watch mode, create a matcher for the song. Each key-down event from `window.pianoLearner.midi.onEvents` is passed to `press(pitch, clock.nowSeconds())` (no extra work per event; batch events keep their order). A requestAnimationFrame-free tick: call `tick(clock.nowSeconds())` from the existing falling-notes frame loop or a 100 ms interval while playing; reset the matcher on restart, seek, and when Watch starts.
- Feedback (shape + label, not colour alone, tokens only, both themes): a hit note shows a "✓" mark (or label) on the falling note and a short-lived ring on the key; a missed note shows "✗" (muted); a wrong key shows a "✗" marker on that key of the keyboard for a moment (reduced-motion: no animation, mark stays 1 s). A status line under the controls (role=status, updated at most twice a second): "Hit 12 · Missed 2 · Wrong keys 3". When the song ends it says "Finished: hit 38 of 42 notes." (no score yet; task 9 adds the score).
- Listen mode (with sound) does not match. Falling notes keep moving exactly as before; nothing blocks the audio path.
- Tests: the hook with a fake clock and fake midi (hit, wrong, missed after the window, reset on restart), the status text function.
Acceptance: unit tests pass; the Play e2e from phase 1 still passes; screenshots viewed.

## S3 e2e and screenshots (builder)
Files: `e2e/app.spec.ts`. In a Watch run, drive MIDI events through the e2e fake (look at how the e2e injects midi events, if none exists add a test-only hook guarded by PIANO_LEARNER_E2E=1 in non-packaged builds only) and check the status line counts and marks; MATCH_SHOTS screenshots light and dark; 44 px hit areas.
Acceptance: e2e passes (Sound screen e2e fails in this container: known).
