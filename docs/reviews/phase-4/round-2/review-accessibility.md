# Accessibility · phase 4 · round 2
Score: 9/10. No Blocking. Round 1 items 1-4, 6-11 fixed.

Polish:
1. C names still sit under the handles: clamp to box.left + half + --space-5 and the right side likewise (drawMarks.ts:69).
2. A click without a hand button moves the nearest edge silently: announce it and offer Undo, or only move within 48 px and otherwise say "Press a hand button first to pick a colour."
3. BAD_RANGE role="alert" interrupts while typing: remove role, keep aria-invalid/describedby.
4. "How to check the keys" summary has no disclosure cue: list-item or ▸/▾ marker, underline.
5. Focus lost after the download ends or stops (Video.tsx): move focus to the link field or error.
6. More screenshots: scan progress dark/1920, picking mode, handle focus, download with Stop, link error.
