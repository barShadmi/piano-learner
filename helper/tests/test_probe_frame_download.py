import os
import shutil
import sys
import tempfile
import types
import unittest
from unittest import mock

HELPER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HELPER)

import cv2  # noqa: E402
import numpy as np  # noqa: E402

import main  # noqa: E402
from commands import download, frame, probe  # noqa: E402
from commands.probe import UserError  # noqa: E402


def noop(value, note=""):
    pass


def write_video(path, width=64, height=48, fps=10, frames=20):
    """A tiny mp4: frame i is filled with grey level i * 10 (so frames differ)."""
    writer = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
    assert writer.isOpened()
    for i in range(frames):
        writer.write(np.full((height, width, 3), min(255, i * 10), dtype=np.uint8))
    writer.release()


class TempDirCase(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.dir, True)

    def path(self, name):
        return os.path.join(self.dir, name)


class RegistrationTests(unittest.TestCase):
    def test_commands_are_found_by_main(self):
        for name in ("probe", "frame", "download"):
            self.assertIn(name, main.COMMANDS)


class ProbeTests(TempDirCase):
    def test_reports_size_fps_frames_and_duration(self):
        p = self.path("a.mp4")
        write_video(p, 64, 48, 10, 20)
        r = probe.run({"path": p}, noop)
        self.assertEqual((r["width"], r["height"]), (64, 48))
        self.assertAlmostEqual(r["fps"], 10, places=1)
        self.assertEqual(r["frameCount"], 20)
        self.assertAlmostEqual(r["durationS"], 2.0, places=1)

    def test_missing_file_is_a_plain_sentence(self):
        with self.assertRaises(UserError) as cm:
            probe.run({"path": self.path("nope.mp4")}, noop)
        self.assertEqual(str(cm.exception), "That video file could not be found.")

    def test_a_text_file_is_not_a_video(self):
        p = self.path("t.mp4")
        with open(p, "w") as f:
            f.write("not a video")
        with self.assertRaises(UserError) as cm:
            probe.run({"path": p}, noop)
        self.assertEqual(str(cm.exception), "That file could not be read as a video.")

    def test_path_must_be_text(self):
        for bad in (None, 5, "", ["a"]):
            with self.assertRaises(UserError):
                probe.run({"path": bad}, noop)


class FrameTests(TempDirCase):
    def test_writes_a_jpeg_at_the_time_asked(self):
        p = self.path("a.mp4")
        write_video(p)
        out = self.path("f.jpg")
        r = frame.run({"path": p, "timeS": 1.0, "out": out}, noop)
        img = cv2.imread(out)
        self.assertIsNotNone(img)
        self.assertEqual((r["width"], r["height"]), (64, 48))
        self.assertEqual(r["scale"], 1)
        # Frame 10 is grey ~100 (JPEG and mp4 are lossy, allow slack).
        self.assertAlmostEqual(float(img.mean()), 100, delta=15)

    def test_wide_video_is_scaled_to_1280(self):
        p = self.path("wide.mp4")
        write_video(p, 2000, 100, 5, 3)
        out = self.path("f.jpg")
        r = frame.run({"path": p, "timeS": 0, "out": out}, noop)
        self.assertEqual(r["width"], 1280)
        self.assertEqual(r["height"], 64)
        self.assertAlmostEqual(r["scale"], 0.64)
        img = cv2.imread(out)
        self.assertEqual(img.shape[:2], (64, 1280))

    def test_time_past_the_end_is_a_plain_sentence(self):
        p = self.path("a.mp4")
        write_video(p)
        with self.assertRaises(UserError) as cm:
            frame.run({"path": p, "timeS": 99, "out": self.path("f.jpg")}, noop)
        self.assertEqual(str(cm.exception), "That time is past the end of the video.")

    def test_bad_arguments_are_refused(self):
        p = self.path("a.mp4")
        write_video(p)
        for args in (
            {"path": p, "timeS": -1, "out": self.path("f.jpg")},
            {"path": p, "timeS": "1", "out": self.path("f.jpg")},
            {"path": p, "timeS": float("nan"), "out": self.path("f.jpg")},
            {"path": p, "timeS": 1, "out": self.path("f.png")},
            {"path": p, "timeS": 1, "out": ""},
        ):
            with self.assertRaises(UserError):
                frame.run(args, noop)

    def test_missing_video_is_a_plain_sentence(self):
        with self.assertRaises(UserError) as cm:
            frame.run({"path": self.path("x.mp4"), "timeS": 0, "out": self.path("f.jpg")}, noop)
        self.assertEqual(str(cm.exception), "That video file could not be found.")


class UrlCheckTests(unittest.TestCase):
    def test_accepts_youtube_hosts(self):
        for url in (
            "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtube.com/watch?v=dQw4w9WgXcQ",
            "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://youtu.be/dQw4w9WgXcQ",
        ):
            download.check_url(url)

    def test_refuses_everything_else(self):
        bad = (
            "http://www.youtube.com/watch?v=dQw4w9WgXcQ",
            "https://evil.com/watch?v=x",
            "https://www.youtube.com.evil.com/watch?v=x",
            "https://evil.com/?u=https://www.youtube.com/",
            "https://user:pw@www.youtube.com/watch?v=x",
            "https://www.youtube.com@evil.com/watch?v=x",
            "file:///etc/passwd",
            "ftp://youtu.be/x",
            "youtube.com/watch?v=x",
            "",
            None,
            42,
        )
        for url in bad:
            with self.assertRaises(UserError, msg=repr(url)) as cm:
                download.check_url(url)
            self.assertEqual(str(cm.exception), "That link is not a YouTube video.")


def fake_ytdlp(info, fail=None, size_ok=True):
    """A stand-in for the yt_dlp module. Records options and calls."""
    calls = []

    class DownloadError(Exception):
        pass

    class FakeYDL:
        def __init__(self, opts):
            self.opts = opts
            calls.append(("init", opts))

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def extract_info(self, url, download=True):
            calls.append(("extract", url, download))
            if fail:
                raise DownloadError(fail)
            if download:
                for hook in self.opts.get("progress_hooks", []):
                    hook({"status": "downloading", "downloaded_bytes": 50, "total_bytes": 100})
                    hook({"status": "finished", "downloaded_bytes": 100, "total_bytes": 100})
                target = os.path.join(self.opts["paths"]["home"], info["id"] + ".mp4")
                with open(target, "wb") as f:
                    f.write(b"video")
            return dict(info)

    mod = types.SimpleNamespace(YoutubeDL=FakeYDL, utils=types.SimpleNamespace(DownloadError=DownloadError))
    return mod, calls


GOOD_URL = "https://www.youtube.com/watch?v=abcDEF12345"
INFO = {"id": "abcDEF12345", "ext": "mp4", "title": "A song", "duration": 120}


class DownloadTests(TempDirCase):
    def run_download(self, mod, args=None):
        with mock.patch.object(download, "_load_ytdlp", return_value=mod):
            return download.run(args or {"url": GOOD_URL, "outDir": self.dir}, noop)

    def test_bad_url_never_touches_yt_dlp(self):
        with mock.patch.object(download, "_load_ytdlp", side_effect=AssertionError("loaded")):
            with self.assertRaises(UserError):
                download.run({"url": "https://evil.com/x", "outDir": self.dir}, noop)

    def test_downloads_into_out_dir_named_by_video_id(self):
        mod, _ = fake_ytdlp(INFO)
        r = self.run_download(mod)
        self.assertEqual(r["path"], os.path.join(self.dir, "abcDEF12345.mp4"))
        self.assertTrue(os.path.exists(r["path"]))
        self.assertEqual(r["title"], "A song")
        self.assertEqual(r["id"], "abcDEF12345")

    def test_options_are_safe(self):
        mod, calls = fake_ytdlp(INFO)
        self.run_download(mod)
        opts = [c[1] for c in calls if c[0] == "init"][-1]
        self.assertTrue(opts["noplaylist"])
        self.assertEqual(opts["format"], "best[height<=720][ext=mp4]/best[height<=720]/best")
        self.assertEqual(opts["max_filesize"], 800 * 1024 * 1024)
        self.assertEqual(opts["outtmpl"], "%(id)s.%(ext)s")
        self.assertEqual(opts["paths"]["home"], self.dir)
        self.assertTrue(opts["quiet"])
        self.assertTrue(opts["noprogress"])

    def test_progress_lines_are_forwarded(self):
        mod, _ = fake_ytdlp(INFO)
        seen = []
        with mock.patch.object(download, "_load_ytdlp", return_value=mod):
            download.run({"url": GOOD_URL, "outDir": self.dir}, lambda v, n="": seen.append(v))
        self.assertIn(0.5, seen)
        self.assertTrue(all(0 <= v <= 1 for v in seen))

    def test_network_failure_is_a_plain_sentence(self):
        mod, _ = fake_ytdlp(INFO, fail="getaddrinfo failed with secret details")
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(
            str(cm.exception),
            "The video could not be downloaded. Check your internet connection.")

    def test_a_playlist_result_is_refused(self):
        mod, _ = fake_ytdlp({"_type": "playlist", "id": "PL1", "entries": []})
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(str(cm.exception), "That link is not a YouTube video.")

    def test_too_big_is_refused_before_downloading(self):
        mod, calls = fake_ytdlp(dict(INFO, filesize_approx=900 * 1024 * 1024))
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(str(cm.exception), "That video is too big. The limit is 800 MB.")
        self.assertNotIn(("extract", GOOD_URL, True), calls)

    def test_odd_video_id_is_refused(self):
        mod, _ = fake_ytdlp(dict(INFO, id="../../evil"))
        with self.assertRaises(UserError):
            self.run_download(mod)

    def test_out_dir_is_created_and_must_be_text(self):
        mod, _ = fake_ytdlp(INFO)
        sub = os.path.join(self.dir, "videos", "new")
        r = self.run_download(mod, {"url": GOOD_URL, "outDir": sub})
        self.assertEqual(r["path"], os.path.join(sub, "abcDEF12345.mp4"))
        for bad in (None, "", 3):
            with self.assertRaises(UserError):
                self.run_download(mod, {"url": GOOD_URL, "outDir": bad})

    def test_missing_output_file_is_a_failure_sentence(self):
        mod, _ = fake_ytdlp(INFO)
        # yt-dlp skips a too-large file silently: simulate by deleting what it wrote.
        orig = mod.YoutubeDL.extract_info

        def skip(self, url, download=True):
            info = orig(self, url, download)
            if download:
                os.remove(os.path.join(self.opts["paths"]["home"], info["id"] + ".mp4"))
            return info

        mod.YoutubeDL.extract_info = skip
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(
            str(cm.exception),
            "The video could not be downloaded. Check your internet connection.")


if __name__ == "__main__":
    unittest.main()
