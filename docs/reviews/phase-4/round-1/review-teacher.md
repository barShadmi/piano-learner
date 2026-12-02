# Piano teacher · phase 4 · round 1
Score: 5/10 (read from code and screenshots; no real video tested)

Blocking:
1. scan.py GAP_FRAMES=2 merges repeated same-key notes (50 ms gap becomes one note). Fill a dropout only when the key pixels are still near the note colour; consider a second strip higher up; change the test so a 50 ms gap gives two notes, add a 1-frame dark gap test.
2. One colour per hand, matched on full HSV distance: black-key notes (darker shade), faded edges, glow will be missed. Match mainly on hue with looser value; maybe optional second colour per hand; add synthetic tests (35% darker black-key notes, faded edges, glow band).
3. Confidence 1 - off/(stepS/2) flags almost every note "?" (7 of ~10 on a clean video). Mark unsure only when really doubtful (>~40% of a sixteenth off grid, length between values, very short/faint); tests.

Polish:
4. Pickup bars and 3/4: choose bar offset and meter; let Bar change them in review. Becomes Blocking if one of Bar's videos needs it.
5. keyFifths always 0: guess the key from pitch classes; editable in review.
6. Tempo-doubt message promises a fix the review cannot give: add half/double speed or reword.
7. STRIP_ROWS=4 sits in the glow: start higher and correct start times by fall speed.
8. Nothing suggests how to start a video song (one hand, Learn, slower): add a line or preselect.
