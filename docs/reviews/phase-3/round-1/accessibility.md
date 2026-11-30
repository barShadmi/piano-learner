# Accessibility · phase 3 · round 1
Score: 8/10. No Blocking item. Keyboard, names, 44 px targets, contrast, colour-not-only and reduced motion all checked fine.

1. Polish · Keyboard role=img gives no zone info; add visually hidden zone text (Keyboard.tsx:85,59).
2. Polish · ~8 role=status regions; the run counts chatter; merge the finish, score and best lines into one status (Play.tsx:859-874).
3. Polish · Menu onBlur closes the panel when clicking non-focusable parts (HandsMenu:94, LoopMenu:100, FingersMenu:94).
4. Polish · Loop switch aria-label "Loop" vs visible "Loop on/off" (LoopMenu:122-129).
5. Polish · Mode buttons all describedby the whole hint (Play.tsx:820-840).
6. Polish · Fingers: blank option for no finger (FingersMenu:151).
7. Polish · Panel position fixed at open; recompute or close on resize.
8. Polish · Truncated title only in title attribute.
