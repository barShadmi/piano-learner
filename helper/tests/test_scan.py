import os
import random
import shutil
import sys
import tempfile
import unittest
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
HELPER = os.path.dirname(HERE)
sys.path.insert(0, HELPER)
sys.path.insert(0, HERE)

import main  # noqa: E402
import synth  # noqa: E402
from commands import scan  # noqa: E402
from commands.probe import UserError  # noqa: E402

MEASURED = []  # lines printed at the end, so the numbers are visible in the run


def noop(value, note=""):
    pass


class ScanCase(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir, True)
        patcher = mock.patch.object(scan, "stdin_closed", lambda fd=0: False)
        patcher.start()
        self.addCleanup(patcher.stop)

    def scan(self, notes, fps=30, name="v.mp4", progress=noop, **kw):
        path = os.path.join(self.dir, name)
        calibration = synth.write_video(path, notes, fps=fps, **kw)
        result = scan.run({"path": path, "calibration": calibration}, progress)
        return result["notes"], calibration

    def assertMatches(self, truth, found, fps=30, tolerance=2.0, label=""):
        ok, start, end = synth.match_notes(truth, found, fps)
        MEASURED.append("%s: notes %d/%d start %.2f end %.2f frames" % (label or self._testMethodName, len(found), len(truth), start, end))
        self.assertTrue(ok, "pitch, hand or count differ: truth %r found %r" % (sorted(truth), found))
        self.assertLessEqual(start, tolerance)
        self.assertLessEqual(end, tolerance)


class RegistrationTests(unittest.TestCase):
    def test_scan_is_found_by_main(self):
        self.assertEqual(scan.NAME, "scan")
        self.assertIn("scan", main.COMMANDS)


class DetectionTests(ScanCase):
    def test_one_white_key_note(self):
        truth = [(60, 1.0, 1.8, "right")]
        found, _ = self.scan(truth)
        self.assertMatches(truth, found)

    def test_one_black_key_note(self):
        truth = [(61, 1.0, 1.8, "left"), (70, 2.2, 3.0, "right")]
        found, _ = self.scan(truth)
        self.assertMatches(truth, found)

    def test_a_chord_stays_three_notes(self):
        truth = [(60, 1.0, 1.8, "right"), (64, 1.0, 1.8, "right"), (67, 1.0, 1.8, "right")]
        found, _ = self.scan(truth)
        self.assertMatches(truth, found)

    def test_both_hands_in_two_colours(self):
        truth = [(48, 1.0, 2.0, "left"), (72, 1.0, 1.5, "right"), (52, 2.2, 3.0, "left"), (76, 1.6, 2.4, "right")]
        found, _ = self.scan(truth)
        self.assertMatches(truth, found)
        self.assertEqual([n["startS"] for n in found], sorted(n["startS"] for n in found))

    def test_a_short_note_is_kept_and_a_blip_is_dropped(self):
        keep = (60, 1.0, 1.06, "right")  # 3 frames at 60 fps
        blip = (72, 1.0, 1.02, "left")  # about one frame
        found, _ = self.scan([keep, blip], fps=60, speed=600)
        self.assertMatches([keep], found, fps=60)

    def test_two_notes_in_a_row_on_one_key_stay_two(self):
        truth = [(65, 1.0, 1.5, "right"), (65, 1.65, 2.2, "right")]
        found, _ = self.scan(truth)
        self.assertMatches(truth, found)

    def test_a_one_or_two_frame_dropout_is_filled(self):
        found, _ = self.scan([(65, 1.0, 1.5, "right"), (65, 1.55, 2.2, "right")])
        self.assertEqual(len(found), 1)

    def test_two_wide_neighbour_notes_do_not_make_a_black_key(self):
        truth = [(60, 1.0, 1.8, "right"), (62, 1.0, 1.8, "right")]
        found, _ = self.scan(truth, margin=0)  # the two notes touch
        self.assertMatches(truth, found)

    def test_dark_video(self):
        truth = [(60, 1.0, 1.8, "right"), (48, 1.0, 1.8, "left"), (66, 2.0, 2.6, "right")]
        found, _ = self.scan(truth, brightness=0.35)
        self.assertMatches(truth, found)

    def test_keyboard_not_at_the_bottom_with_a_decoy_below(self):
        truth = [(60, 1.0, 1.8, "right"), (49, 1.2, 2.0, "left")]
        found, _ = self.scan(truth, height=420, kb=(20, 1260, 200, 300), decoy=True)
        self.assertMatches(truth, found)

    def test_near_identical_hand_colours(self):
        colors = {"right": (255, 140, 40), "left": (255, 185, 40)}
        truth = [(60, 1.0, 1.8, "right"), (48, 1.0, 1.8, "left"), (72, 2.0, 2.6, "left"), (64, 2.0, 2.6, "right")]
        found, _ = self.scan(truth, colors=colors)
        self.assertMatches(truth, found)

    def test_full_88_key_keyboard(self):
        truth = [(21, 1.0, 1.6, "left"), (108, 1.0, 1.6, "right"), (22, 2.0, 2.6, "left"), (61, 2.0, 2.6, "right")]
        found, _ = self.scan(truth, first=21, last=108)
        self.assertMatches(truth, found)

    def test_empty_video_gives_no_notes(self):
        found, _ = self.scan([(60, 0.0, 0.0, "right")])
        self.assertEqual(found, [])


def melody(seed, count=40):
    """Random notes for both hands; overlapping notes of one hand are 3+ semitones apart."""
    rng = random.Random(seed)
    notes = []
    for _ in range(count):
        hand = rng.choice(["right", "left"])
        pitch = rng.randint(60, 95) if hand == "right" else rng.randint(36, 59)
        start = round(rng.uniform(0.5, 24.0), 3)
        end = start + round(rng.uniform(0.12, 1.2), 3)
        clash = any(
            n[3] == hand and n[1] - 0.2 < end and start - 0.2 < n[2] and (n[0] == pitch or abs(n[0] - pitch) < 3)
            for n in notes
        )
        if not clash:
            notes.append((pitch, start, end, hand))
    return notes


class AccuracyTests(ScanCase):
    def test_a_long_random_song_within_two_frames(self):
        for seed, fps in ((1, 30), (2, 60), (3, 25)):
            truth = melody(seed)
            found, _ = self.scan(truth, fps=fps, name="m%d.mp4" % seed, speed=300)
            self.assertMatches(truth, found, fps=fps, label="melody seed %d at %d fps" % (seed, fps))

    def test_all_88_keys_one_after_another(self):
        truth = [(21 + i, 0.5 + i * 0.3, 0.5 + i * 0.3 + 0.25, "right" if i % 2 else "left") for i in range(88)]
        found, _ = self.scan(truth, first=21, last=108)
        self.assertMatches(truth, found)


class LimitTests(ScanCase):
    def test_a_video_over_15_minutes_is_refused(self):
        info = {"width": 1280, "height": 720, "fps": 30.0, "frameCount": 16 * 60 * 30, "durationS": 16 * 60.0}
        with self.assertRaises(UserError) as caught:
            scan.check_limits(info)
        self.assertIn("15 minutes", str(caught.exception))

    def test_a_video_over_4k_is_refused(self):
        info = {"width": 4096, "height": 2304, "fps": 30.0, "frameCount": 300, "durationS": 10.0}
        with self.assertRaises(UserError):
            scan.check_limits(info)

    def test_exactly_15_minutes_and_4k_are_fine(self):
        scan.check_limits({"width": 3840, "height": 2160, "fps": 30.0, "frameCount": 27000, "durationS": 900.0})

    def test_run_refuses_before_reading_frames(self):
        path = os.path.join(self.dir, "x.mp4")
        calibration = synth.write_video(path, [(60, 1.0, 1.5, "right")])
        big = {"width": 1280, "height": 360, "fps": 30.0, "frameCount": 99999, "durationS": 3333.0}
        with mock.patch.object(scan, "read_info", return_value=big):
            with self.assertRaises(UserError):
                scan.run({"path": path, "calibration": calibration}, noop)


class ArgumentTests(ScanCase):
    def test_missing_file_is_a_plain_error(self):
        with self.assertRaises(UserError):
            scan.run({"path": os.path.join(self.dir, "none.mp4"), "calibration": {}}, noop)

    def test_bad_calibration_is_a_plain_error(self):
        path = os.path.join(self.dir, "x.mp4")
        good = synth.write_video(path, [(60, 1.0, 1.5, "right")])
        for bad in (None, {}, dict(good, firstPitch="a"), dict(good, keyboard={"left": 5}),
                    dict(good, hands={"right": [1, 2], "left": [1, 2, 3]}),
                    dict(good, keyboard=dict(good["keyboard"], top=9999))):
            with self.assertRaises(UserError, msg=repr(bad)):
                scan.run({"path": path, "calibration": bad}, noop)


class ProgressAndCancelTests(ScanCase):
    def test_progress_lines_come_about_every_two_percent(self):
        seen = []
        self.scan([(60, 1.0, 1.8, "right")], progress=lambda v, note="": seen.append(v), tail=6.0)
        self.assertGreaterEqual(len(seen), 40)
        self.assertLessEqual(len(seen), 55)
        self.assertEqual(seen, sorted(seen))
        for a, b in zip(seen, seen[1:]):
            self.assertGreaterEqual(b - a, 0.02 - 1e-9)
        self.assertLessEqual(seen[-1], 1.0)

    def test_scan_stops_when_stdin_closes(self):
        path = os.path.join(self.dir, "c.mp4")
        calibration = synth.write_video(path, [(60, 1.0, 1.8, "right")], tail=6.0)
        calls = []

        def closing(fd=0):
            calls.append(1)
            return len(calls) > 2

        with mock.patch.object(scan, "stdin_closed", closing):
            with self.assertRaises(UserError) as caught:
                scan.run({"path": path, "calibration": calibration}, noop)
        self.assertIn("stopped", str(caught.exception))

    def test_stdin_closed_sees_a_closed_pipe_but_not_an_open_one(self):
        r, w = os.pipe()
        try:
            self.assertFalse(scan._stdin_closed(r))
            os.write(w, b"{}\n")
            self.assertFalse(scan._stdin_closed(r))
            os.close(w)
            w = None
            self.assertFalse(scan._stdin_closed(r))  # data still waiting
            os.read(r, 100)
            self.assertTrue(scan._stdin_closed(r))
        finally:
            os.close(r)
            if w is not None:
                os.close(w)

    def test_stdin_that_is_not_a_pipe_never_cancels(self):
        fd = os.open(os.devnull, os.O_RDONLY)
        try:
            self.assertFalse(scan._stdin_closed(fd))
        finally:
            os.close(fd)


class ClassifyTests(unittest.TestCase):
    def test_tolerance_shrinks_for_close_colours(self):
        far = scan.tolerance((255, 140, 40), (60, 160, 255))
        near = scan.tolerance((255, 140, 40), (255, 185, 40))
        self.assertLess(near, far)
        self.assertGreater(near, 0)


def tearDownModule():
    print("\nMeasured accuracy (worst start / worst end error, in frames):")
    for line in MEASURED:
        print("  " + line)


if __name__ == "__main__":
    unittest.main()
