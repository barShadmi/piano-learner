"""Writes a small demo falling-note video of a known song (100 beats a minute) and prints its calibration as JSON.

Usage: python make_demo_video.py OUT.mp4
Used by the end-to-end test in src/main/video/endToEnd.test.ts. Not part of the app.
"""
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import synth  # noqa: E402

BEAT = 0.6  # 100 beats a minute
# (pitch, start beat, length in beats, hand): a right hand tune over a left hand bass.
SONG = [
    (72, 0, 1, "right"), (74, 1, 1, "right"), (76, 2, 1, "right"), (77, 3, 1, "right"),
    (79, 4, 2, "right"), (79, 6, 2, "right"), (77, 8, 1, "right"), (76, 9, 1, "right"),
    (74, 10, 1, "right"), (72, 11, 1, "right"), (67, 12, 4, "right"),
    (48, 0, 4, "left"), (43, 4, 4, "left"), (48, 8, 4, "left"), (43, 12, 4, "left"),
]


def main():
    notes = [(p, 1.0 + s * BEAT, 1.0 + (s + n) * BEAT - 0.12, h) for p, s, n, h in SONG]
    calibration = synth.write_video(sys.argv[1], notes, fps=30, first=36, last=96)
    print(json.dumps({"calibration": calibration, "beat": BEAT, "song": SONG}))


if __name__ == "__main__":
    main()
