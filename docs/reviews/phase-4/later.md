# Phase 4: left for later

From round 1 (not built, on purpose):
- Zoom on the keyboard strip in the calibration picture (student 11).
- A second colour per hand for black-key notes (the wide brightness match covers it for now).
- A "Half speed / Double speed" button for a wrong tempo guess, and editing the time signature, the first-beat offset and the key in the review.
- One shared table of black-key shifts for the Python helper and the calibration screen, with a test on both sides.
- Hash-pinned wheels for the bundled Python packages (`--require-hashes`).
- The video picture in the review is kept only in the session that scanned the video; after a restart the review shows no pictures.
- A constant stream of quarter notes with jittered starts can still be read at 50 bpm instead of 100.
- Screenshots of: scan progress in dark and 1920 wide, picking mode, a focused handle, a 16:9 calibration, the download progress.

Real videos: none of this has run on Bar's two real videos (no YouTube access in the build container). Colour tolerance, strip height and glow handling were tuned on synthetic videos only.

Added after round 3:
- Key names (C labels) on the video picture in the review, and Earlier / Later buttons for the picture.
- Spell black keys as flats or sharps by the direction of the line (a Bb passing note in C major shows as A#).
- Advice for starting a new video song (one hand, Learn, 60%).
- A "This looks slow. Double speed?" prompt when the tempo guess is doubtful.
- Notes drawn at about 70% of their length can still be written one value long (held halves) when the video cuts notes more than usual.
- 60 bpm quarter notes can be read as 90 bpm.
- Split Review.tsx (picture column and edit panel), VideoCalibrate.tsx (useBoxHandles, useColourPick), videoSong.ts (note-length rules to videoLengths.ts), scan.py (notes part to scan_notes.py).
