# Phase 2 task 8: song library (list, open, delete, levels)

Goal: the library lists every song, opens it on the Play screen, removes it, and understands levels: one song can come in three versions (Melody, Melody and bass, Full) made by Claude in task 9, shown as ONE row with level buttons.

Decisions (lead):
- A family is every song with the same `groupId` (the id of its full version). `Song` gets an optional `groupId`. A song with no `groupId` is its own family. A song's level is `song.level ?? 'full'`.
- One row per family: title, composer, "Scanned" or "Imported" (from `source.kind`; sheet = Scanned, midi/musicxml = Imported, video = From video), note count of the full version, and level buttons only when the family has more than one level. Each level button opens that song at `#/play/<id>` (44 px, label "Melody", "Melody and bass", "Full"). A family with one song shows a single "Play" button as now.
- Remove removes the whole family; the confirm text says so when there is more than one version ("Remove this song and its simpler versions?"). The existing Yes/Keep confirmation stays (the phase 1 review passed it).
- The sample stays first, without remove.
- Newest first is not possible without dates, so the list stays sorted by title.

## Step 1: data (builder)
Files: `src/shared/song/types.ts` + `validate.ts` + tests (`groupId?: string`, a lower-case UUID like song ids when present, else invalid), `src/shared/songs.ts` (`SongSummary` gets `level: 'melody' | 'melody-bass' | 'full'`, `groupId: string`, `kind: 'sheet' | 'midi' | 'musicxml' | 'video'`; `summaryOf` fills them with `level ?? 'full'` and `groupId ?? id`), `src/main/songStore.ts` + test (`deleteSong(dir, id)` removes the song and every song of the same family and returns how many were removed; `listSongs` unchanged apart from the summary), `src/main/scanStore.ts` known-fields copier keeps `level` and `groupId` (+ test), `src/main/ipc.ts` + test (`songs:remove` still returns a boolean, true when at least one was removed), preload types.
Tests first. Acceptance: npm test, lint, typecheck.

## Step 2: the library screen (builder)
Files: `src/renderer/src/screens/Library.tsx` + css module + `Library.test.tsx` (new or extended), `e2e/app.spec.ts`.
- Group summaries by `groupId` into rows (pure helper `groupSongs(summaries)` in `src/renderer/src/library/groupSongs.ts` + test: levels ordered Melody, Melody and bass, Full; the family title/composer from the full version, else the first; families sorted by title).
- Rows as in the decisions. Light and dark, tokens only, 44 px targets, keyboard.
- Component tests with fake `window.pianoLearner.songs`: single song, family of three, delete confirm text for both, remove calls once and refreshes, list error text, empty state.
- e2e: put two songs of one family into the songs folder through the existing test hook (look at how e2e seeds songs; reuse), see one row with three level buttons, open "Melody" and reach `#/play/<id>`; remove the family and see it vanish. Screenshots light and dark at 1280x800 of a library with the sample, a scanned song, an imported song and a family of three.
Acceptance: npm test, lint, typecheck, electron-vite build, e2e (3 known engine failures only).

## Log
- Step 1 (data): builder (Haiku), 1 try (one fixture fixed by the lead). Verifier: PASS. Step 2 (screen): builder (Haiku), 2 tries (verifier PASS with fixes: focus after remove/keep, "only" label for lone simpler versions, unknown level guard).
- Lead: npm test 1258 passed (builder run), lint, typecheck, electron-vite build clean; e2e 26 pass, 3 known engine failures. `npm run build` is checked by CI.
