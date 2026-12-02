"""The scan command: read the notes of a falling-note video from its pixels.

args: {"path": str, "calibration": {keyboard: {left, right, top, bottom},
       firstPitch, lastPitch, hands: {right: [r,g,b], left: [r,g,b]}}}
result: {"notes": [{pitch, startS, endS, hand}], "frames": n, "fps": f}

Each analysed frame, a thin strip just above the keyboard line is cut out.
Every pixel is compared with each hand colour in HSV. A key is "on" for a
hand when most of its sampled columns are that colour (so a note passing by
or a picture of the key itself changes nothing). A note is a run of "on"
frames for one key and hand.
"""
import math
import os
import stat
import sys

import numpy as np

import keys
from commands.probe import UserError, check_path, open_video, read_info

NAME = "scan"

MAX_ANALYSED_FPS = 60
MAX_SECONDS = 15 * 60
MAX_LONG_SIDE = 3840
MAX_SHORT_SIDE = 2160

STRIP_ROWS = 4  # rows just above keyboard.top that are looked at
ROW_SHARE = 0.5  # share of strip rows that must match for a column to be on
ON_SHARE = 0.85  # share of a key's columns that must match for the key to be on
TOL_ABS = 0.30  # most a pixel may differ from the hand colour (HSV distance)
TOL_REL = 0.45  # ...and at most this share of the distance between the two hands
HUE_WEIGHT = 2.0
GAP_FRAMES = 2  # gaps this short inside a note are filled
MIN_FRAMES = 3
MIN_SECONDS = 0.04
CANCEL_EVERY = 15  # analysed frames between looks at stdin
PROGRESS_STEP = 2  # percent


def _hsv(rgb):
    """RGB 0..255 (any shape (...,3)) to (hue 0..360, sat 0..1, val 0..1) arrays."""
    import cv2

    arr = np.asarray(rgb, dtype=np.float32).reshape(-1, 1, 3) / 255.0
    hsv = cv2.cvtColor(arr[:, :, ::-1].copy(), cv2.COLOR_BGR2HSV).reshape(-1, 3)
    return hsv


def _distance(h, s, v, hand_hsv):
    dh = np.abs(h - hand_hsv[0])
    dh = np.minimum(dh, 360.0 - dh) / 180.0
    weight = np.minimum(s, hand_hsv[1])
    return np.sqrt((HUE_WEIGHT * dh * weight) ** 2 + (s - hand_hsv[1]) ** 2 + (v - hand_hsv[2]) ** 2)


def tolerance(rgb_a, rgb_b):
    """How far a pixel may be from a hand colour: relative to the other hand."""
    a, b = _hsv([rgb_a, rgb_b])
    between = float(_distance(a[0], a[1], a[2], b))
    return min(TOL_ABS, TOL_REL * between)


def check_limits(info):
    if info["durationS"] > MAX_SECONDS:
        raise UserError("That video is longer than 15 minutes. Please use a shorter one.")
    long_side = max(info["width"], info["height"])
    short_side = min(info["width"], info["height"])
    if long_side > MAX_LONG_SIDE or short_side > MAX_SHORT_SIDE:
        raise UserError("That video is larger than 4K. Please use a smaller one.")


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def check_calibration(cal, info):
    bad = UserError("The keyboard marks are not valid. Please mark the keyboard again.")
    if not isinstance(cal, dict):
        raise bad
    box = cal.get("keyboard")
    if not isinstance(box, dict) or not all(_number(box.get(k)) for k in ("left", "right", "top", "bottom")):
        raise bad
    first, last = cal.get("firstPitch"), cal.get("lastPitch")
    for p in (first, last):
        if not isinstance(p, int) or isinstance(p, bool) or not 0 <= p <= 127:
            raise bad
    if first >= last:
        raise bad
    if not (0 <= box["left"] < box["right"] <= info["width"]):
        raise bad
    if not (1 <= box["top"] < box["bottom"] <= info["height"]):
        raise bad
    hands = cal.get("hands")
    if not isinstance(hands, dict):
        raise bad
    for name in ("right", "left"):
        c = hands.get(name)
        if not isinstance(c, (list, tuple)) or len(c) != 3 or not all(_number(x) and 0 <= x <= 255 for x in c):
            raise bad
    try:
        layout = keys.layout(box["left"], box["right"], first, last)
    except ValueError:
        raise bad
    return layout, box, hands


def _stdin_closed(fd):
    """True when the pipe on fd has been closed by the other end and is empty.

    Nothing is read, so requests waiting on the pipe are left alone. Anything
    that is not a pipe or socket (a terminal, a file, /dev/null) never counts.
    """
    try:
        mode = os.fstat(fd).st_mode
        if not (stat.S_ISFIFO(mode) or stat.S_ISSOCK(mode)):
            return False
        if sys.platform == "win32":
            import ctypes
            import msvcrt
            from ctypes import wintypes

            handle = msvcrt.get_osfhandle(fd)
            available = wintypes.DWORD(0)
            ok = ctypes.windll.kernel32.PeekNamedPipe(
                wintypes.HANDLE(handle), None, 0, None, ctypes.byref(available), None)
            return not ok
        import fcntl
        import select
        import struct
        import termios

        readable, _, _ = select.select([fd], [], [], 0)
        if not readable:
            return False
        waiting = struct.unpack("i", fcntl.ioctl(fd, termios.FIONREAD, b"\0\0\0\0"))[0]
        return waiting == 0
    except Exception:
        return False


def stdin_closed(fd=0):
    return _stdin_closed(fd)


def _runs(series):
    """(start, end) index pairs, end exclusive, of the True runs in a bool array."""
    padded = np.concatenate(([False], series, [False]))
    edges = np.flatnonzero(padded[1:] != padded[:-1])
    return list(zip(edges[0::2], edges[1::2]))


def extract_notes(on, step_seconds, layout):
    """Turn on[frame, key, hand] (hand 0 right, 1 left) into note dicts."""
    on = on.copy()
    # A black key between two white keys that are both on in the same hand colour
    # is just the gap between two wide notes; drop it.
    for k in range(1, len(layout) - 1):
        if layout[k].black:
            for h in (0, 1):
                on[:, k, h] &= ~(on[:, k - 1, h] & on[:, k + 1, h])
    notes = []
    for k, key in enumerate(layout):
        for h, hand in enumerate(("right", "left")):
            runs = _runs(on[:, k, h])
            merged = []
            for a, b in runs:
                if merged and a - merged[-1][1] <= GAP_FRAMES:
                    merged[-1] = (merged[-1][0], b)
                else:
                    merged.append((a, b))
            for a, b in merged:
                if b - a < MIN_FRAMES or (b - a) * step_seconds < MIN_SECONDS:
                    continue
                notes.append({"pitch": key.pitch, "startS": round(a * step_seconds, 4),
                              "endS": round(b * step_seconds, 4), "hand": hand})
    notes.sort(key=lambda n: (n["startS"], n["pitch"], n["hand"]))
    return notes


def run(args, progress):
    import cv2

    path = check_path(args.get("path"))
    cap = open_video(path)
    try:
        info = read_info(cap)
        check_limits(info)
        layout, box, hands = check_calibration(args.get("calibration"), info)

        step = max(1, int(math.ceil(info["fps"] / MAX_ANALYSED_FPS - 1e-9)))
        step_seconds = step / info["fps"]
        tol = tolerance(hands["right"], hands["left"])
        hand_hsv = [_hsv([hands["right"]])[0], _hsv([hands["left"]])[0]]
        width = info["width"]
        top = int(round(box["top"]))
        rows = slice(max(0, top - STRIP_ROWS), top)
        spans = [keys.columns(k, width) for k in layout]
        c0 = np.array([s[0] for s in spans])
        c1 = np.array([s[1] for s in spans])
        sizes = (c1 - c0).astype(np.float32)

        total = info["frameCount"]
        rows_on = []
        done_pct = 0
        index = 0
        analysed = 0
        while True:
            if step > 1 and index % step:
                if not cap.grab():
                    break
                index += 1
                continue
            ok, frame = cap.read()
            if not ok:
                break
            strip = frame[rows, :, :]
            hsv = cv2.cvtColor(strip.astype(np.float32) / 255.0, cv2.COLOR_BGR2HSV)
            h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
            row = np.zeros((len(layout), 2), dtype=bool)
            for i in (0, 1):
                near = _distance(h, s, v, hand_hsv[i]) <= tol
                column = near.mean(axis=0) >= ROW_SHARE
                cumulative = np.concatenate(([0.0], np.cumsum(column, dtype=np.float32)))
                row[:, i] = (cumulative[c1] - cumulative[c0]) / sizes >= ON_SHARE
            rows_on.append(row)
            index += 1
            analysed += 1
            if analysed % CANCEL_EVERY == 0 and stdin_closed():
                raise UserError("The scan was stopped.")
            pct = min(100, int(index * 100 / max(total, index)))
            while done_pct + PROGRESS_STEP <= pct:
                done_pct += PROGRESS_STEP
                progress(done_pct / 100.0, "Reading the notes")
        on = np.array(rows_on, dtype=bool).reshape(len(rows_on), len(layout), 2)
        notes = extract_notes(on, step_seconds, layout)
        return {"notes": notes, "frames": index, "fps": info["fps"]}
    finally:
        cap.release()
