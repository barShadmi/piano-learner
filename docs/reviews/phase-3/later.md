# Phase 3: leftovers (Polish, not Blocking)

## From task 1 (beginner lessons)
- On the "Middle C between the staffs" step at 1280x800 the Next button is below the fold (page about 1000 px tall); it scrolls and the step heading takes focus, but a two-column layout or a sticky Back/Next bar would be better.
- The staff box on a lesson step is full width around a drawing about 250 px wide.
- A wrong key in an in-order lesson step only resets the count ("0 of 3"); a short "that was not the key, start again" hint would help.
- The lessons keep progress in the browser storage of the window (`pianoLearner.lessons.v1`); phase 5 should move it into the history database.
- The Library header now has a "Beginner lessons" link and the empty message has a second one.

## From task 2 (live note matching)
- A short note's missed "✗" is never visible on the falling note: the note ends (leaves the screen at the keyboard line) at the moment it becomes missed, about 0.3 s after its start. Only long notes show the "✗". The status count ("Missed N") still includes every missed note.
- Task 2: the hit ✓ is also not drawn on very short falling notes (about 30 px tall with a hand label); the key badge and ring still show the hit.
