# Round 1 fixes

Blocking items (5), merged and de-duplicated:

F1 (words 1, student 2, teacher 8) Watch naming. Rename the button "Play along" (song silent). Hint: "Listen: hear the song. Play along: you play with the song, silent. Learn: waits for each key." Status: "You play along. The song is silent."
F2 (words 2) Replace "pass" with "round" everywhere Bar sees it.
F3 (words 3) Units: "Next time: 70% speed." and "New best! 100% right, at 100% speed."
F4 (student 1) First open of a song: tempo 50% with step-up on, plus a one-line first-time hint "New? Choose Hands: Right, then press Learn." Not changing the Hands default for the Canon sample (no song-specific hacks); the hint covers it.
F5 (teacher 1) Best run per song, mode and hands choice; compare tempo first, then right %, timing %, wrong keys; show hands in the line.

Quick Polish done in this round (cheap, same files):
P1 "Practise" -> "Practice" (words 8, design 5).
P2 Fingers panel hint line and "(printed)" -> "(from the music)"; "No finger" visible option (words 5, student 7, a11y 6).
P3 Loop panel hint "Repeats these bars. A bar is one measure." and Loop switch name matches visible text (words 7, student 9, a11y 4).
P4 Layout switch gets visible "Show:" label and "Notes + sheet" (student 3).
P5 No piano: Learn/Watch show "Connect your piano and switch it on." and a run with no piano is not saved (student 4).
P6 Merge finish, score and best lines into one status; run counts are not a live region (a11y 2).
P7 Mode buttons describe only themselves (a11y 5).
P8 Menu panels stay open when clicking non-focusable parts of the panel (a11y 3).
P9 Keyboard zone text for screen readers (a11y 1).
P10 Run counts use "Right" like the score (words 4).

Left for later.md (bigger, not Blocking): Play.tsx split, header regrouping, score block visual weight, Fingers panel placement, sheet strip in Both, lesson additions, fingering cases, step-up rule, hit window, run feedback, Pixi app reuse, OSMD windowing, wait-for-key ceiling, e2e flake cleanup, SQLite for best runs.

Disagreements: none that touch CLAUDE.md or plan.md. Design wants a Practice menu regroup; that is a layout rework, so later.
