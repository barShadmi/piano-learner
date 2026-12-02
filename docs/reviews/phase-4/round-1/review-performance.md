# Performance and audio latency · phase 4 · round 1
Score: 7/10. Engine untouched; helper start 0.08 s, 43 MB; scan ~690 analysed fps; frame 31-41 ms.

Blocking:
1. A scan reply line over 1 MB (~19,000 notes) is dropped and the request waits up to an hour while the screen shows 100%. Reject at once with a plain sentence; refuse over-limit results in scan.py with the same limit as MAX_NOTES (15,000); test a >1 MB reply rejects within a second.

Polish:
2. Helper at normal priority, all cores: set below-normal priority after spawn; leave one core free (cv2.setNumThreads).
3. Frame requests share the job lock: one in flight, remember the latest time, never show VIDEO_BUSY for a frame.
4. Blocking fs calls in video:frame: use fs/promises.
5. VideoScan unmount does not cancel the scan: cancel in effect cleanup.
6. scan.py: grab() every frame, retrieve() only analysed; MAX_ANALYSED_FPS 30; timing test on 1080p60.
7. Stop the helper after ~2 minutes idle.
8. Remove committed __pycache__, ignore it, exclude helper/tests and __pycache__ in electron-builder.
