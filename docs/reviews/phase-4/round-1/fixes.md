# Phase 4 · round 1 fix list

Merged from the eight reviews. Order = build order. Each group is one builder step (hard ones: builder-plus).

## A. Scan accuracy (hard) — helper/commands/scan.py, download.py, synth.py, tests
1. Repeated notes: no gap fill across a real break. Fill a 1-frame dropout only if the key still shows a share of the note colour; a background/outline frame ends the note. Replace test_a_one_or_two_frame_dropout_is_filled; add 1-4 px gap tests. (code 1, student 1, teacher 1)
2. Colour match on hue and saturation first, wide brightness range (accept down to ~55% of picked value); synth gets darker black-key notes, 1-2 px outline, glow band, 640x360 H.264 re-encode. (code 3, student 2, teacher 2)
3. Strip a few rows above the keyboard top (scaled to key width), start times corrected by measured fall speed. (teacher 7, code 3c)
4. Download video-only avc1 up to 1080p; test the format string. Limit yt-dlp to the youtube extractor, refuse live streams, delete .part/.ytdl after cancel. Better download error text (private/playlist/YouTube changed). (code 2, security 1,2, words 13)
5. Result cap: refuse over 15,000 notes with a plain sentence; MAX_NOTES in videoIpc to match; a >1 MB reply line rejects the request at once. (performance 1, security 8)
6. grab()/retrieve(), MAX_ANALYSED_FPS 30, cv2 threads minus one, helper below-normal priority, stop after 2 min idle. (performance 2,6,7)
7. Stop works: stop() ends stdin without quit during a request; download checks cancel; kill at once on quit. Timeout stops the helper. (code 5, security 2)

## B. Song building — videoSong.ts, review.ts
8. Confidence: unsure only when >~40% of a sixteenth off the grid, length between values, or very short; otherwise 1. Test. (teacher 3)
9. Downbeat offset (pickup), 3/4 vs 4/4, key signature guess. Editing these in review is deferred to later.md unless cheap. (teacher 4,5, code 11)
10. Tempo message in the app's voice, no fix promise; one-line "Half / Double speed" deferred to later.md. (design 8, teacher 6, words 10)

## C. Main process
11. videoStore: reject extensions outside VIDEO_EXTENSIONS; delete downloaded file after the draft is saved and old files + video-tmp leftovers at start; saveDraft builds source from videoId; fs/promises in video:frame; frame requests queue (one in flight, never VIDEO_BUSY). (security 3,4,7, performance 3,4, code 4,12)
12. Remove committed __pycache__, gitignore, exclude helper/tests and __pycache__ from the installer; hashes for wheels (try; otherwise later.md). (security 5,6, performance 8, code 6)

## D. Screens
13. Calibration canvas: tokens for label font and padding, 13 CSS px, clamp labels; lines in --accent with halo, 1 CSS px; handles at 1/3 and 2/3; focus ring two-tone. (design 1,2, a11y 1,3,4,5)
14. Calibration help and words: key-range check text, step numbers, hand button pressed style + wording, status under the buttons and swatches, lowest/highest key names, BAD_RANGE once with aria-invalid/describedby, time as m:ss, "click" not "focus", aria-valuetext, Home/End, click-to-move-edge, slider hint, key-count line, "two different colours" line. (words 1-6, design 3-6,12, a11y 2,6,7,8, student 8-10,12)
15. Hand colour pick guard (background, white/black keys, other hand), shows where it landed. (student 4)
16. Calibration starts from saved marks when coming back from the scan. (student 5)
17. Start screen: example/placeholder, Pick/Choose words, empty-link and no-https cases, Stop for download, cancel on unmount, error under the field with aria. (student 6,7, a11y 11, words 14, code 13)
18. Scan screen: title "Reading the notes", Stop reading, time hint, focus after Stop, status only at start/end, cancel on unmount, one cancel message, no first-person. (design 7, a11y 9,10, performance 5, words 9-11, student 13)
19. Review for video songs: frame picture per line with what "?" means; drop empty "Your song" heading; heading "The notes the app read from the video"; BackLink component; same title throughout; "From a video" and "Back to your songs" everywhere; heading "Not finished yet". (student 3,14, design 9,10, words 16-18, code 14)
20. Plain error words in shared/video.ts, helperProcess.ts, videoIpc.ts, helper/main.py. (words 7,8,15)
21. Code tidy: split VideoCalibrate (hook, drawMarks, HandColourPicker, KeyRangeFields), shared key geometry table with a test on both sides, duplicate types, comment. (code 7-10)
22. New screenshots: scan progress dark and 1920, picking mode, focused handle, 16:9 calibration, download progress.

## Decisions
- Zoom on the keyboard strip (student 11) and a per-hand second colour picker are not built; the wide brightness match covers black-key notes. Listed in later.md.
- Fingering/other deferred items stay as before.
