# Round 1 fixes (Blocking: code 1, design 2, student 2, teacher 1)

## Wave 1
**A. Progress** (code B1, teacher B1, words 9-10, a11y 5/7, design 9, student 7, code 11):
- history query that aggregates in SQL (no 500-run cap): rows per song, local day, mode, hands with run count, best % right (+ best timing) and the speed of the best run, plus the true first day; channel `history:progress`.
- Group by setup (mode + hands); Learn and Play along never mixed; speed shown per day; trend compares only same or higher speed ("Up from 60% to 80% speed"), best of last 3 days vs first 3; loop part-way runs are not in the best.
- Words: "Most notes right", "Most on time", "Learn has no timing", "A deleted song", the error sentences, one button in the empty state (not two), empty text: "No runs yet. Play a song to the end in Play along or Learn and it shows up here." (student B2, decided: stopped runs stay unsaved; Play says "This run was not finished, so it is not saved." on Restart/Back mid-run).
- Short chart aria-label, one status line always in the DOM, cancelled flag.
- Seeded e2e screenshots of Progress with about 7 days of mixed runs (evidence for design/a11y/teacher).

**C. Hands** (design B2/7, a11y 1/2, teacher 7, perf 1/2, code 8/9): tokens for the glide (`--dur-fast`, `--ease`), stroke widths plain, dark-theme outline from soft tokens, fingertips fanned apart and moved off the key label, hand zone drawn from the same pose, binary-searched note window and signature kept in a ref, skip work when the clock did not move, each hand moved by compositor-friendly transform (own element), Hands refuses/handles `range`.

## Wave 2
**B. Replay** (design B1, student B1, design 3-6/8, student 3-6, teacher 3-5, words 1/5-8, a11y 3-6, code 2-4, perf 4): crop lanes to the run's pitch range so no sideways scroll at 1280; early press of a note that comes soon is "too early" (not wrong key), time before 0 says "before the song started"; wrong-key words name the right note ("You played D4; the song wanted E4 here."); one set of shapes in lanes, legend and list; chips stay inside lanes and off notes; fixed-height screen; speed buttons "Normal"/"Half speed" with visible label, pressed style like other toggles, secondary Back, fixed Play width; lane region role; status line for jumps; history:add returns the id (no second listRuns); delete dead code; one MARK_WORDS and isBlack; cached colours, windowed drawing, memo list.

**D. Updates and release** (words 2-4, security 1-4, code 5-7/10, perf 6): "Not checked yet." state, error sentence with next step, throttle check() to once a minute, defer startup check while a run is active, release.yml split into build (read) and publish (write, draft release), actions pinned by SHA, tag must be on main, lint/typecheck/test before dist, ASIO SDK checksum in both workflows (if a stable hash can be had, else note in later.md), house code style + prettier check in lint if cheap, move updates IPC into src/main/updatesIpc.ts, indent fix in Play.tsx.

## Later (not fixed, in later.md)
"Hear it" playback in Replay via the engine (teacher 6); frame-time measurement with hands (perf 3) and addRun off the main thread (perf 5); rename the Sound screen (words 4); saving stopped runs part-way.
