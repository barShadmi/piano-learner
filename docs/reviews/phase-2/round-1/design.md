# Design · phase 2 · round 1
Score: 7/10. Nothing Blocking (tokens only, hand colours always have a second signal, hit areas ok, both themes hold).
## Polish
1. Clean.tsx:271-276, Lines.tsx:324-328: filled "Done" goes back a step; make the forward link the filled button, rename the other "Back to pages" (outline, first).
2. Review: at 1280x800 the "Selected note" editor is below the fold and the line picture scrolls away. Make the left column (picture + editor) sticky on wide screens.
3. Review editor buttons: group in rows Pitch / Length / Hand / Delete (Delete alone, --wrong border).
4. Review "Play the right key": "No piano connected" shown with "Waiting for your key"; disable the button when no piano.
5. Line tabs show "1" / "2 ①"; label "Line 1", "Line 2 · 1 to check".
6. Clean/Lines dark: picture frame filled with --key-white glares; frame --surface-raised, paper colour only on the image box.
7. Clean: "Use original/Use cleaned" and tilt have no selected state; add aria-pressed + pressed style, 2px --text border on chosen picture.
8. Library simplify-done: three equal filled buttons without a verb; "Play:" label, one filled.
9. Read.tsx:199 shows raw file path; show "Claude is ready." and put path in a Details disclosure.
10. Sheet: "Listen" label off-centre (empty dot slot).
11. Sheet: second line cut by keyboard, 60px blank above tempo, cursor band covers note (in later.md).
12. Screenshot set lacks scan, falling notes and 1920x1080; add for round 2.
