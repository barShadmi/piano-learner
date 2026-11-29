# Piano teacher · phase 2 · round 1
Score: 7/10.
## Blocking
1. Review.tsx ~525-570: while a line/song plays, nothing shows which note sounds. Unsure marks caught 2 of 8 real mistakes, so Bar finds the rest by ear and cannot tell which chip is wrong. Light up the sounding chip and its bar box (shape/outline, not colour alone), scroll into view; add "Listen to this bar" in each bar box.
## Polish
2. review.ts:40-47 noteName always sharps; use flats when keyFifths < 0 like toMusicXml.
3. Chips show no beat position and no rests; a missing note looks like a correct bar. Show beat, show rests.
4. Draw the read notes on a small staff under the picture (OSMD via toMusicXml).
5. Selecting/changing a note should sound it once through the engine.
6. Review.tsx:59 lengthName fallback "0.333… beats": name triplets / round.
7. Sheet: cursor band covers the bass note; paler/outline; light next keys (later.md).
8. check.ts: a tie between different pitches is a slur misread; mark unsure (would catch 3 of 8).
9. Bar labels count from song start, not printed numbers; pickup as bar 0.
