# Phase 2 · leftovers for later

- Photo clean-up crop: a light table (about 0.8 of the paper's brightness) together with strong uneven light (falling to 0.7) can cut the shaded side of the page. Brightness alone cannot tell shaded paper from a faint table. Bar can press "Use original" on the clean-up screen. Fix later with the OpenCV helper (phase 3) or by flattening the light before looking for the paper edge.
- Clean-up numbers (confidence of the tilt, crop and contrast tuning) were tuned on made-up images only. Tune on real photos of Bar's music.
- Scan folders that Bar abandons are never deleted.
- A damaged scanned PDF page can still come out blank; the error does not say which PDF failed.
- Line splitting: two verses of lyrics under a staff, with staves only 7 to 8 staff-spacings apart, can put the second verse into the next line's picture (row gaps alone cannot tell). Bar can nudge edges on the Lines screen. Piano pages (8va, pedal, dynamics, tempo marks) pass.
- Line boxes are not checked against the page's real size on save (only a 20000 px cap).
- When Bar switches a page between "Use original" and "Use cleaned", the lines found on the other picture are not cleared by the store; the Lines screen must find them again.
