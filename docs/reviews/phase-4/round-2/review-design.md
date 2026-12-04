# Design · phase 4 · round 2
Score: 6/10

Blocking:
1. Notes read ~25% too short (demo quarters become dotted eighths + sixteenth rests, all "?"; endToEnd.test.ts fails with PIANOLEARNER_PYTHON). Cause in scan.py: note ends cut ~0.13 s early; the end correction (t_end, end1, lines ~267, 442) does not undo the strip offset like the start correction. Correct ends with the same timing-row rule; run the e2e in CI with PIANOLEARNER_PYTHON.

Polish:
2. Key-count legend hidden; summary has no disclosure marker.
3. Preset labels wrap ("88 / keys").
4. Handles cover the clamped C labels.
5. Scan screen repeats title as status; bar small.
6. "Back to Import video" capital I.
7. 1280x800 side padding differs from other video screens.
8. Missing shots (picking, focused handle, 16:9, download, scan dark/1920).
