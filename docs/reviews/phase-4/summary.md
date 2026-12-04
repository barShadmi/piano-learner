# Phase 4 review summary (video import)

Three rounds. Scores per round are in `round-3/../scores.md` (copy below).

| Reviewer | Round 1 | Round 2 | Round 3 |
|---|---|---|---|
| code | 6 | 8 | 8 |
| design | 7 | 6 | 9 |
| student | 4 | 7 | 9 |
| teacher | 5 | 6 | 8 |
| words | 6 | 7 | 9 |
| accessibility | 8 | 9 | 9 |
| performance | 7 | 9 | 9 |
| security | 8 | 9 | 9 |

No Blocking item is left (round 1: 14, round 2: 2, round 3: 0).

## What changed
- Round 1: repeated notes no longer merge; black-key shades, outlines and key glow are matched; downloads use a video-only stream up to 1080p; unsure notes only when really unsure; pickup bars, 3/4 and a key guess; stop, timeout and too-big replies handled; downloads cleaned up; plain error words; calibration help, colour guard and restore; a video picture per line in the review.
- Round 2: the demo tune came out as dotted eighths (a 17 ms frame-rounding shortfall flipped the length rounding; the scan itself was within one frame). Note lengths now follow the video's usual cut, with rests and held notes kept. The real-helper tests now run in CI. Calibration words and layout.
- Round 3: flaky test, slow loop, words, Undo for a stray click, help box never covers the error, focus-ring and zoom screenshots.

## Left on purpose
See `later.md`. Nothing has been run on Bar's two real videos: the build container cannot reach YouTube. Real-video tuning is part of Bar's gate check.

## Extra rounds 4 to 7 (Bar asked for 10/10 everywhere)
Built what was parked in later.md: strip zoom, note-length controls with prompts (named "Note lengths", not speed), Song settings (bar length, pickup, key) with undo and a closed disclosure, key names and Earlier/Later on the review picture, kept pictures after restart, flat/sharp spelling saved in the song, drawn-share note-length measurement, hash-pinned wheels, one shared black-key table, one Stop sentence, a job queue so imports are never blocked by background pictures, and file splits. All eight reviewers ended at 10/10. Still untested on Bar's two real videos (no YouTube in the build container); see later.md.
