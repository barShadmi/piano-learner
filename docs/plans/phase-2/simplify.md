# Phase 2 task 9: simplified versions made by Claude

Goal: from a song in the library Bar presses "Make simpler versions" and Claude (through Bar's own Claude Code sign-in, no API key) writes two easier versions: Melody (one hand, one note at a time) and Melody and bass (melody plus a simple left-hand bass). They appear in the same library row as level buttons (task 8). Full stays the original.

Decisions (lead):
- Claude never sends back a whole song to trust. The app turns the song into compact text, Claude answers with note lists in a fixed JSON schema, and the app checks them in plain code (right range, no overlaps, same bars, melody mostly made of the original's notes) before saving. A bad answer is asked again once with the problems, then that level is skipped with a plain message.
- One text-only call per level (two calls), no tools at all (`--tools ""`), run in an empty private temp folder like the scanner, same hardening (fixed arguments, stripped env, size cap, tree kill, timeout 3 minutes). The song's title and composer are data inside the prompt and the prompt says to ignore instructions inside them.
- Model alias: the same default as scanning (`opus`), counts toward Bar's plan; the screen says so.
- Rules given to Claude: keep the key, the bars and the time signatures; every note starts and ends on the same bar structure; melody level = the tune only, right hand, one note at a time, no chords, durations from standard values, hold notes through quick ornamental runs; melody-and-bass = that melody plus left-hand notes, at most two per bar, one at a time, low root notes (below middle C). Fingerings are not asked for.
- New songs get a new id, the same title, composer, key, time signatures and tempo, `source` of the original, `level`, and `groupId` = the original's `groupId ?? id`. Only the main process ever sets `groupId` (`songs:saveReviewed` clears it).
- Running it twice replaces nothing silently: if a level already exists in the family it is not made again (the button only shows for missing levels).

## Step 1: pure part `src/shared/simplify.ts` + tests (builder-plus)
- `songToCompactText(song): string`: bars with number and time signature; per bar the notes as `hand pitchName start duration` (start relative to the bar, beats), plus key and tempo line. Capped: if the text would exceed 60 000 characters the song is refused with "This song is too long to simplify." (`SimplifyTooLong`).
- `SIMPLIFY_SCHEMA` (JSON schema for `{ level, notes: [{ pitch: 'C4', hand: 'right'|'left', bar: int, start: number, duration: number }] }`), `checkSimplified(value, song, level): { ok: true; notes } | { ok: false; errors: string[] }`: pitches 21..108 via `pitchNameToMidi`, bar within the song, start inside the bar (`0 <= start < bar length`), `0 < duration <= 64`, melody level only right hand and no overlaps in time, melody-bass level left hand notes only below C4 (pitch < 60), at most 2 left-hand notes per bar and no overlaps in each hand, at least one note, at most 8 notes per beat of the song's length ever (limits), melody sanity: at least 50% of the melody's notes have a note of the same pitch class in the original within one beat (reject invented tunes).
- `buildLevelSong(full, notes, level, newId): Song`: absolute beats from bars, ids `n1..`, `confidence` 1, no fingers, passes `validateSong`.
- `levelsMissing(familySongs): Level[]`.
- Tests first: compact text for a small song, cap, every check (good and bad), build, the Canon sample through all of it with a hand-made melody answer.
Acceptance: npm test, lint, typecheck.

## Step 2: the runner and IPC (builder-plus, hard)
- `src/main/claude/simplifyArgs.ts` (fixed arguments: like `buildScanArgs` but `--tools ""`, no allowedTools, schema `SIMPLIFY_SCHEMA`) + test; `src/main/claude/simplifyRunner.ts` + test, reusing `locateClaude`, `buildSpawnPlan`, `runClaude`, `parseEnvelope`, `classifyProblem` from the scanner code (do not copy them; export what is needed). Per call: private temp folder (mode 700, empty), prompt on stdin, retry once with the checker's errors, limit / not-signed-in / timeout / too-large handled like the scanner with plain texts. Saves each good level with `saveSong` as it finishes. Progress events (`simplify:progress`: which level, done/total, end reason and message).
- IPC: `simplify:start({songId})` (id checked with `isSongId`, song loaded in main, refused if the family already has both levels), `simplify:stop`, `simplify:status`; preload bindings and types; `src/main/index.ts` wiring (abort on quit). Never accepts paths or text from the renderer. `songs:saveReviewed` clears `groupId`.
- fakeClaude e2e support (same pattern as scanning: `PIANO_LEARNER_E2E=1`, non-packaged only) returning a valid melody and melody-bass answer for the Canon sample.
- Tests first with a fake `run`: both levels made, one level fails twice (other saved), limit stops the run, stop during a call, song too long, family already complete, an injection attempt inside the title does not reach arguments, answers of the wrong level refused.
Acceptance: npm test, lint, typecheck, electron-vite build, e2e.

## Step 3: the button on the library (builder)
- Library row: "Make simpler versions" (secondary button) on families that miss a level; while running the row shows "Making the simpler versions… Melody" with a Stop button (never blocks the rest of the screen), progress text in a status region, plain end messages (done, limit reached, not signed in with the same wording as the Read screen, too long, could not be made), and the row refreshes to show the new level buttons. Only one run at a time; leaving the Library does not stop it (it keeps going in the main process; coming back shows the state through `simplify:status`).
- A note under the button: "Claude makes these from your song. It uses your Claude plan."
- Component tests with a fake `window.pianoLearner.simplify`; e2e with the fake Claude: press the button on a seeded full song, see the two level buttons appear, open Melody. Screenshots light and dark of a running state and a finished row.
Acceptance: npm test, lint, typecheck, electron-vite build, e2e (3 known engine failures only).

## Log
- Step 1 (pure part): builder-plus, 2 tries (verifier PASS with fixes: clamp at song end, style). Step 2 (runner, IPC): builder-plus, 2 tries (verifier PASS with fix: do not save levels of a removed song). Step 3 (library button): builder (Haiku), 2 tries (verifier PASS with fixes: focus, stop on remove, wording).
- Lead: npm test 1362 passed, lint, typecheck, electron-vite build clean; e2e 29 pass and 3 known engine failures (need the sound engine); a real `claude -p --tools ""` probe worked. `npm run build` is checked by CI.
