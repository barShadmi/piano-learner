# Restyle: Polish items left for later
- Split Library.tsx and Play.module.css into smaller files (code).
- Replace look-only CSS-text tests with computed-style e2e checks (code).
- Named custom properties for repeated sizes (720 px column, 44 px) (code).
- Hand drawing stretches over more than an octave when the next group is far away (handPose.ts) (teacher, older than the restyle).
- Screenshots of Sheet and Notes + sheet layouts and a one-hand run for the board (teacher).
- "many eighths and sixteenths" and "Change and drop my changes" wording in SongSettings (words).
- Sound screen: mode hint line ("Fastest gives the least delay but stops other apps' sound.") (words).
- Per-key-press render cost: add a fake-piano chord to play-fps so it is measured (performance).
- Review screen: more grouping on the Check screen if Bar finds it crowded (design).

## From the glass pilot (verifier, 2026-12-11)
- With a very wide font at 960 to 990 px window width, the sidebar is taller than the window and labels like "Lessons" and "Sound & Delay" break mid-word (same as before the glass change).
- On Library, scrolled content shows through the 12 px gap above the floating toolbar.
- Glass is only on the Shell browsing screens; Play, Lesson and Replay stay solid on purpose.
