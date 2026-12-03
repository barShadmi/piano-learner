"""The notes part of the scan command: turn per-frame "key is on" facts into notes.

scan.py reads the pixels; this file only works on the facts it found.
Two notes on one key are told apart by the picture above the keyboard: a
band of background or outline between two stretches of the note colour is a
break, and the note is split there. Start and end times are corrected for
the distance of the strip from the keyboard, using the measured fall speed.
"""
from typing import NamedTuple, Optional

import numpy as np
from numpy.typing import NDArray

GAP_FRAMES = 1  # a dropout this short inside a note is filled...
FILL_SHARE = 0.3  # ...only when this share of the strip still shows the note colour
MIN_FRAMES = 2
COVER = 0.3  # share of a fallback run the timing rows must explain, or the fallback decides
MIN_SECONDS = 0.04


class KeyLook(NamedTuple):
    """What one frame shows for each key of one hand (arrays with one value per key)."""
    timing: NDArray[np.bool_]  # on in the timing rows
    share: NDArray[np.float32]  # share of strip rows that are on
    edge: NDArray[np.int16]  # row of the bottom edge of a note, or -1
    gap_low: NDArray[np.int16]  # lowest row of a gap inside a note, or -1
    gap_top: NDArray[np.int16]  # row of the note above that gap, or -1
    left: NDArray[np.bool_]  # the outer left edge of a black key is the note colour too
    right: NDArray[np.bool_]
    anywhere: NDArray[np.bool_]  # on in enough rows of the whole strip
    low_row: NDArray[np.int16]  # lowest on row, or -1
    top_row: NDArray[np.int16]  # highest on row, or -1


class Strip(NamedTuple):
    """The whole-strip evidence used when a wide glow covers the timing rows."""
    anywhere: NDArray[np.bool_]
    low_row: NDArray[np.int16]
    top_row: NDArray[np.int16]
    rows: int  # rows in the strip
    skip: int  # rows left out between the strip and the keyboard
    speed: Optional[float]  # rows a second, or None


def row_to_seconds(frame, step_seconds, rows, speed):
    """Time of a frame plus the time a note takes to fall `rows` rows (the one timing rule)."""
    return frame * step_seconds + rows / speed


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
    main: a Strip or None. anywhere is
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
                        t_start = row_to_seconds(a, step_seconds, strip_rows - 1 - int(low_row[a, k, h]) + skip, speed)
                        t_end = row_to_seconds(b - 1, step_seconds, strip_rows - int(top_row[b - 1, k, h]) + skip, speed)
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
