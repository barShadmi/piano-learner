"""The scan command: read the notes of a falling-note video from its pixels.

args: {"path": str, "calibration": {keyboard: {left, right, top, bottom},
       firstPitch, lastPitch, hands: {right: [r,g,b], left: [r,g,b]}}}
result: {"notes": [{pitch, startS, endS, hand}], "frames": n, "fps": f}

Each analysed frame, a strip of rows just above the keyboard (a few rows up,
so the key glow is left out) is cut out. Every pixel is compared with each
hand colour: hue and saturation first, brightness only has to be above about
55% of the picked colour (black-key notes are darker). A key is "on" for a
hand when most of its sampled columns are that colour in the rows nearest the
keyboard. A note is a run of "on" frames for one key and hand.

Two notes on one key are told apart by the picture above the keyboard: a
band of background or outline between two stretches of the note colour is a
break, and the note is split there. Start and end times are corrected for
the distance of the strip from the keyboard, using the measured fall speed.
"""
import math
import os

import numpy as np

import cancel
import keys
from commands.probe import UserError, check_path, open_video, read_info
from commands.scan_notes import KeyLook, Strip, extract_notes, row_to_seconds

NAME = "scan"

MAX_ANALYSED_FPS = 30
MAX_SECONDS = 15 * 60
MAX_LONG_SIDE = 3840
MAX_SHORT_SIDE = 2160
MAX_NOTES = 15000

STRIP_SCALE = 0.9  # strip height as a share of a white key's width (8..36 rows)
SKIP_SCALE = 0.2  # rows left out above the keyboard (the key glow), same scale
TIMING_ROWS = 2  # rows of the strip nearest the keyboard that decide on/off
ON_SHARE = 0.75  # share of a key's columns that must match for a row to be on
TOL_ABS = 0.30  # most a pixel may differ from the hand colour (HSV distance)
TOL_REL = 0.45  # ...and at most this share of the distance between the two hands
HUE_WEIGHT = 2.0
MIN_VALUE = 0.55  # a note may be this share as bright as the picked colour
MAIN_ROWS = 3  # rows of the whole strip that must show the note colour for the fallback
CANCEL_EVERY = 15  # analysed frames between looks at stdin
PROGRESS_STEP = 2  # percent


def _hsv(rgb):
    """RGB 0..255 (any shape (...,3)) to (hue 0..360, sat 0..1, val 0..1) arrays."""
    import cv2

    arr = np.asarray(rgb, dtype=np.float32).reshape(-1, 1, 3) / 255.0
    hsv = cv2.cvtColor(arr[:, :, ::-1].copy(), cv2.COLOR_BGR2HSV).reshape(-1, 3)
    return hsv


def _distance(h, s, v, hand_hsv):
    """Full colour distance, used to see how far apart the two hands are."""
    dh = np.abs(h - hand_hsv[0])
    dh = np.minimum(dh, 360.0 - dh) / 180.0
    weight = np.minimum(s, hand_hsv[1])
    return np.sqrt((HUE_WEIGHT * dh * weight) ** 2 + (s - hand_hsv[1]) ** 2 + (v - hand_hsv[2]) ** 2)


def _match_distance(h, s, v, hand_hsv):
    """Distance of a pixel from a hand colour: brightness only counts when too dark."""
    dh = np.abs(h - hand_hsv[0])
    dh = np.minimum(dh, 360.0 - dh) / 180.0
    weight = np.minimum(s, hand_hsv[1])
    too_dark = np.maximum(0.0, MIN_VALUE * hand_hsv[2] - v)
    return np.sqrt((HUE_WEIGHT * dh * weight) ** 2 + (s - hand_hsv[1]) ** 2 + too_dark ** 2)


def tolerance(rgb_a, rgb_b):
    """How far a pixel may be from a hand colour: relative to the other hand."""
    a, b = _hsv([rgb_a, rgb_b])
    between = float(_distance(a[0], a[1], a[2], b))
    return min(TOL_ABS, TOL_REL * between)


def check_limits(info):
    if info["durationS"] > MAX_SECONDS:
        raise UserError("That video is longer than 15 minutes. Use a shorter one.")
    long_side = max(info["width"], info["height"])
    short_side = min(info["width"], info["height"])
    if long_side > MAX_LONG_SIDE or short_side > MAX_SHORT_SIDE:
        raise UserError("That video's picture is too large to read. Use a smaller version, such as full HD (1080p).")


def _number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def check_calibration(cal, info):
    bad = UserError("The keyboard marks do not fit this video. Go back and mark the keyboard again.")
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


def _strip_size(box, first, last):
    """(rows in the strip, rows skipped above the keyboard), from the key width."""
    white = (box["right"] - box["left"]) / max(1, keys.white_count(first, last))
    rows = int(min(36, max(8, round(STRIP_SCALE * white))))
    skip = int(max(2, round(SKIP_SCALE * white)))
    top = int(round(box["top"]))
    skip = min(skip, top - 1)
    rows = max(1, min(rows, top - skip))
    return rows, skip


def _flank_on(near, f0, f1, timing_rows):
    """True where at least half of the columns f0..f1 are the note colour (or there are none)."""
    cumulative = np.zeros((near.shape[0], near.shape[1] + 1), dtype=np.float32)
    np.cumsum(near, axis=1, dtype=np.float32, out=cumulative[:, 1:])
    size = (f1 - f0).astype(np.float32)
    share = (cumulative[:, f1] - cumulative[:, f0]) / np.maximum(size, 1.0)
    on = (share[-timing_rows:] >= 0.5).any(axis=0)
    return on | (size < 1)


def _look(near, c0, c1, sizes, flank):
    """For one hand: a KeyLook of per-key arrays."""
    rows, width = near.shape
    cumulative = np.zeros((rows, width + 1), dtype=np.float32)
    np.cumsum(near, axis=1, dtype=np.float32, out=cumulative[:, 1:])
    row_on = (cumulative[:, c1] - cumulative[:, c0]) / sizes >= ON_SHARE
    count = row_on.shape[1]
    timing = row_on[rows - TIMING_ROWS:].any(axis=0) if rows >= TIMING_ROWS else row_on.any(axis=0)
    share = row_on.mean(axis=0)
    edge = np.full(count, -1, dtype=np.int16)
    if rows > 1:
        down = row_on[:-1] & ~row_on[1:]
        has = down.any(axis=0)
        edge = np.where(has, (rows - 2) - np.argmax(down[::-1], axis=0), -1).astype(np.int16)
    above = np.logical_or.accumulate(row_on, axis=0)
    below = np.logical_or.accumulate(row_on[::-1], axis=0)[::-1]
    inside = ~row_on & above & below
    gap_low = np.full(count, -1, dtype=np.int16)
    gap_top = np.full(count, -1, dtype=np.int16)
    for k in np.flatnonzero(inside.any(axis=0)):
        gap_bottom = rows - 1 - int(np.argmax(inside[::-1, k]))
        r = gap_bottom
        while r >= 0 and not row_on[r, k]:
            r -= 1
        gap_low[k], gap_top[k] = gap_bottom, r
    left = _flank_on(near, flank[0], c0, TIMING_ROWS)
    right = _flank_on(near, c1, flank[1], TIMING_ROWS)
    anywhere = row_on.sum(axis=0) >= min(MAIN_ROWS, rows)
    low_row = np.where(row_on.any(axis=0), rows - 1 - np.argmax(row_on[::-1], axis=0), -1).astype(np.int16)
    top_row = np.where(row_on.any(axis=0), np.argmax(row_on, axis=0), -1).astype(np.int16)
    return KeyLook(timing, share, edge, gap_low, gap_top, left, right, anywhere, low_row, top_row)


def _fall_speed(edges, rows):
    """Median rows per analysed frame that a note's lower edge moves, or None."""
    samples = []
    for h in (0, 1):
        a, b = edges[:-1, :, h], edges[1:, :, h]
        step = b - a
        good = (a >= 0) & (b >= 0) & (step > 0) & (step < rows)
        samples.append(step[good])
    samples = np.concatenate(samples) if samples else np.array([])
    if len(samples) < 3:
        return None
    return float(np.median(samples))


_KINDS = {"timing": bool, "share": np.float32, "edge": np.int16, "gap_low": np.int16, "gap_top": np.int16,
          "left": bool, "right": bool, "anywhere": bool, "low_row": np.int16, "top_row": np.int16}


def _new_store(frames, count):
    """One array per kind of per-frame fact: [frame, key, hand]."""
    return {name: np.zeros((frames, count, 2), dtype=kind) for name, kind in _KINDS.items()}


def _grown(arr, frames):
    bigger = np.zeros((frames,) + arr.shape[1:], dtype=arr.dtype)
    bigger[:arr.shape[0]] = arr
    return bigger


def run(args, progress):
    import cv2

    path = check_path(args.get("path"))
    cap = open_video(path)
    try:
        info = read_info(cap)
        check_limits(info)
        layout, box, hands = check_calibration(args.get("calibration"), info)
        try:
            cv2.setNumThreads(max(1, (os.cpu_count() or 2) - 1))
        except Exception:
            pass

        step = max(1, int(math.ceil(info["fps"] / MAX_ANALYSED_FPS - 1e-9)))
        step_seconds = step / info["fps"]
        tol = tolerance(hands["right"], hands["left"])
        hand_hsv = [_hsv([hands["right"]])[0], _hsv([hands["left"]])[0]]
        width = info["width"]
        top = int(round(box["top"]))
        strip_rows, skip = _strip_size(box, layout[0].pitch, layout[-1].pitch)
        rows = slice(top - skip - strip_rows, top - skip)
        spans = [keys.columns(k, width) for k in layout]
        c0 = np.array([s[0] for s in spans])
        c1 = np.array([s[1] for s in spans])
        sizes = (c1 - c0).astype(np.float32)
        flank = (np.minimum(c0, np.clip(np.round([k.x0 for k in layout]), 0, width).astype(int)),
                 np.maximum(c1, np.clip(np.round([k.x1 for k in layout]), 0, width).astype(int)))

        total = info["frameCount"]
        capacity = max(16, int(math.ceil(total / step)) + 2)
        count = len(layout)
        keep = _new_store(capacity, count)
        done_pct = 0
        index = 0
        analysed = 0
        while True:
            if not cap.grab():
                break
            if index % step:
                index += 1
                continue
            ok, frame = cap.retrieve()
            if not ok:
                break
            strip = frame[rows, :, :]
            hsv = cv2.cvtColor(strip.astype(np.float32) / 255.0, cv2.COLOR_BGR2HSV)
            h, s, v = hsv[..., 0], hsv[..., 1], hsv[..., 2]
            dist = [_match_distance(h, s, v, hand_hsv[i]) for i in (0, 1)]
            looked = []
            for i in (0, 1):
                near = (dist[i] <= tol) & (dist[i] <= dist[1 - i])
                looked.append(_look(near, c0, c1, sizes, flank))
            if analysed >= capacity:
                capacity *= 2
                keep = {name: _grown(arr, capacity) for name, arr in keep.items()}
            for i in (0, 1):
                for name in KeyLook._fields:
                    keep[name][analysed, :, i] = getattr(looked[i], name)
            index += 1
            analysed += 1
            if analysed % CANCEL_EVERY == 0 and cancel.stdin_closed():
                raise UserError(cancel.CANCELLED)
            pct = min(100, int(index * 100 / max(total, index)))
            while done_pct + PROGRESS_STEP <= pct:
                done_pct += PROGRESS_STEP
                progress(done_pct / 100.0, "Reading the notes")
        on, share, edge, gap_low, gap_top, anywhere, low_row, top_row = (
            keep[n][:analysed] for n in ("timing", "share", "edge", "gap_low", "gap_top", "anywhere",
                                          "low_row", "top_row"))
        flanks = (keep["left"][:analysed], keep["right"][:analysed])

        rows_per_frame = _fall_speed(edge, strip_rows)
        if rows_per_frame:
            speed = rows_per_frame / step_seconds  # rows a second
            half = step_seconds / 2
            shift = (row_to_seconds(0, step_seconds, skip + TIMING_ROWS - 0.5, speed) - half,
                     row_to_seconds(0, step_seconds, skip + 0.5, speed) - half)
        else:
            speed = None
            shift = (0.0, 0.0)
        breaks = {}
        if speed:
            frames, keys_, hands_ = np.nonzero(gap_low >= 0)
            for f, k, hd in zip(frames, keys_, hands_):
                end1 = row_to_seconds(f, step_seconds, (strip_rows - 1 - int(gap_low[f, k, hd])) + skip, speed)
                start2 = row_to_seconds(f, step_seconds, (strip_rows - 1 - int(gap_top[f, k, hd])) + skip, speed)
                breaks.setdefault((int(k), int(hd)), []).append((end1, start2))
        main = Strip(anywhere, low_row, top_row, strip_rows, skip, speed)
        notes = extract_notes(on, step_seconds, layout, share=share, breaks=breaks, shift=shift, flanks=flanks,
                              main=main)
        if not notes:
            raise UserError("No notes were found. The top line of the keyboard box may need to be a little higher, "
                            "above any glow on the keys. Go back, move it up a bit and try again.")
        if len(notes) > MAX_NOTES:
            raise UserError("That video has more than 15,000 notes, which is too many to show. "
                            "Use a shorter video or one with fewer notes.")
        return {"notes": notes, "frames": index, "fps": info["fps"]}
    finally:
        cap.release()
