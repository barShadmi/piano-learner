# Student · phase 4 · round 1
Score: 4/10 (walked the built app with the real helper and synthetic videos)

Blocking:
1. Repeated notes on one key merge when the gap is 80 ms or less (GAP_FRAMES=2). Break at any colour change; synth tests with 1-4 px gaps.
2. Black-key notes drawn at 65% brightness vanish silently (TOL_ABS 0.30). Match mostly on hue/saturation, wider brightness, or a second shade per hand; synth test.
3. Review of a video song has nothing to check notes against: show the video frame for each line (video.frame at the line's start); say what "?" means for video.
4. A click on the background is accepted as a hand colour. Warn or refuse when near background, white/black, or the other hand's colour; show where the pick landed.
5. "Back to the keyboard marks" loses all marks: start VideoCalibrate from the saved calibration.

Polish:
6. Download: no Stop; navigation after unmount; second try fails with busy.
7. Empty link: "Paste a YouTube link first."; accept links without https.
8. Mouse picking words; tell Bar to move the moment slider if no note is visible.
9. Number the calibration steps; say under the button what is missing.
10. Key-count help line.
11. Keyboard strip too small: zoom or larger picture.
12. "No notes found": hands must be two different colours.
13. Scan: time estimate; leaving stops reading.
14. Keep one title all the way (demo vs Video demo tune vs Video).
