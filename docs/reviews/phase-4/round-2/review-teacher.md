# Piano teacher · phase 4 · round 2
Score: 6/10

Round 1 items 1,2,4,5,6,7 fixed. Item 3 (the "?" rule) is right but the result is not.

Blocking:
1. videoSong.ts length step: the demo's quarter notes (drawn 0.12 s short) come out as dotted eighths (0.772/0.9=0.858 -> 0.75) with "?" on all 8; src/main/video/endToEnd.test.ts fails with PIANOLEARNER_PYTHON set (expected "72:right:0:1", got "72:right:0:0.75"). Fix: set length from the time to the next start of the same hand (IOI): if measured length >= ~60% of the IOI write legato up to the next start; else round to a note value; last note keeps the old rule; no length doubt when the IOI rule decided. Vitest: quarters drawn 20% and 35% short stay quarters without "?". Run endToEnd.test.ts in CI with Python.

Polish:
2. Song settings row in review (time signature, first note on beat N, key, half/double speed) - deferred to later.md.
3. Spell black keys as flats when the line goes down, sharps when up, in key 0.
4. Tell Bar how to start a new video song (one hand, Learn, 60%).
