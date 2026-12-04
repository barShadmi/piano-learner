# Performance and audio latency · phase 4 · round 3
Score: 9/10. No Blocking. Scan 2-min 1080p60: 18.2 s, 960/960 notes, +34 MB peak. Engine untouched.

Polish:
1. videoSong.ts:360-367 next-start lookup is a linear find per note (470 ms at 15,000 notes): one pass with a Map or binary search; test 15,000 notes under 50 ms with identical gaps.
