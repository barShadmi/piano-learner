# Phase 3 task 8: Hand zones and finger numbers on the keyboard and falling notes
Goal: Bar sees at a glance which part of the piano each hand plays in this song, and the finger number on the key that is lighting up.

State now: the falling notes already draw hand colour and finger number (task 7, `label.ts`). A song-lit key shows a bar and a letter "R" or "L". The keyboard has no finger numbers and no zones.

Decisions (lead):
- **Finger numbers on keys.** A song-lit key's letter becomes the hand letter plus the finger: "R2", "L5" (finger only when the note has one). The finger comes from the fingered notes (`fingeredTimed`/`shownTimed` in Play.tsx), not from `timed`. `SoundingTracker` gets `fingerByPitch(): Map<number, Finger>` (same rule as `byPitch`: the first note of a pitch wins) and `FallingNotes` passes it as a second argument of `onSounding(byPitch, fingerByPitch)`, only when the set changes (no per-frame allocation). Play.tsx keeps `songFingers` state and gives `Keyboard` a `fingers` prop.
- **Hand zones.** Pure function `handZones(notes, fadedHand?)` in `src/renderer/src/keyboard/zones.ts`: for each hand with notes in the section being practised (the same notes the falling notes show: `shownTimed`), the lowest and highest pitch. Returns `{ right?: {low, high}, left?: {low, high} }`. The faded hand (the one Bar does not practise) has no zone. A zone is drawn as a thin band along the TOP edge of the keys (inside the keyboard's existing height, so the falling area does not shrink): from the left edge of the lowest key to the right edge of the highest key of the range, hand colour token, with a letter label "R" or "L" at the band's left end and a different border pattern (right solid, left dashed) so colour is never the only signal. The band is `aria-hidden` and the keyboard's accessible name stays "Piano keyboard"; a visually hidden line "Right hand plays from C4 to G5. Left hand plays from D2 to A3." is added under the keyboard (class sr-only already in the app? if none, use the existing visually-hidden pattern in the CSS) so a screen reader gets it too.
- Zones are computed for the whole song when the loop is off and for the loop section when it is on (that is what `shownTimed` is).
- Tokens only, no raw colours; keys and zones in light and dark; no new motion.

## S1 Pure parts (builder)
Files: `src/renderer/src/keyboard/zones.ts` + `zones.test.ts` (handZones plus `zoneText(zones)` giving the hidden sentence using `noteName` from `src/renderer/src/keyboard/layout.ts`), `src/renderer/src/falling/sounding.ts` (+ its test): `fingerByPitch()`. Tests first: one hand only, both hands, faded hand removed, no notes, single note (low = high), notes outside 21..108 ignored, first-note-wins for fingers, notes with no finger left out.
Acceptance: vitest, typecheck, lint.

## S2 Keyboard, FallingNotes and Play wiring (builder-plus, hard: true: FallingNotes frame loop and the live Play screen)
Files: `Keyboard.tsx` (+css, +test): props `fingers?: ReadonlyMap<number, Finger>` and `zones?: HandZones`; the letter shows "R2". `FallingNotes.tsx`: second argument of `onSounding`, no new allocation per frame. `Play.tsx`: `songFingers` state, `zones = useMemo(handZones(shownTimed, fadedHand))`, hidden sentence. Keep the keyboard height unchanged and the falling area >= 240 px at 1024x640 and not worse than main at 110% zoom. The existing Keyboard tests and e2e must still pass.
Acceptance: unit tests, typecheck, lint, build, existing e2e (Play, falling notes, Watch, Learn, Loop, Hands, Fingers), screenshots in light and dark viewed, layout numbers reported.

## S3 e2e and tick (builder)
`e2e/app.spec.ts` test: on the sample song the left-hand zone and right-hand zone bands exist with labels "L" and "R" and a band's left edge sits over the lowest key of that hand; while Learn waits at the first note, the lit key shows a letter with a finger number matching the falling-note label; Right-only hand choice removes the left zone; `ZONES_SHOTS` screenshots light and dark. Tick task 8.

## Builders and verdicts (log)
- S1 (pure parts): builder, 1 try, PASS (Opus verifier).
- S2 (Keyboard, FallingNotes and Play wiring): builder-plus, 1 try, PASS (verified by a Sonnet verifier because the Opus verifier hit its weekly limit).
- S3 (e2e and tick): builder, 1 try. The e2e test "Zones: the keyboard shows where each hand plays and the finger on the lit key" was added and passes with the S2 code.
