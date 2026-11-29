# Performance and audio latency · phase 2 · round 2
Score: 8/10. No Blocking. Round 1 items 4, 6 fixed. Audio untouched.
## Polish
1. LineStaff.tsx place(): both cursors reset and walked on every sounding-note change; split effects, move sounding cursor by the difference (<1 ms/note).
2. Review rAF tick / LineStaff: next line drawn with no wait during whole-song listen (50-200 ms freeze of marks); reuse one OSMD instance or pre-draw.
3. Review.tsx:371-379: two smooth scrollIntoView per note change; scroll bar only when it changes, chip only when outside view.
4. later.md lacks the round 1 performance items 1,2,3,5,7,8; add them.
5. listUnfinishedScans reads every scan folder serially incl. full draft JSON; Promise.all / small meta.json.
6. No measured start-up/memory table; record at Bar's gate.
