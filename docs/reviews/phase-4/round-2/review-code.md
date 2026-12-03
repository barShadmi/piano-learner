# Code · phase 4 · round 2
Score: 8/10. No Blocking. All round 1 Blocking items fixed with tests.

Polish:
1. scan.py (456 lines) hard to follow: 10-value tuple from _look, 10 parallel lists, 8-param extract_notes, timing rule written three times. Use KeyLook/Strip types, one row_to_seconds, split break detection into scan_notes.py.
2. VideoCalibrate.tsx 445 lines: add useBoxHandles and useColourPick hooks.
3. Black-key shifts still differ between helper/keys.py and videoCalibration.ts: copy the Python numbers now; shared table later.
4. download.py imports CANCELLED/stdin_closed from scan.py: move to helper/cancel.py.
5. Dead alias FAILED = NETWORK in download.py.
6. Two idle stops (Python and main): keep main's; remove Activity/_watch_idle or make Python's much longer.
7. Stale header in videoSong.ts ("4/4 bars").
8. Back link choice repeated in Review.tsx: compute once.
