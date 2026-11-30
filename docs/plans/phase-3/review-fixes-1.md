# Phase 3 review round 1 fixes

Source: docs/reviews/phase-3/round-1/fixes.md. Steps run in order (shared files). Each step: tests first, then code; run vitest for touched files, typecheck, lint. Update e2e assertions that mention changed words.

## S1 Words (F1, F2, F3, P1, P7, P10)
Files: Play.tsx, playState.ts, useMatching.ts, score.ts, HandsMenu.tsx and their tests, e2e/app.spec.ts.
- Button "Watch (no sound)" -> "Play along (song silent)". Hint: "Listen: hear the song. Play along: you play with the song, silent. Learn: waits for each key." Status in this mode: "You play along. The song is silent." Mode id stays 'watch'.
- Each mode button's aria-describedby points to its own sentence only.
- "Pass N" -> "Round N" in match line and Listen; "Nice pass" -> "Nice run" or "Nice round".
- Step-up text: "Next time: 70% speed." Best line: "New best! 100% right, at 100% speed." / "Best Learn run: 100% right, at 100% speed."
- Run line uses "Right N · Missed N · Wrong keys N" (was Hit). Drop duplicate "Finished: ..." line when score shows.
- "Practise"/"Practising" -> "Practice"/"Practicing".
Accept: grep finds no "Pass " or "Practise" in src; tests green.

## S2 First open and no piano (F4, P5)
- shared/tempo.ts: new song default tempo 50 with step-up on (saved settings unchanged). Update tests.
- Play shows a first-time one-liner "New? Choose Hands: Right, then press Learn." until the song has any saved setting or a finished run (dismiss on first run start).
- Learn/Play along with no piano: status "Connect your piano and switch it on, then press Learn." (or Play along) and do not start; never save a 0% score for a run with no key pressed.

## S3 Best per hands (F5, hard)
- shared/score.ts: key `score:<song>:<mode>:<hands>` (hands both|right|left); isBetter compares tempo first, then right %, timing %, fewer wrong keys; best record stores tempo. Old keys ignored. Line: "New best! ..." / "Best Learn run, right hand only: 100% right, at 70% speed." Tests.

## S4 Menus and labels (P2, P3, P4, P8, P9)
- FingersMenu: hint "Finger numbers: 1 thumb, 2 index, 3 middle, 4 ring, 5 little. Changes follow on the keys." ; "(printed)" -> "(from the music)"; unset shows visible disabled "No finger".
- LoopMenu: hint "Repeats these bars. A bar is one measure."; switch label text matches accessible name (no aria-label override).
- Layout switch: visible "Show:" label; option "Both" -> "Notes + sheet" (aria name too; keep id 'both').
- Menu panels: clicking a non-focusable part inside the panel does not close it (tabIndex -1 on panel or ignore blur during pointer press); Tab-out still closes.
- Keyboard: visually hidden zone sentence with aria-describedby, from zones prop.

## S5 One finish status (P6)
- Run counts line is not role=status. Finish line + score + best are one status paragraph.
