# Design · phase 4 · round 1
Score: 7/10

Blocking:
1. Calibration canvas C-labels use non-token font (px sans-serif sized from video width) and off-scale padding; render at 13 CSS px from --font-sans/--text-sm, padding from --space-1/--space-2, clamp last label inside the box (VideoCalibrate.tsx ~207-216).

Polish:
2. Key guides use --correct and form a dense green cage: use --accent with a --surface halo, 1 CSS px, octave lines strong, others faint; change the hint.
3. Hand buttons need aria-pressed style; picking message should sit under the buttons and start with the hand.
4. "Left hand colour picked." is far from the swatch: move status into "Your marks" panel with reserved min-height.
5. Calibrate page title/padding differ from Start and Scan: align.
6. "Moment in the video": label and value on one row; aria-valuetext.
7. Scan progress screen: title "Reading the notes", show video title, wider bar, Stop label "Stop reading"; add dark and 1920 shots, tempo-doubt and error states.
8. Tempo-doubt message in the app's voice, not "I".
9. Review heading for video songs: "The notes the app read from the video".
10. "From a video" in both library places; "Back to your songs" on all video screens.
11. Link field placeholder/example.
12. Show "In the app: blue/orange" hint beside the picked swatch.
13. Add shots: 16:9 calibration at 1280x800 and the download progress state.
