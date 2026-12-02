# Code · phase 4 · round 1
Score: 6/10

Blocking:
1. scan.py GAP_FRAMES=2 merges repeated same-key notes; the test protects the bug. Fill only 1-frame gaps where the key is still partly coloured, or use a second strip; new synth tests (1-frame gap, 1-2 px outline stay two notes).
2. download.py FORMAT gives 360p (no ffmpeg, so combined format 18). Audio not needed: download video-only avc1 (bestvideo[height<=1080][vcodec^=avc1][ext=mp4]/best[height<=720][ext=mp4]/best); test the format string.
3. One colour per hand: black-key shades, glow, outline will be missed. Match mainly on hue with wider value tolerance and/or optional second shade; move strip higher; extend synth.py (darker black-key notes, outline, glow band, 640x360 H.264 re-encode).

Polish:
4. Frame requests while one runs get VIDEO_BUSY: queue instead; test.
5. stop() writes quit before ending stdin so scan cancel check never fires; download never checks cancel. End stdin without quit; check in yt-dlp hook; kill at once on quit.
6. Committed __pycache__ files.
7. VideoCalibrate.tsx 552 lines: split (useVideoFrame, drawMarks, HandColourPicker, KeyRangeFields).
8. Black-key shift numbers differ between helper/keys.py and videoCalibration.ts: one table/fixture test.
9. Duplicate types VideoNote, VideoSource; hard-coded 21/108.
10. Stray comment in videoSong.ts line 42.
11. Pickup bars (see teacher).
12. Downloaded videos never deleted.
13. Download error text misleading; add Stop for downloads.
14. Review.tsx back link repeated three times: BackLink component.
