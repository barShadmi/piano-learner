# Code · phase 4 · round 3
Score: 8/10. No Blocking.

Polish:
1. Flaky videoIpc.test.ts (cleanFolder races the test's first file write): expose `ready` and await it in beforeEach.
2. videoSong.ts next-start lookup is O(n^2): one pass; test 15,000 notes.
3. scan.py not split; fields typed Any; `low` should be `gap_low`.
4. VideoCalibrate.tsx 447 lines: useBoxHandles / useColourPick.
5. videoSong.ts 446 lines: move note-length rules to videoLengths.ts.
6. Review.tsx 1164 lines: note in later.md.
