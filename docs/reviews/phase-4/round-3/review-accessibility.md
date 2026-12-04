# Accessibility · phase 4 · round 3
Score: 9/10. No Blocking.

Polish:
1. No undo for a stray click that moves an edge.
2. 2-handle-focus shots show no ring (programmatic focus after mouse click does not match :focus-visible): focus with the keyboard in e2e/video-import.spec.ts:112 and retake.
3. 110% zoom shots clipped (capture artefact): capturePage, or assert scrollWidth <= innerWidth.
4. The open help popover covers the BAD_RANGE sentence: flow in the page or render the problem first.
