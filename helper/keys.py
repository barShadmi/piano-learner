"""Key geometry for a drawn piano keyboard (pure maths, no OpenCV).

A keyboard box runs from the left edge of the first key to the right edge of
the last key. White keys are equal in width. A black key is 0.6 of a white key
wide and sits on the boundary between its two white keys, moved sideways by
the usual shift for its note (BLACK_SHIFT, in white key widths).
"""
from collections import namedtuple

Key = namedtuple("Key", "pitch black x0 x1 b0 b1")

BLACK_PITCH_CLASSES = (1, 3, 6, 8, 10)

# Sideways move of a black key from the boundary between its two white keys,
# in white key widths (negative is left). Keyed by pitch class.
BLACK_SHIFT = {1: -0.08, 3: 0.08, 6: -0.10, 8: 0.0, 10: 0.10}

BLACK_WIDTH = 0.6  # of a white key
WHITE_BAND = 0.4  # middle share of a white key that is looked at
BLACK_BAND = 0.6  # middle share of a black key that is looked at


def is_black(pitch):
    return pitch % 12 in BLACK_PITCH_CLASSES


def white_count(first, last):
    return sum(1 for p in range(first, last + 1) if not is_black(p))


def layout(left, right, first, last):
    """Return a Key for every pitch from first to last, in pitch order.

    x0 and x1 are the key's edges; b0 and b1 are the columns that are sampled.
    """
    if not (right > left) or not (last > first):
        raise ValueError("The keyboard box or the key range is not valid.")
    whites = white_count(first, last)
    if whites < 1:
        raise ValueError("The key range has no white keys.")
    w = (right - left) / whites
    result = []
    seen = 0  # white keys placed so far
    for pitch in range(first, last + 1):
        if is_black(pitch):
            centre = left + seen * w + BLACK_SHIFT[pitch % 12] * w
            half = BLACK_WIDTH * w / 2
            x0 = max(left, centre - half)
            x1 = min(right, centre + half)
            band = BLACK_BAND
            black = True
        else:
            x0 = left + seen * w
            x1 = x0 + w
            band = WHITE_BAND
            black = False
            seen += 1
        mid = (x0 + x1) / 2
        half_band = (x1 - x0) * band / 2
        result.append(Key(pitch, black, x0, x1, mid - half_band, mid + half_band))
    return result


def columns(key, width):
    """Whole-pixel column range [c0, c1) of the key's band, at least one wide."""
    c0 = int(round(key.b0))
    c1 = int(round(key.b1))
    c0 = min(max(c0, 0), width - 1)
    c1 = min(max(c1, c0 + 1), width)
    return c0, c1
