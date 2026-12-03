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
import stat
import sys

import numpy as np

import keys
from commands.probe import UserError, check_path, open_video, read_info

NAME = "scan"

MAX_ANALYSED_FPS = 30
MAX_SECONDS = 15 * 60
MAX_LONG_SIDE = 3840
MAX_SHORT_SIDE = 2160
MAX_NOTES = 15000

CANCELLED = "Reading stopped. Press Try again to start over."

STRIP_SCALE = 0.9  # strip height as a share of a white key's width (8..36 rows)
SKIP_SCALE = 0.2  # rows left out above the keyboard (the key glow), same scale
TIMING_ROWS = 2  # rows of the strip nearest the keyboard that decide on/off
ON_SHARE = 0.75  # share of a key's columns that must match for a row to be on
TOL_ABS = 0.30  # most a pixel may differ from the hand colour (HSV distance)
TOL_REL = 0.45  # ...and at most this share of the distance between the two hands
HUE_WEIGHT = 2.0
MIN_VALUE = 0.55  # a note may be this share as bright as the picked colour
GAP_FRAMES = 1  # a dropout this short inside a note is filled...
FILL_SHARE = 0.3  # ...only when this share of the strip still shows the note colour
MIN_FRAMES = 2
MAIN_ROWS = 3  # rows of the whole strip that must show the note colour for the fallback
COVER = 0.3  # share of a fallback run the timing rows must explain, or the fallback decides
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
        raise UserError("That video is longer than 15 minutes. Please use a shorter one.")
    long_side = max(info["width"], info["height"])
    short_side = min(info["width"], info["height"])
    if long_side > MAX_LONG_SIDE or short_side > MAX_SHORT_SIDE:
        raise UserError("That video's picture is too large to read. Please use a smaller version, such as full HD (1080p).")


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


def _fill(runs, share):
    """Join runs that are one frame apart when the key still shows the note colour."""
    merged = []
    for a, b in runs:
        if merged and share is not None and a - merged[-1][1] <= GAP_FRAMES \
                and float(share[merged[-1][1]:a].max()) >= FILL_SHARE:
            merged[-1] = (merged[-1][0], b)
        else:
            merged.append((a, b))
    return merged


def _clusters(detections, step_seconds):
    """Group (end1, start2) estimates that describe the same break."""
    found = []
    for end1, start2 in sorted(detections):
        if found and abs(end1 - found[-1][-1][0]) <= 0.5 * step_seconds:
            found[-1].append((end1, start2))
        else:
            found.append([(end1, start2)])
    result = []
    for group in found:
        result.append((float(np.median([g[0] for g in group])), float(np.median([g[1] for g in group]))))
    return result


def _overlap(a, b, c, d):
    return a < d and c < b


def extract_notes(on, step_seconds, layout, share=None, breaks=None, shift=(0.0, 0.0), flanks=None,
                  main=None):
    """Turn on[frame, key, hand] (hand 0 right, 1 left) into note dicts.

    share[frame, key, hand]: how much of the strip still shows the note colour
    (a one-frame dropout is only filled when this is high). breaks[(key, hand)]:
    (end of the lower note, start of the upper note) in seconds, seen as a band
    of background between two stretches of colour. shift: seconds to add to a
    start and to an end, for the distance between the strip and the keyboard.
    flanks: (left, right) arrays like on; True when the outer edge of a black key
    is the note colour too.
    main: (anywhere, low_row, top_row, strip_rows, skip, rows_per_second) or None. anywhere is
    on-like but looks at the whole strip (a black key only counts when a white key next to it
    is not on for most of the stretch). Where the timing rows explain too little of a stretch
    of it (a wide key glow covers them), that stretch is the note, timed from its edges.
    """
    on = on.copy()
    # A black key between two white keys that are both on in the same hand colour
    # is just the gap between two wide notes; drop it.
    # A black key next to one white key that is on is only a real note when the
    # colour goes on past the black key on the other side too; if not, it is the
    # edge of the white note blurred into the black key's columns.
    for k in range(1, len(layout) - 1):
        if layout[k].black:
            for h in (0, 1):
                left, right = on[:, k - 1, h], on[:, k + 1, h]
                drop = left & right
                if flanks is not None:
                    drop |= left & ~flanks[1][:, k, h]
                    drop |= right & ~flanks[0][:, k, h]
                on[:, k, h] &= ~drop
    anywhere = None
    if main is not None:
        anywhere, low_row, top_row, strip_rows, skip, speed = main
    breaks = breaks or {}
    notes = []
    for k, key in enumerate(layout):
        for h, hand in enumerate(("right", "left")):
            share_kh = None if share is None else share[:, k, h]
            runs = [r for r in _fill(_runs(on[:, k, h]), share_kh)
                    if r[1] - r[0] >= MIN_FRAMES and (r[1] - r[0]) * step_seconds >= MIN_SECONDS]
            timed = [(a, b, a * step_seconds + shift[0], b * step_seconds + shift[1]) for a, b in runs]
            if anywhere is not None:
                for a, b in _fill(_runs(anywhere[:, k, h]), share_kh):
                    if b - a < MIN_FRAMES or (b - a) * step_seconds < MIN_SECONDS:
                        continue
                    if key.black and 0 < k < len(layout) - 1:
                        # the edge of a white key's note blurs into a black key's columns
                        near = anywhere[a:b, k - 1, h] | anywhere[a:b, k + 1, h]
                        if float(near.mean()) >= 0.5:
                            continue
                    explained = sum(min(b, rb) - max(a, ra) for ra, rb in runs if _overlap(a, b, ra, rb))
                    if explained >= COVER * (b - a):
                        continue
                    t_start, t_end = a * step_seconds, (b - 1) * step_seconds
                    if speed:
                        # distance of the lower edge / upper edge from the keyboard, in rows
                        t_start += (strip_rows - 1 - int(low_row[a, k, h]) + skip) / speed
                        t_end += (strip_rows - int(top_row[b - 1, k, h]) + skip) / speed
                    timed = [t for t in timed if not _overlap(a, b, t[0], t[1])]
                    timed.append((a, b, t_start, max(t_end, t_start)))
            for a, b, start, end in sorted(timed):
                begins, ends = [start], []
                for end1, start2 in _clusters(breaks.get((k, h), []), step_seconds):
                    if start < end1 < start2 < end:
                        ends.append(end1)
                        begins.append(start2)
                ends.append(end)
                for s0, e0 in zip(begins, ends):
                    if e0 - s0 >= MIN_SECONDS:
                        notes.append({"pitch": key.pitch, "startS": round(float(s0), 4),
                                      "endS": round(float(e0), 4), "hand": hand})
    notes.sort(key=lambda n: (n["startS"], n["pitch"], n["hand"]))
    return notes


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
    """For one hand: (timing on, share of rows on, bottom edge row, gap low row, gap top row,
    left flank, right flank, anywhere-in-strip on, lowest on row, highest on row) per key."""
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
        low = rows - 1 - int(np.argmax(inside[::-1, k]))
        r = low
        while r >= 0 and not row_on[r, k]:
            r -= 1
        gap_low[k], gap_top[k] = low, r
    left = _flank_on(near, flank[0], c0, TIMING_ROWS)
    right = _flank_on(near, c1, flank[1], TIMING_ROWS)
    anywhere = row_on.sum(axis=0) >= min(MAIN_ROWS, rows)
    low_row = np.where(row_on.any(axis=0), rows - 1 - np.argmax(row_on[::-1], axis=0), -1).astype(np.int16)
    top_row = np.where(row_on.any(axis=0), np.argmax(row_on, axis=0), -1).astype(np.int16)
    return timing, share, edge, gap_low, gap_top, left, right, anywhere, low_row, top_row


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
        keep = {"on": [], "share": [], "edge": [], "low": [], "top": [], "left": [], "right": [],
                "any": [], "lowrow": [], "toprow": []}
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
            for n, name in enumerate(("on", "share", "edge", "low", "top", "left", "right",
                                    "any", "lowrow", "toprow")):
                keep[name].append(np.stack([looked[0][n], looked[1][n]], axis=1))
            index += 1
            analysed += 1
            if analysed % CANCEL_EVERY == 0 and stdin_closed():
                raise UserError(CANCELLED)
            pct = min(100, int(index * 100 / max(total, index)))
            while done_pct + PROGRESS_STEP <= pct:
                done_pct += PROGRESS_STEP
                progress(done_pct / 100.0, "Reading the notes")
        count = len(layout)
        on = np.array(keep["on"], dtype=bool).reshape(analysed, count, 2)
        share = np.array(keep["share"], dtype=np.float32).reshape(analysed, count, 2)
        edge = np.array(keep["edge"], dtype=np.int16).reshape(analysed, count, 2)
        low = np.array(keep["low"], dtype=np.int16).reshape(analysed, count, 2)
        gap_top = np.array(keep["top"], dtype=np.int16).reshape(analysed, count, 2)
        flanks = tuple(np.array(keep[n], dtype=bool).reshape(analysed, count, 2) for n in ("left", "right"))

        anywhere = np.array(keep["any"], dtype=bool).reshape(analysed, count, 2)
        low_row = np.array(keep["lowrow"], dtype=np.int16).reshape(analysed, count, 2)
        top_row = np.array(keep["toprow"], dtype=np.int16).reshape(analysed, count, 2)

        rows_per_frame = _fall_speed(edge, strip_rows)
        if rows_per_frame:
            speed = rows_per_frame / step_seconds  # rows a second
            half = step_seconds / 2
            shift = ((skip + TIMING_ROWS - 0.5) / speed - half, (skip + 0.5) / speed - half)
        else:
            speed = None
            shift = (0.0, 0.0)
        breaks = {}
        if speed:
            frames, keys_, hands_ = np.nonzero(low >= 0)
            for f, k, hd in zip(frames, keys_, hands_):
                t = f * step_seconds
                end1 = t + ((strip_rows - 1 - int(low[f, k, hd])) + skip) / speed
                start2 = t + ((strip_rows - 1 - int(gap_top[f, k, hd])) + skip) / speed
                breaks.setdefault((int(k), int(hd)), []).append((end1, start2))
        main = (anywhere, low_row, top_row, strip_rows, skip, speed)
        notes = extract_notes(on, step_seconds, layout, share=share, breaks=breaks, shift=shift, flanks=flanks,
                              main=main)
        if not notes:
            raise UserError("No notes were found. The top line of the keyboard box may need to be a little higher, "
                            "above any glow on the keys. Go back, move it up a bit and try again.")
        if len(notes) > MAX_NOTES:
            raise UserError("That video has more than 15,000 notes, which is too many to show. "
                            "Please use a shorter video or one with fewer notes.")
        return {"notes": notes, "frames": index, "fps": info["fps"]}
    finally:
        cap.release()
