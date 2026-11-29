# Phase 3 task 5: One-hand mode (other hand played or muted)
Goal: Bar can practise just one hand. He picks "Hands: Both / Right / Left". The hand he practises is what he must play; the other hand is shown faded and is not asked of him. In Listen the other hand is either heard or muted.

Decisions (lead):
- Setting "Hands": Both (default), Right only, Left only. Remembered per song (localStorage `hands:<songId>`, try/catch, same style as tempo). A radiogroup with three options, labels "Both hands", "Right hand", "Left hand", each at least 44 px, placed so the Play layout stays at the falling area >= 240 px at 1024x640 (the existing smallest-window e2e) and the controls row does not wrap more than before; if there is no room put it in the same header row as the Tempo control or merge the two into a compact "Practice" group.
- Setting "Other hand" (shown only when one hand is chosen): "Hear it" (default) or "Mute it". It matters in Listen only: the engine song plays the practised hand always, and the other hand only when "Hear it". In Watch and Learn nothing is played by the app (as before: Bar's own keys make the sound).
- Watch and Learn with one hand: the matcher (`matchNotesFor`), the waiter (`stepsFor`) and the end line count only the practised hand's notes. The other hand's notes still fall, drawn faded (alpha 0.4, plus no label/finger) so Bar sees the whole song; they light no key as "play this" (or a faint one), they are never Hit, Missed or Wrong. A key Bar plays that only the other hand has is NOT counted wrong in Watch (it is not asked of him, and it is not a mistake) but also not a hit; in Learn it is likewise ignored.
- Decision made by the lead and to be told to Bar: the app does not play the other hand as a backing track while he plays in Learn, because the song stops and waits; that needs engine pause support and is logged in docs/reviews/phase-3/later.md.
- Changing the hands setting restarts the run (like Restart song) and clears marks.
- Words in plain English, no colour-only signals: a faded note also loses its R/L label; the choice is in text.

## S1 Hands rules, pure TypeScript (builder)
Files: `src/shared/hands.ts`, `src/shared/hands.test.ts`.
- `type HandChoice = 'both' | 'right' | 'left'`; `type OtherHand = 'hear' | 'mute'`.
- `practised(hand: Hand, choice: HandChoice): boolean`.
- `filterNotes<T extends { hand: Hand }>(notes: readonly T[], choice: HandChoice): T[]` keeps the practised hand's notes.
- `engineHands(choice, other): HandChoice` which hands the engine plays in Listen ('both' when choice is both or other is hear; else the practised hand).
- `loadHands(storage, songId): { choice: HandChoice; other: OtherHand }` (bad or missing data gives both/hear) and `saveHands(storage, songId, value)`; injected storage `{ getItem, setItem }`, swallow exceptions (same style as `src/shared/tempo.ts`: read it first and follow it).
- Tests first.
Acceptance: vitest on the file, typecheck, lint.

## S2 Play wiring (builder-plus, hard: true: live clock, matcher, waiter, engine events)
Files: Play.tsx (+css), `useMatching.ts` / `useWaitForKey.ts` only if needed, `falling/FallingNotes.tsx` (fade the non-practised hand's notes; a prop such as `faded: ReadonlySet<string>` or a hand to fade, no React render per frame), `falling/songEvents.ts` (filter by hands for Listen), `keyboard/lit.ts` or the lit logic so a faded hand does not light keys as strongly, tests.
- Matcher notes and waiter steps come from `filterNotes(matchNotes, choice)`; a hands change builds new ones and restarts matching and the waiter (call restart on every change).
- Listen: events from `songEventsPlan` only for `engineHands(choice, other)`. Changing hands or other-hand while Listen plays restarts Listen at the same position, like the tempo change does.
- Wrong keys: in Watch/Learn with one hand, a key whose pitch belongs only to the other hand at the current time is ignored by the wrong-key count (not wrong, not hit). Keep it simple and documented; unit-test it.
- Layout and tokens as in the decisions. The Hands control and the Other hand control are real radiogroups/segmented controls with labels, keyboard operable (arrow keys or tab), focus visible.
Acceptance: unit tests; typecheck, lint, build; the Play/Learn/Tempo e2e still pass; screenshots light and dark viewed (both hands, right only with the left faded, and one-hand Learn).

## S3 e2e and screenshots (builder)
Files: `e2e/app.spec.ts`. Choose "Right hand" on the sample song, start Learn: the waiting line names only right-hand notes (compare with Both: a chord that has a left-hand note names fewer keys); pressing only the right-hand keys moves the song on and ends with "Hit N of N" counting right-hand notes only and no Wrong keys from other-hand keys; the choice is remembered after leaving and returning. `HANDS_SHOTS` screenshots light and dark. Tick task 5.
Acceptance: e2e passes except the three known container failures.
