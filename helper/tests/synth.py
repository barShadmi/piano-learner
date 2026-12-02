"""Synthetic falling-note videos for tests (no real video is needed).

A video is a dark picture with rectangles falling onto a drawn keyboard. A
note (pitch, startS, endS, hand) has its bottom edge on the key line at startS
and its top edge on the key line at endS, so it is "on the key" in between.
write_video returns the calibration a user would have marked.
"""
import os
import sys

HELPER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HELPER)

import cv2  # noqa: E402
import numpy as np  # noqa: E402

import keys  # noqa: E402

RIGHT_RGB = (255, 140, 40)
LEFT_RGB = (60, 160, 255)
BACKGROUND_BGR = (45, 30, 30)


def _bgr(rgb):
    return (int(rgb[2]), int(rgb[1]), int(rgb[0]))


def draw_keyboard(frame, left, right, top, bottom, first, last):
    """Draw white keys (with thin dark gaps) and black keys into frame."""
    layout = keys.layout(left, right, first, last)
    black_bottom = int(top + 0.62 * (bottom - top))
    for k in layout:
        if not k.black:
            x0, x1 = int(round(k.x0)), int(round(k.x1))
            frame[top:bottom, x0:x1] = 245
            frame[top:bottom, max(x1 - 1, x0):x1] = 90
    for k in layout:
        if k.black:
            x0, x1 = int(round(k.x0)), int(round(k.x1))
            frame[top:black_bottom, x0:x1] = 20
    return layout


def render_frame(t, notes, layout_by_pitch, colors, size, kb, first, last, speed, decoy, margin=1):
    width, height = size
    left, right, top, bottom = kb
    frame = np.empty((height, width, 3), dtype=np.uint8)
    frame[:] = BACKGROUND_BGR
    for pitch, start, end, hand in notes:
        y_bottom = top + speed * (t - start)
        y_top = top + speed * (t - end)
        if y_bottom <= 0 or y_top >= top:
            continue
        r0 = int(max(0, np.floor(y_top)))
        r1 = int(min(top, np.floor(y_bottom)))
        key = layout_by_pitch[pitch]
        x0, x1 = int(round(key.x0)), int(round(key.x1))
        if not key.black:
            x0, x1 = x0 + margin, x1 - margin
        frame[r0:r1, x0:x1] = _bgr(colors[hand])
    draw_keyboard(frame, left, right, top, bottom, first, last)
    if decoy and bottom < height:
        # Below the keyboard: a strip in a hand colour that must be ignored.
        frame[bottom:height, :] = (60, 60, 60)
        frame[bottom + 2:height - 2, 0:width // 2] = _bgr(colors["right"])
    return frame


def write_video(path, notes, *, width=1280, height=360, fps=30, first=36, last=96,
                kb=None, colors=None, speed=300, brightness=1.0, tail=0.5, decoy=False, margin=1):
    """Write an mp4v video and return the matching calibration dict."""
    if kb is None:
        kb = (20, width - 20, height - 60, height)
    left, right, top, bottom = kb
    if colors is None:
        colors = {"right": RIGHT_RGB, "left": LEFT_RGB}
    colors = {h: tuple(int(round(c * brightness)) for c in rgb) for h, rgb in colors.items()}
    layout_by_pitch = {k.pitch: k for k in keys.layout(left, right, first, last)}
    duration = max((n[2] for n in notes), default=0.0) + tail
    count = int(np.ceil(duration * fps))
    writer = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
    if not writer.isOpened():
        raise RuntimeError("could not open the video writer")
    try:
        for i in range(count):
            frame = render_frame(i / fps, notes, layout_by_pitch, colors, (width, height),
                                 kb, first, last, speed, decoy, margin)
            if brightness != 1.0:
                frame = (frame.astype(np.float32) * brightness).astype(np.uint8)
            writer.write(frame)
    finally:
        writer.release()
    return {
        "keyboard": {"left": left, "right": right, "top": top, "bottom": bottom},
        "firstPitch": first,
        "lastPitch": last,
        "hands": {"right": list(colors["right"]), "left": list(colors["left"])},
    }


def match_notes(truth, found, fps):
    """Compare truth tuples (pitch, startS, endS, hand) with found dicts.

    Returns (ok, worst_start_frames, worst_end_frames). ok is False when the
    count differs or any pitch or hand differs once both are sorted.
    """
    a = sorted(truth, key=lambda n: (n[0], n[1]))
    b = sorted(found, key=lambda n: (n["pitch"], n["startS"]))
    if len(a) != len(b):
        return False, float("inf"), float("inf")
    worst_start = worst_end = 0.0
    for (pitch, start, end, hand), n in zip(a, b):
        if n["pitch"] != pitch or n["hand"] != hand:
            return False, float("inf"), float("inf")
        worst_start = max(worst_start, abs(n["startS"] - start) * fps)
        worst_end = max(worst_end, abs(n["endS"] - end) * fps)
    return True, worst_start, worst_end
