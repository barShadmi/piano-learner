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

import cancel  # noqa: E402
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
        # A test runner may give the tests a closed pipe as stdin (CI does): that must not look like a Stop.
        patcher = mock.patch.object(cancel, "stdin_closed", lambda fd=0: False)
        patcher.start()
        self.addCleanup(patcher.stop)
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
        self.assertEqual(str(cm.exception), "That time is not inside the video. Move the slider and try again.")

    def test_a_bad_time_says_to_move_the_slider(self):
        p = self.path("a.mp4")
        write_video(p)
        with self.assertRaises(UserError) as cm:
            frame.run({"path": p, "timeS": -1, "out": self.path("f.jpg")}, noop)
        self.assertEqual(str(cm.exception), "That time is not inside the video. Move the slider and try again.")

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

    def test_a_picture_name_that_is_not_jpg_is_refused_without_a_file_type_in_the_sentence(self):
        p = self.path("a.mp4")
        write_video(p)
        with self.assertRaises(UserError) as cm:
            frame.run({"path": p, "timeS": 1, "out": self.path("f.png")}, noop)
        self.assertEqual(str(cm.exception), "The picture could not be read. Try another time in the video.")
        self.assertNotIn(".jpg", str(cm.exception))

    def test_a_picture_that_cannot_be_written_says_it_could_not_be_saved(self):
        import cv2
        from unittest import mock

        p = self.path("a.mp4")
        write_video(p)
        with mock.patch.object(cv2, "imwrite", return_value=False):
            with self.assertRaises(UserError) as cm:
                frame.run({"path": p, "timeS": 1, "out": self.path("f.jpg")}, noop)
        self.assertEqual(str(cm.exception),
                         "The picture could not be saved. Check that the disk has room, then try again.")

    def test_missing_video_is_a_plain_sentence(self):
        with self.assertRaises(UserError) as cm:
            frame.run({"path": self.path("x.mp4"), "timeS": 0, "out": self.path("f.jpg")}, noop)
        self.assertEqual(str(cm.exception), "That video file could not be found.")


class UrlCheckTests(unittest.TestCase):
    def setUp(self):
        patcher = mock.patch.object(cancel, "stdin_closed", lambda fd=0: False)
        patcher.start()
        self.addCleanup(patcher.stop)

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
            self.assertEqual(str(cm.exception), download.NOT_YOUTUBE)

    def test_playlist_parts_are_dropped_and_the_real_extractor_takes_the_link(self):
        from yt_dlp.extractor import gen_extractor_classes
        vid = "dQw4w9WgXcQ"
        clean = "https://www.youtube.com/watch?v=" + vid
        for url in (
            clean + "&list=PLabc123&index=3&start_radio=1&t=42s",
            "https://www.youtube.com/watch?list=PLabc123&v=" + vid + "&pp=xyz",
            "https://m.youtube.com/watch?v=" + vid + "&list=RD" + vid,
            "https://youtu.be/" + vid + "?list=PLabc123&t=5",
            "https://www.youtube.com/shorts/" + vid + "?feature=share",
            clean,
        ):
            cleaned = download.check_url(url)
            self.assertEqual(cleaned, clean, url)
            names = [e.IE_NAME for e in gen_extractor_classes() if e.suitable(cleaned) and e.IE_NAME != "generic"]
            self.assertEqual(names, ["youtube"], url)

    def test_a_pure_playlist_link_gets_the_playlist_sentence(self):
        for url in ("https://www.youtube.com/playlist?list=PLabc123",
                    "https://youtube.com/playlist?list=PLabc123&index=2"):
            with self.assertRaises(UserError, msg=url) as cm:
                download.check_url(url)
            self.assertEqual(str(cm.exception), download.PLAYLIST)
        self.assertEqual(download.PLAYLIST, "That link is a playlist. Open one video and copy its link.")

    def test_run_gives_yt_dlp_the_cleaned_link(self):
        mod, calls = fake_ytdlp(INFO)
        url = "https://www.youtube.com/watch?v=abcDEF12345&list=PLx&index=2"
        with mock.patch.object(download, "_load_ytdlp", return_value=mod):
            download.run({"url": url, "outDir": tempfile.mkdtemp()}, noop)
        urls = {c[1] for c in calls if c[0] == "extract"}
        self.assertEqual(urls, {"https://www.youtube.com/watch?v=abcDEF12345"})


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
        self.assertEqual(opts["format"], "bestvideo[height<=1080][vcodec^=avc1][ext=mp4]/best[height<=720][ext=mp4]/best")
        self.assertEqual(opts["allowed_extractors"], ["youtube"])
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
        self.assertEqual(str(cm.exception), download.NETWORK)

    def test_a_connection_failure_with_no_telltale_words_is_still_the_network_sentence(self):
        import socket
        import urllib.error
        for error in (OSError("boom"), socket.timeout("x"), ConnectionResetError("x"),
                      urllib.error.URLError("x"), TimeoutError()):
            mod, _ = fake_ytdlp(INFO)

            def broken(self, url, download=True, error=error):
                raise RuntimeError("ERROR: Unable to download webpage") from error

            mod.YoutubeDL.extract_info = broken
            with self.assertRaises(UserError, msg=repr(error)) as cm:
                self.run_download(mod)
            self.assertEqual(str(cm.exception), download.NETWORK, repr(error))

    def test_a_full_disk_or_a_file_error_is_the_not_saved_sentence_not_the_network_one(self):
        import errno
        import os
        for code in (errno.ENOSPC, errno.EACCES, errno.EROFS, errno.EIO, errno.EFBIG):
            for wrap in (False, True):
                mod, _ = fake_ytdlp(INFO)
                error = OSError(code, os.strerror(code))

                def broken(self, url, download=True, error=error, wrap=wrap):
                    if wrap:
                        raise RuntimeError("ERROR: unable to write data") from error
                    raise error

                mod.YoutubeDL.extract_info = broken
                with self.assertRaises(UserError, msg=str(code)) as cm:
                    self.run_download(mod)
                self.assertEqual(str(cm.exception), download.NOT_SAVED, str(code))

    def test_a_proxy_or_transport_failure_by_class_name_is_the_network_sentence(self):
        class ProxyError(Exception):
            pass

        class TransportError(Exception):
            pass

        for cls in (ProxyError, TransportError):
            mod, _ = fake_ytdlp(INFO)

            def broken(self, url, download=True, cls=cls):
                raise cls("nothing helpful")

            mod.YoutubeDL.extract_info = broken
            with self.assertRaises(UserError) as cm:
                self.run_download(mod)
            self.assertEqual(str(cm.exception), download.NETWORK)

    def test_only_a_real_refusal_says_youtube_would_not_give_the_video(self):
        mod, _ = fake_ytdlp(INFO, fail="HTTP Error 403: Forbidden")
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(str(cm.exception), download.CHANGED)

    def test_download_sentences_use_the_same_words_everywhere(self):
        for text in (download.NOT_YOUTUBE, download.NETWORK, download.PRIVATE, download.UNAVAILABLE,
                     download.CHANGED, download.PLAYLIST, download.LIVE, download.TOO_BIG,
                     download.NO_FOLDER, download.FOLDER_FAILED, download.NOT_SAVED):
            lowered = text.lower()
            self.assertNotIn("please", lowered)
            self.assertNotIn("pick", lowered)
            self.assertNotIn("close the app", lowered)
        self.assertIn("Close PianoLearner and open it again", download.NO_FOLDER)
        self.assertFalse(hasattr(download, "FAILED"))

    def test_a_private_video_says_so(self):
        mod, _ = fake_ytdlp(INFO, fail="ERROR: [youtube] abc: Private video. Sign in if you've been granted access")
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(str(cm.exception), download.PRIVATE)

    def test_sign_in_to_confirm_not_a_bot_is_the_try_later_sentence(self):
        for text in ("ERROR: [youtube] abc: Sign in to confirm you\u2019re not a bot. Use --cookies",
                     "Sign in to confirm you're not a bot"):
            mod, _ = fake_ytdlp(INFO, fail=text)
            with self.assertRaises(UserError) as cm:
                self.run_download(mod)
            self.assertEqual(str(cm.exception), download.CHANGED)

    def test_an_unavailable_video_says_so(self):
        mod, _ = fake_ytdlp(INFO, fail="ERROR: Video unavailable")
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(str(cm.exception), download.UNAVAILABLE)

    def test_an_unknown_failure_says_youtube_may_have_changed(self):
        mod, _ = fake_ytdlp(INFO, fail="Unable to extract player response")
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(str(cm.exception), download.CHANGED)

    def test_every_download_sentence_is_plain(self):
        for text in (download.NOT_YOUTUBE, download.NETWORK, download.PRIVATE, download.UNAVAILABLE,
                     download.CHANGED, download.PLAYLIST, download.LIVE, download.TOO_BIG,
                     download.NO_FOLDER, download.FOLDER_FAILED, download.NOT_SAVED):
            lowered = text.lower()
            for word in ("helper", "job", "json", "request", "4k"):
                self.assertNotIn(word, lowered)
            self.assertTrue(text.endswith("."))

    def test_a_live_stream_is_refused_before_downloading(self):
        for extra in ({"is_live": True}, {"live_status": "is_upcoming"}, {"live_status": "post_live"},
                      {"live_status": "is_live"}):
            mod, calls = fake_ytdlp(dict(INFO, **extra))
            with self.assertRaises(UserError) as cm:
                self.run_download(mod)
            self.assertEqual(str(cm.exception), download.LIVE)
            self.assertNotIn(("extract", GOOD_URL, True), calls)

    def test_stopping_during_the_download_cancels_and_cleans_up(self):
        mod, _ = fake_ytdlp(INFO)
        orig = mod.YoutubeDL.extract_info

        def with_part(self, url, download=True):
            if download:
                for name in ("abcDEF12345.mp4.part", "abcDEF12345.mp4.ytdl", "abcDEF12345.f137.mp4.part"):
                    with open(os.path.join(self.opts["paths"]["home"], name), "wb") as f:
                        f.write(b"x")
            return orig(self, url, download)

        mod.YoutubeDL.extract_info = with_part
        with mock.patch.object(cancel, "stdin_closed", lambda fd=0: True):
            with self.assertRaises(UserError) as cm:
                self.run_download(mod)
        self.assertEqual(str(cm.exception), "Download stopped.")
        self.assertEqual(os.listdir(self.dir), [])

    def test_a_failed_download_removes_part_files_too(self):
        mod, _ = fake_ytdlp(INFO)
        orig = mod.YoutubeDL.extract_info

        def broken(self, url, download=True):
            if download:
                with open(os.path.join(self.opts["paths"]["home"], "abcDEF12345.mp4.part"), "wb") as f:
                    f.write(b"x")
                raise RuntimeError("Unable to extract something")
            return orig(self, url, download)

        mod.YoutubeDL.extract_info = broken
        with self.assertRaises(UserError):
            self.run_download(mod)
        self.assertEqual(os.listdir(self.dir), [])

    def test_other_files_in_the_folder_are_left_alone(self):
        with open(self.path("other.mp4"), "wb") as f:
            f.write(b"keep")
        mod, _ = fake_ytdlp(INFO, fail="Unable to extract")
        with self.assertRaises(UserError):
            self.run_download(mod)
        self.assertEqual(os.listdir(self.dir), ["other.mp4"])

    def test_a_playlist_result_is_refused(self):
        mod, _ = fake_ytdlp({"_type": "playlist", "id": "PL1", "entries": []})
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(str(cm.exception), download.PLAYLIST)

    def test_too_big_is_refused_before_downloading(self):
        mod, calls = fake_ytdlp(dict(INFO, filesize_approx=900 * 1024 * 1024))
        with self.assertRaises(UserError) as cm:
            self.run_download(mod)
        self.assertEqual(str(cm.exception), download.TOO_BIG)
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
        self.assertEqual(str(cm.exception), download.NOT_SAVED)


if __name__ == "__main__":
    unittest.main()
