# Phase 5 · task 4: 2D animated hands following the fingering

Gate (animate skill): shown for the whole of every run, so motion must be small and calm. Purpose: state indication / spatial consistency (where each hand goes next and which finger plays). Hands are content like falling notes, so they keep moving under prefers-reduced-motion, but then they jump to the next spot instead of gliding.

## Step H1 (builder-plus): hand pose maths, `src/shared/handPose.ts` (+ test, written first)
- `handPoses(notes: TimedNote[] with finger/hand, atS: number): { right?: HandPose; left?: HandPose }`
- `HandPose = { hand: 'right'|'left'; anchorPitch: number; fingers: { finger: 1..5; pitch: number; pressed: boolean }[]; }`
- The hand is placed over the notes of that hand that are sounding now or start within the next 0.6 s (the "window"). Finger positions: a finger with a known note this window sits on that pitch; the rest rest on natural neighbours (thumb 1 lowest for right hand, highest for left; one white key apart, clamped 21..108). No fingering in the song: use the suggested fingering already used by Play (`fingerSong`). A hand with no note in the window rests at its last anchor (return the previous pose via an argument `prev?`) and is dimmed.
- `pressed` is true while the finger's note is sounding at `atS`.
- Pure, no DOM. Tests: right hand thumb on C4 with a 5-finger position, left hand mirrored, pressed flag, rest pose, clamped range, no notes.

## Step H2 (builder-plus): the hands display
- `src/renderer/src/keyboard/Hands.tsx` (+ css module, tokens only, light and dark): an SVG overlay above the keyboard strip used in Play (read how Keyboard.tsx lays out keys and reuse its pitch-to-x function; do not duplicate it). Each hand is a simple 2D drawing: palm and five rounded fingers, hand colour token (right blue, left orange), finger number printed on each fingertip, the pressing finger drawn lower with a darker outline (shape, not only colour), the resting hand at 40% opacity with a "R"/"L" label. Hit areas not needed (not interactive); `aria-hidden` with the current instruction already given by the existing text/keyboard hints.
- Movement: position via `transform: translateX(...)` with a 160 ms `cubic-bezier(0.23, 1, 0.32, 1)` transition; under `prefers-reduced-motion: reduce` use no transition (jump). Transform and opacity only.
- Play screen: a "Hands" on/off toggle in the play settings (stored with the other view settings in appStorage, default ON for Watch and Learn, hidden when the keyboard strip is hidden). Shown in Play (Watch/Learn) under the falling lane; the Replay screen is NOT changed.
- Tests first: component test with a fake clock (pose follows time, pressed finger marked, rest dim, reduced motion has no transition class), toggle test, Play test that the toggle persists. e2e `e2e/hands.spec.ts`: open a sample song in Play, hands visible, toggle off hides them; keep Tab-order e2e green (toggle goes in the existing settings group so check sound.spec.ts / play-learn).
- Screenshots 1280x800, light and dark, read them.

## Step H3 (lead): add the "Replay your last run" link on Progress cards (small, PR 45 is in main) with a Progress test.
