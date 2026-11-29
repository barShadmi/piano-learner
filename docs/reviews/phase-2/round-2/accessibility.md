# Accessibility · phase 2 · round 2
Score: 8/10 (round 1: 8). No Blocking. All 7 round 1 items fixed.
## Polish
1. Review.module.css:122-133: sticky .editorSlot (~515 px) hides focused/playing chips scrolled under it (WCAG 2.4.11). scroll-padding-top = editor height (ResizeObserver) or sticky only when tall enough; e2e at 1280x800.
2. Unfinished scans with same name: put page count + step in accessible name or add time.
3. .chip[data-sounding='true'] beats global :focus-visible; add a focus-visible rule for playing chips.
4. e2e sounding screenshot is faked; show the staff cursor, check >= 3:1.
