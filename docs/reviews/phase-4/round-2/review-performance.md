# Performance and audio latency · phase 4 · round 2
Score: 9/10. No Blocking. Round 1 items 1-8 fixed. Engine untouched.
Measured: 2-minute 1080p60 scan 14.9 s (~490 fps), 960/960 notes, +42 MB peak.

Polish:
1. scan.py run() keeps ten Python lists per frame and copies at the end (~180 MB peak for a 15-minute 88-key video): preallocate numpy arrays; test equal result.
