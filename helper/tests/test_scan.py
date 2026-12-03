import os
import random
import shutil
import sys
import tempfile
import unittest
from unittest import mock

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
HELPER = os.path.dirname(HERE)
sys.path.insert(0, HELPER)
sys.path.insert(0, HERE)

import main  # noqa: E402
import synth  # noqa: E402
import cancel  # noqa: E402
from commands import scan  # noqa: E402
from commands.probe import UserError  # noqa: E402

MEASURED = []  # lines printed at the end, so the numbers are visible in the run


def noop(value, note=""):
    pass


class ScanCase(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir, True)
        patcher = mock.patch.object(cancel, "stdin_closed", lambda fd=0: False)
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
        keep = (60, 1.0, 1.1, "right")  # 3 frames at 30 fps
        blip = (72, 1.0, 1.02, "left")  # less than one frame
        found, _ = self.scan([keep, blip], fps=30, speed=600)
        self.assertMatches([keep], found, fps=30)

    def test_two_notes_in_a_row_on_one_key_stay_two(self):
        truth = [(65, 1.0, 1.5, "right"), (65, 1.65, 2.2, "right")]
        found, _ = self.scan(truth)
        self.assertMatches(truth, found)

    def test_a_50_ms_gap_on_one_key_stays_two_notes(self):
        truth = [(65, 1.0, 1.5, "right"), (65, 1.55, 2.2, "right")]
        found, _ = self.scan(truth)
        self.assertMatches(truth, found)
        self.assertEqual(len(found), 2)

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

    def test_empty_video_says_the_top_line_may_need_to_be_higher(self):
        with self.assertRaises(UserError) as cm:
            self.scan([(60, 0.0, 0.0, "right")])
        self.assertIn("a little higher", str(cm.exception))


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


SMALL = dict(width=640, height=360, kb=(10, 630, 300, 360), speed=150)


def with_gap(pitch, hand, start, length, gap_px, second=0.7, speed=150):
    """Two notes on one key; the second begins gap_px pixels of fall after the first ends."""
    end1 = start + length
    start2 = end1 + gap_px / float(speed)
    return [(pitch, start, end1, hand), (pitch, start2, start2 + second, hand)]


class RepeatedNoteTests(ScanCase):
    def test_a_gap_of_1_to_4_px_keeps_two_notes_with_an_outline(self):
        for gap in (1, 2, 3, 4):
            for outline in (1, 2):
                truth = with_gap(65, "right", 1.0, 0.8, gap)
                found, _ = self.scan(truth, name="g%d%d.mp4" % (gap, outline), outline=outline, glow=2, **SMALL)
                self.assertMatches(truth, found, tolerance=2.0, label="gap %d px outline %d" % (gap, outline))
                self.assertEqual(len(found), 2, "gap %d px outline %d" % (gap, outline))

    def test_a_gap_of_1_to_4_px_keeps_two_notes_without_an_outline(self):
        for gap in (1, 2, 3, 4):
            truth = with_gap(60, "left", 1.0, 0.8, gap)
            found, _ = self.scan(truth, name="p%d.mp4" % gap, **SMALL)
            self.assertEqual(len(found), 2, "gap %d px" % gap)
            self.assertMatches(truth, found, label="plain gap %d px" % gap)

    def test_repeated_black_key_notes_stay_separate(self):
        truth = with_gap(61, "right", 1.0, 0.8, 2) + with_gap(70, "left", 1.2, 0.6, 3)
        found, _ = self.scan(truth, outline=1, black_scale=0.65, glow=2, **SMALL)
        self.assertMatches(truth, found)

    def test_a_gap_at_1280_wide_keeps_two_notes(self):
        truth = with_gap(65, "right", 1.0, 0.8, 4, speed=300)
        found, _ = self.scan(truth, outline=2, glow=4, speed=300)
        self.assertMatches(truth, found)
        self.assertEqual(len(found), 2)

    def test_four_repeats_in_a_row(self):
        truth, t = [], 1.0
        for _ in range(4):
            truth.append((64, t, t + 0.3, "right"))
            t += 0.3 + 3 / 150.0
        found, _ = self.scan(truth, outline=1, **SMALL)
        self.assertMatches(truth, found)


class FadedColourTests(ScanCase):
    def test_black_key_notes_65_percent_as_bright_are_found(self):
        truth = [(61, 1.0, 1.8, "right"), (66, 1.0, 1.8, "left"), (70, 2.0, 2.6, "right"),
                 (63, 2.2, 3.0, "left")]
        found, _ = self.scan(truth, black_scale=0.65, **SMALL)
        self.assertMatches(truth, found)

    def test_black_key_notes_with_outline_and_glow(self):
        truth = [(73, 1.0, 1.8, "right"), (58, 1.0, 1.8, "left"), (60, 1.5, 2.3, "right")]
        found, _ = self.scan(truth, black_scale=0.6, outline=2, glow=2, **SMALL)
        self.assertMatches(truth, found)


@unittest.skipUnless(synth.have_ffmpeg(), "ffmpeg is needed to re-encode the test video")
class Reencoded640Tests(ScanCase):
    def test_all_notes_found_after_an_h264_re_encode_to_640x360(self):
        truth = []
        truth += with_gap(65, "right", 1.0, 0.6, 4)
        truth += with_gap(61, "left", 1.0, 0.6, 3)
        truth += with_gap(72, "right", 3.0, 0.5, 4)
        truth += [(52, 2.2, 2.8, "right"), (55, 2.2, 2.8, "right"), (59, 2.2, 2.8, "right"),
                  (66, 4.5, 5.2, "left"), (49, 4.5, 5.2, "right")]
        found, _ = self.scan(truth, width=1280, height=720, kb=(20, 1260, 600, 720), speed=300,
                             outline=2, black_scale=0.65, glow=4, reencode=(640, 360))
        self.assertMatches(truth, found, tolerance=3.0, label="h264 640x360")
        pairs = [n for n in found if n["pitch"] in (65, 61, 72)]
        self.assertEqual(len(pairs), 6, "repeated notes stay separate")

    def test_a_long_song_with_repeats_after_a_re_encode(self):
        truth = []
        t = 0.6
        for i, pitch in enumerate((60, 61, 64, 66, 67, 70, 72, 73)):
            hand = "right" if i % 2 else "left"
            truth += with_gap(pitch, hand, t, 0.4, 1 + i % 4, second=0.4, speed=150)
            t += 1.4
        found, _ = self.scan(truth, outline=1, black_scale=0.65, glow=2, reencode=(640, 360), **SMALL)
        self.assertMatches(truth, found, tolerance=3.0, label="h264 song with repeats")


class WideGlowTests(ScanCase):
    """A key glow taller than the skipped rows must not lose the notes."""

    def hd_truth(self):
        return (with_gap(60, "right", 1.0, 0.6, 4, speed=300) + with_gap(64, "left", 1.0, 0.6, 3, speed=300)
                + [(72, 2.4, 3.0, "right"), (45, 2.4, 3.0, "left")])

    def check_hd(self, glow):
        truth = self.hd_truth()
        found, _ = self.scan(truth, width=1920, height=1080, kb=(20, 1900, 900, 1080), speed=300,
                             first=21, last=108, outline=2, glow=glow, name="hd%d.mp4" % glow)
        self.assertMatches(truth, found, tolerance=3.0, label="1920x1080 glow %d" % glow)
        self.assertEqual(len([n for n in found if n["pitch"] in (60, 64)]), 4, "repeated notes stay separate")

    def test_glow_12_px_at_1080p_with_88_keys(self):
        self.check_hd(12)

    def test_glow_20_px_at_1080p_with_88_keys(self):
        self.check_hd(20)

    @unittest.skipUnless(synth.have_ffmpeg(), "ffmpeg is needed to re-encode the test video")
    def test_glow_6_px_after_an_h264_re_encode_to_640x360(self):
        truth = with_gap(65, "right", 1.0, 0.6, 4) + with_gap(61, "left", 1.0, 0.6, 3) + [(72, 3.0, 3.5, "right")]
        found, _ = self.scan(truth, width=1280, height=720, kb=(20, 1260, 600, 720), speed=300,
                             outline=2, black_scale=0.65, glow=6, reencode=(640, 360))
        self.assertMatches(truth, found, tolerance=3.0, label="h264 640x360 glow 6")
        self.assertEqual(len([n for n in found if n["pitch"] in (65, 61)]), 4)

    def test_no_notes_at_all_says_to_raise_the_top_line(self):
        path = os.path.join(self.dir, "empty.mp4")
        calibration = synth.write_video(path, [], **SMALL)
        with self.assertRaises(UserError) as cm:
            scan.run({"path": path, "calibration": calibration}, noop)
        self.assertIn("a little higher", str(cm.exception))


class FillRuleTests(unittest.TestCase):
    def layout(self):
        import keys
        return keys.layout(0, 70, 60, 71)

    def on_array(self, frames):
        import numpy as np
        return np.zeros((frames, 12, 2), dtype=bool)

    def test_a_one_frame_dropout_that_still_shows_the_note_colour_is_filled(self):
        import numpy as np
        layout = self.layout()
        on = self.on_array(20)
        on[2:8, 0, 0] = True
        on[9:15, 0, 0] = True
        share = np.zeros(on.shape, dtype=np.float32)
        share[8, 0, 0] = 0.6
        notes = scan.extract_notes(on, 0.04, layout, share=share)
        self.assertEqual(len(notes), 1)

    def test_a_one_frame_dropout_with_background_ends_the_note(self):
        import numpy as np
        layout = self.layout()
        on = self.on_array(20)
        on[2:8, 0, 0] = True
        on[9:15, 0, 0] = True
        share = np.zeros(on.shape, dtype=np.float32)
        notes = scan.extract_notes(on, 0.04, layout, share=share)
        self.assertEqual(len(notes), 2)

    def test_two_frame_gap_is_never_filled(self):
        import numpy as np
        layout = self.layout()
        on = self.on_array(20)
        on[2:8, 0, 0] = True
        on[10:16, 0, 0] = True
        share = np.full(on.shape, 0.9, dtype=np.float32)
        self.assertEqual(len(scan.extract_notes(on, 0.04, layout, share=share)), 2)


class SpeedAndLimitTests(ScanCase):
    def test_a_result_over_15000_notes_is_refused_with_a_plain_sentence(self):
        many = [{"pitch": 60, "startS": i, "endS": i + 0.5, "hand": "right"} for i in range(scan.MAX_NOTES + 1)]
        path = os.path.join(self.dir, "x.mp4")
        calibration = synth.write_video(path, [(60, 1.0, 1.5, "right")])
        with mock.patch.object(scan, "extract_notes", return_value=many):
            with self.assertRaises(UserError) as caught:
                scan.run({"path": path, "calibration": calibration}, noop)
        self.assertIn("15,000", str(caught.exception))

    def test_15000_notes_fit_in_one_reply_line(self):
        import json
        note = {"pitch": 108, "startS": 899.9999, "endS": 900.0, "hand": "right"}
        line = json.dumps({"id": 1, "ok": True, "result": {"notes": [note] * scan.MAX_NOTES, "frames": 27000, "fps": 59.94}},
                          separators=(",", ":"))
        self.assertLess(len(line), main.MAX_LINE)

    def test_at_most_30_frames_a_second_are_analysed(self):
        self.assertEqual(scan.MAX_ANALYSED_FPS, 30)
        path = os.path.join(self.dir, "s.mp4")
        calibration = synth.write_video(path, [(60, 1.0, 1.5, "right")], fps=60)
        import cv2
        retrieved = []

        class Spy(object):
            def __init__(self, cap):
                self.cap = cap

            def __getattr__(self, name):
                return getattr(self.cap, name)

            def retrieve(self):
                retrieved.append(1)
                return self.cap.retrieve()

        with mock.patch.object(scan, "open_video", lambda p: Spy(cv2.VideoCapture(p))):
            result = scan.run({"path": path, "calibration": calibration}, noop)
        self.assertLessEqual(len(retrieved), result["frames"] // 2 + 1)
        self.assertGreater(len(retrieved), 10)

    def test_opencv_leaves_one_core_free(self):
        import cv2
        path = os.path.join(self.dir, "t.mp4")
        calibration = synth.write_video(path, [(60, 1.0, 1.5, "right")])
        with mock.patch.object(cv2, "setNumThreads") as setter, mock.patch.object(os, "cpu_count", return_value=8):
            scan.run({"path": path, "calibration": calibration}, noop)
        setter.assert_called_with(7)
        with mock.patch.object(cv2, "setNumThreads") as setter, mock.patch.object(os, "cpu_count", return_value=1):
            scan.run({"path": path, "calibration": calibration}, noop)
        setter.assert_called_with(1)

    def test_error_sentences_are_plain(self):
        banned = ("helper", "job", "json", "request", "4k")
        info = {"width": 4096, "height": 2304, "fps": 30.0, "frameCount": 300, "durationS": 10.0}
        with self.assertRaises(UserError) as caught:
            scan.check_limits(info)
        bad = None
        with self.assertRaises(UserError) as caught2:
            scan.check_calibration(bad, {"width": 640, "height": 360})
        for error in (caught, caught2):
            text = str(error.exception).lower()
            for word in banned:
                self.assertNotIn(word, text)
        self.assertEqual(cancel.CANCELLED, "Reading stopped. Press Try again to start over.")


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

        with mock.patch.object(cancel, "stdin_closed", closing):
            with self.assertRaises(UserError) as caught:
                scan.run({"path": path, "calibration": calibration}, noop)
        self.assertEqual(str(caught.exception), "Reading stopped. Press Try again to start over.")

    def test_stdin_closed_sees_a_closed_pipe_but_not_an_open_one(self):
        r, w = os.pipe()
        try:
            self.assertFalse(cancel._stdin_closed(r))
            os.write(w, b"{}\n")
            self.assertFalse(cancel._stdin_closed(r))
            os.close(w)
            w = None
            self.assertFalse(cancel._stdin_closed(r))  # data still waiting
            os.read(r, 100)
            self.assertTrue(cancel._stdin_closed(r))
        finally:
            os.close(r)
            if w is not None:
                os.close(w)

    def test_stdin_that_is_not_a_pipe_never_cancels(self):
        fd = os.open(os.devnull, os.O_RDONLY)
        try:
            self.assertFalse(cancel._stdin_closed(fd))
        finally:
            os.close(fd)


class NoteLengthTests(ScanCase):
    """Starts and ends must both be right: a quarter note of 0.6 s must not come back 0.46 s."""

    def check_lengths(self, fps, glow):
        truth = [(60, 1.0, 1.48, "right"), (62, 1.0, 1.48, "left"), (64, 2.0, 2.6, "right"),
                 (48, 2.0, 4.4, "left"), (67, 3.0, 3.72, "right"), (72, 4.0, 6.4, "right")]
        found, _ = self.scan(truth, fps=fps, glow=glow, speed=300, name="len%d_%d.mp4" % (fps, glow))
        self.assertMatches(truth, found, fps=fps, tolerance=1.01, label="exact lengths %d fps glow %d" % (fps, glow))

    def test_30_fps_without_glow(self):
        self.check_lengths(30, 0)

    def test_30_fps_with_glow(self):
        self.check_lengths(30, 8)

    def test_60_fps_without_glow(self):
        self.check_lengths(60, 0)

    def test_60_fps_with_glow(self):
        self.check_lengths(60, 8)

    def test_the_demo_video_notes_have_their_drawn_lengths(self):
        import json
        import make_demo_video
        path = os.path.join(self.dir, "demo.mp4")
        with mock.patch.object(sys, "argv", ["make_demo_video.py", path]), \
                mock.patch("builtins.print") as printed:
            make_demo_video.main()
        info = json.loads(printed.call_args[0][0])
        result = scan.run({"path": path, "calibration": info["calibration"]}, noop)
        truth = [(p, 1.0 + s * make_demo_video.BEAT, 1.0 + (s + n) * make_demo_video.BEAT - 0.12, h)
                 for p, s, n, h in info["song"]]
        self.assertMatches(truth, result["notes"], tolerance=1.01, label="demo video")
        quarters = [round(n["endS"] - n["startS"], 3) for n in result["notes"]
                    if n["pitch"] in (72, 74, 76, 77)]
        print("demo quarter-note lengths (s): %r" % quarters, file=sys.stderr)
        for length in quarters:
            self.assertAlmostEqual(length, 0.48, delta=0.02)


class ClassifyTests(unittest.TestCase):
    def test_tolerance_shrinks_for_close_colours(self):
        far = scan.tolerance((255, 140, 40), (60, 160, 255))
        near = scan.tolerance((255, 140, 40), (255, 185, 40))
        self.assertLess(near, far)
        self.assertGreater(near, 0)


class TidyTests(unittest.TestCase):
    def test_the_stop_check_lives_in_cancel_not_in_scan(self):
        self.assertFalse(hasattr(scan, "stdin_closed"))
        self.assertFalse(hasattr(scan, "CANCELLED"))

    def test_a_scan_sentence_never_says_please(self):
        info = {"width": 4096, "height": 2304, "fps": 30.0, "frameCount": 300, "durationS": 10.0}
        long_info = dict(info, width=640, height=360, durationS=16 * 60.0)
        for bad in (info, long_info):
            with self.assertRaises(UserError) as caught:
                scan.check_limits(bad)
            self.assertNotIn("please", str(caught.exception).lower())

    def test_row_to_seconds_adds_the_fall_time_of_the_rows_to_the_frame_time(self):
        self.assertAlmostEqual(scan.row_to_seconds(10, 1 / 30.0, 30, 300.0), 10 / 30.0 + 0.1)
        self.assertAlmostEqual(scan.row_to_seconds(0, 1 / 30.0, 0, 300.0), 0.0)

    def test_a_look_has_named_fields(self):
        near = np.zeros((8, 40), dtype=bool)
        near[6:, 0:10] = True
        c0, c1 = np.array([0, 20]), np.array([10, 30])
        look = scan._look(near, c0, c1, (c1 - c0).astype(np.float32), (c0, c1))
        self.assertIsInstance(look, scan.KeyLook)
        self.assertEqual(look.timing.tolist(), [True, False])
        self.assertEqual(scan.KeyLook._fields[0], "timing")
        self.assertIn("top_row", scan.KeyLook._fields)
        strip = scan.Strip(anywhere=None, low_row=None, top_row=None, rows=8, skip=2, speed=None)
        self.assertEqual(strip.rows, 8)


def tearDownModule():
    print("\nMeasured accuracy (worst start / worst end error, in frames):")
    for line in MEASURED:
        print("  " + line)


if __name__ == "__main__":
    unittest.main()
