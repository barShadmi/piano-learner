# Accessibility · phase 2 · round 1
Score: 8/10. No Blocking. Contrast of all phase-2 token pairs passes; not colour alone; hit areas ok; reduced motion ok.
## Polish
1. SheetView.module.css:8-9 / SheetView.tsx:137: scroll area is a Tab stop but `.wrap` outline overrides the focus ring; give a visible focus style, tabIndex 0, role region, aria-label "Sheet music".
2. Review.tsx:426-435, 630-632: after Delete on a chip, focus is lost; set focus to the neighbour (or "Add a note").
3. Review.tsx:463-477: Next/Previous problem clear the message; announce "Line 2, bar 3: F4, quarter, right hand, not sure."
4. Review.tsx:864-868: aria-label "Note name" replaces visible label (WCAG 2.5.3); remove aria-label or use aria-describedby.
5. Review.module.css:230-234: selected chip looks the same as the focus ring; mark selection with a border + bold.
6. SheetView.tsx:76: cursor band alpha 0.5 hides the note; ~0.2 or draw behind notes.
7. Review.tsx:616-634: Esc should cancel waiting even in the note-name field; aria-disabled + describedby when no piano.
