# Round 3 digest (what each Opus reviewer found; the Blocking items were fixed in PR 40)

## Scores: code 8, design 8, student 7, teacher 7, words 8, accessibility 9, performance 9

## Blocking (all fixed in PR 40, check them)
- teacher: Canon left hand bars 2 and 6 had F#2=4 C#3=3 (fifth between fingers 4 and 3). Now a finger span limit; expected 5 3 2 1 per beat group.
- teacher/student: next-step line swapped hands forever. Now a ladder (one hand, other hand, both hands in Learn, Play along at 50%).
- words: "Clean run." praised weak runs. Now only when the run counts towards the step-up.
- student: Learn showed 100% and "New best" after 37 wrong keys. Now "Right first time" (hit out of hit + wrong), also for the 80% best bar.

## Polish left open (in later.md, do not repeat unless worse)
- code: usePlayRun.ts 600+ lines and repeated reset code; dead constants.
- design: Fingers panel over the lanes; finger numbers missing on short notes in Notes + sheet; Lessons header alignment; lesson keyboard shows R/L not finger numbers; empty keyboard on explain-only steps; next step as a button; Practice group look; result card fade.
- student: keyboard does not light the waited key in the Sheet layouts; waiting line has no finger; two-staffs notes have no letters; beats step does not check steady timing; the # vs sharp sign.
- teacher: beats lesson steady check; line-or-space step; Canon needs black keys lesson; Twinkle last note.
- words: octave / bar wording in lessons and Loop panel; Fingers panel wording; Play screen piano line has no next step.
- accessibility: focus after Loop these bars; stepper arrow keys; fewer status regions.
- performance: OSMD window re-render during a run; key press judged by arrival time not event time; fps check weaker than its title; CI has no FPS_MIN.
