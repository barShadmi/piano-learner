# Sight-reading drills

Modelled on how a graded sight-reading test works: graded levels, one try, no next-note hint, pitch and timing scored separately, and the result names the level reached.

## Decision
The lines are made by the app itself from rules and a random seed, not by Claude. They appear instantly, work offline, never use Bar's Claude plan limits, and a line can be rebuilt from its seed. (The coordinator note said "Claude-made"; this is a deliberate change, told to Bar.)

## What Bar gets
A "Sight-reading" item in the sidebar. The screen shows a fresh line of 4 bars on the sheet (with the moving cursor, no keyboard marks and no falling notes). He presses Start, hears a count-in, plays the line once, and gets: Notes right (pitch), On the beat (timing), and "Level N: <name>". 80% notes right and 60% on the beat moves him up one level next time; anything less repeats the level with a new line (it never drops a level, no nagging text). "New line" button gives another line at the same level. The level reached is remembered.

## Levels (pure, `src/shared/sightReading.ts`)
1. Right hand, C position (C4 to G4), quarter notes, 4/4, steps and repeats only.
2. Right hand, C position, quarter and half notes, small skips.
3. Right hand, whole octave C4 to C5, quarter, half, eighth pairs.
4. Left hand alone, C3 to C4 position (bass clef), quarter and half notes.
5. Both hands, one note each, hands 3rds-apart, quarter/half notes.
6. Right hand with one sharp or flat key (G major or F major), quarters, halves, eighths.
7. Both hands, key of G or F, eighth notes allowed, left hand a note per beat or half.
8. Both hands, key D or Bb, dotted halves and eighths, small jumps.
Tempo: 60 bpm at levels 1-3, 70 at 4-6, 80 at 7-8 (4/4, q = bpm; stays readable).

## Steps
A. (pure) `src/shared/sightReading.ts`: `LEVELS` (number, name, description), `makeLine(level, seed): Song` (a valid internal Song, 4 bars, ids n0.., hand set, key signature in keyFifths, tempos, measures; deterministic from the seed; uses a small seeded PRNG, e.g. mulberry32; every pitch in the level's range and in the key; a line never starts with a rest and never has the same pitch more than 3 times in a row), `scoreReading(summary: MatchSummary): { pitchPct, timingPct, passed }` (pitch = right notes / total notes; timing = on-time / right notes, 0 when none; passed = pitch>=80 and timing>=60; a line with no key pressed gives 0 and passed false) and `readingStore` (`loadSightReading(storage)` / `saveSightReading(storage, state)` under key `pianoLearner.sightReading` with `{ level, best: Record<level,{pitchPct,timingPct}>, lines: number }`; damaged data = defaults; `afterLine(state, level, score)` returns the next state: passed raises level by one up to 8, never lowers, keeps the best per level). Tests first; check every level over 200 seeds against its rules.
B. (screen) `SightReading.tsx` in the Shell (look at Lessons.tsx and Shell.tsx for how a screen and a sidebar item are added; routes.ts gets `#/sight-reading` -> 'sight-reading', App.tsx renders it). Uses SheetView and a SongClock, `useMatching` (raw, active only while the run goes, subscribe like Play does with window.pianoLearner.midi.onEvents), the count-in clicks from `useClicks`-style calls to `window.pianoLearner.clicks.play` (one bar, then the clock runs; reuse src/shared/clicks.ts), shows "Connect your piano" when no piano (like Play's pianoConnected), result card with Notes right / On the beat / Level reached, Try again (same line), New line, and a Level line "Level 3 of 8: <name>". No keyboard marks, no next-note hint, no key highlight. Sound for the keys is the engine as always. Gentle copy, no guilt. Design tokens only, 44 px hit areas, focus rings, keyboard friendly, light and dark.
C. Tests for the screen (flow: count-in clicks sent, keys scored, result, level up saved), e2e-safe, bridge and Tab-order specs if touched, and CSS tests pattern like the other screens (look at screenStylesCss.test.ts).
