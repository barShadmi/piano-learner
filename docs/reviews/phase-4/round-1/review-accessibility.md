# Accessibility · phase 4 · round 1
Score: 8/10. No Blocking.

1. Key lines in --correct fail 3:1 in dark: halo + --accent, 1 CSS px; hint "Thin lines on the keys".
2. Hand button needs aria-pressed style; picking label and mouse-friendly CROSS_WORDS.
3. Handle focus ring two-tone (accent + surface shadow).
4. Top/bottom handles overlap when box short: place at 1/3 and 2/3.
5. C names covered by handle / cut off at right edge: clamp.
6. Single-pointer alternative to dragging (WCAG 2.5.7): click to move nearest edge, or step buttons.
7. aria-valuetext for slider and handles; Home/End.
8. BAD_RANGE announced twice; aria-invalid + aria-describedby on the fields.
9. Live region chatter: announce start/end/errors only; percentage outside live region.
10. Focus lost when Stop disappears: move focus to the first new action.
11. Link error shown under the field with aria-invalid/describedby.
12. Add shots: scan progress dark and 1920, picking mode, focused handle.
