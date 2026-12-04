import os
import sys
import unittest

HELPER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HELPER)

import keys  # noqa: E402


class BlackOrWhiteTests(unittest.TestCase):
    def test_black_pitch_classes(self):
        black = [p for p in range(60, 72) if keys.is_black(p)]
        self.assertEqual(black, [61, 63, 66, 68, 70])

    def test_white_counts_for_the_presets(self):
        self.assertEqual(keys.white_count(21, 108), 52)
        self.assertEqual(keys.white_count(28, 103), 45)
        self.assertEqual(keys.white_count(36, 96), 36)
        self.assertEqual(keys.white_count(36, 84), 29)


class LayoutTests(unittest.TestCase):
    def setUp(self):
        self.left, self.right = 10.0, 1062.0
        self.layout = keys.layout(self.left, self.right, 21, 108)
        self.by_pitch = {k.pitch: k for k in self.layout}
        self.w = (self.right - self.left) / 52

    def test_one_entry_per_key_in_pitch_order(self):
        self.assertEqual([k.pitch for k in self.layout], list(range(21, 109)))

    def test_white_keys_are_equal_and_fill_the_box(self):
        whites = [k for k in self.layout if not k.black]
        self.assertEqual(len(whites), 52)
        self.assertAlmostEqual(whites[0].x0, self.left)
        self.assertAlmostEqual(whites[-1].x1, self.right)
        for k in whites:
            self.assertAlmostEqual(k.x1 - k.x0, self.w)

    def test_white_band_is_the_middle_40_percent(self):
        k = self.by_pitch[60]
        self.assertAlmostEqual(k.b0, k.x0 + 0.3 * self.w)
        self.assertAlmostEqual(k.b1, k.x0 + 0.7 * self.w)

    def test_black_key_is_06_of_a_white_key_wide(self):
        for p in (22, 61, 63, 66, 68, 70):
            k = self.by_pitch[p]
            self.assertAlmostEqual(k.x1 - k.x0, 0.6 * self.w)

    def test_black_band_is_the_middle_60_percent_of_the_black_key(self):
        k = self.by_pitch[61]
        width = k.x1 - k.x0
        self.assertAlmostEqual(k.b1 - k.b0, 0.6 * width)
        self.assertAlmostEqual((k.b0 + k.b1) / 2, (k.x0 + k.x1) / 2)

    def test_black_keys_sit_by_the_standard_shifts(self):
        c, d = self.by_pitch[60], self.by_pitch[62]
        boundary_cd = c.x1
        centre = lambda p: (self.by_pitch[p].x0 + self.by_pitch[p].x1) / 2  # noqa: E731
        self.assertLess(centre(61), boundary_cd)  # C# leans left
        self.assertGreater(centre(63), d.x1)  # D# leans right
        self.assertLess(centre(66), self.by_pitch[65].x1)  # F# leans left
        self.assertAlmostEqual(centre(68), self.by_pitch[67].x1)  # G# centred
        self.assertGreater(centre(70), self.by_pitch[69].x1)  # A# leans right
        for p in (61, 63, 66, 68, 70):
            self.assertLessEqual(abs(centre(p) - self.by_pitch[p - 1].x1), 0.15 * self.w + 1e-9)

    def test_no_two_bands_touch(self):
        ordered = sorted(self.layout, key=lambda k: k.b0)
        for a, b in zip(ordered, ordered[1:]):
            self.assertLess(a.b1, b.b0)

    def test_61_key_keyboard_ends_on_c(self):
        layout = keys.layout(0.0, 360.0, 36, 96)
        self.assertEqual(len(layout), 61)
        self.assertAlmostEqual(layout[-1].x1, 360.0)

    def test_black_key_at_the_edge_stays_inside_the_box(self):
        layout = keys.layout(0.0, 100.0, 22, 107)
        self.assertGreaterEqual(layout[0].x0, 0.0)
        self.assertLessEqual(layout[-1].x1, 100.0)

    def test_bad_range_is_refused(self):
        with self.assertRaises(ValueError):
            keys.layout(10, 10, 60, 72)
        with self.assertRaises(ValueError):
            keys.layout(0, 100, 72, 60)


class ColumnTests(unittest.TestCase):
    def test_columns_are_whole_pixels_inside_the_picture_and_never_empty(self):
        for k in keys.layout(0.0, 120.0, 36, 96):
            c0, c1 = keys.columns(k, 120)
            self.assertGreaterEqual(c0, 0)
            self.assertLessEqual(c1, 120)
            self.assertGreater(c1, c0)


class SharedShiftTableTests(unittest.TestCase):
    def test_black_shift_matches_the_shared_json_file(self):
        import json

        path = os.path.join(os.path.dirname(HELPER), "src", "shared", "blackKeyShifts.json")
        with open(path, encoding="utf-8") as f:
            shared = {int(k): float(v) for k, v in json.load(f)["shifts"].items()}
        self.assertEqual(keys.BLACK_SHIFT, shared)


if __name__ == "__main__":
    unittest.main()
