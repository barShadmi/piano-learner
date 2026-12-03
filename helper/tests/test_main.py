import io
import json
import os
import subprocess
import sys
import unittest

HELPER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HELPER)

import main  # noqa: E402


def run_lines(text):
    """Feed text to the loop; return (parsed reply lines, raw output)."""
    out = io.StringIO()
    main.run(io.StringIO(text), out)
    raw = out.getvalue()
    return [json.loads(line) for line in raw.splitlines()], raw


def req(i, cmd, args=None):
    return json.dumps({"id": i, "cmd": cmd, "args": args or {}}) + "\n"


class LoopTests(unittest.TestCase):
    def test_a_user_error_sentence_reaches_the_reply(self):
        class UserError(Exception):
            pass

        def boom(args, progress):
            raise UserError("That link is not a YouTube video.")

        main.COMMANDS["boom"] = boom
        try:
            replies, _ = run_lines(req(1, "boom"))
        finally:
            del main.COMMANDS["boom"]
        self.assertEqual(replies[0]["error"], "That link is not a YouTube video.")

    def test_ping_reports_versions(self):
        replies, _ = run_lines(req(1, "ping"))
        self.assertEqual(len(replies), 1)
        r = replies[0]
        self.assertEqual(r["id"], 1)
        self.assertTrue(r["ok"])
        res = r["result"]
        self.assertTrue(res["pong"])
        self.assertRegex(res["python"], r"^\d+\.\d+\.\d+")
        self.assertTrue(res["cv2"])
        self.assertTrue(res["numpy"])

    def test_version_is_one(self):
        replies, _ = run_lines(req(2, "version"))
        self.assertEqual(replies, [{"id": 2, "ok": True, "result": {"helper": 1}}])

    def test_unknown_command_fails_and_loop_goes_on(self):
        replies, _ = run_lines(req(3, "nope") + req(4, "version"))
        self.assertEqual([r["id"] for r in replies], [3, 4])
        self.assertFalse(replies[0]["ok"])
        self.assertIsInstance(replies[0]["error"], str)
        self.assertTrue(replies[1]["ok"])

    def test_bad_json_fails_and_loop_goes_on(self):
        replies, _ = run_lines("{not json\n" + req(5, "version"))
        self.assertEqual(len(replies), 2)
        self.assertFalse(replies[0]["ok"])
        self.assertIsNone(replies[0]["id"])
        self.assertEqual(replies[1]["id"], 5)

    def test_non_object_request_fails(self):
        replies, _ = run_lines("[1,2]\n" + req(6, "version"))
        self.assertFalse(replies[0]["ok"])
        self.assertTrue(replies[1]["ok"])

    def test_oversize_line_fails_and_next_line_works(self):
        big = "x" * (main.MAX_LINE + 10) + "\n"
        replies, _ = run_lines(big + req(7, "version"))
        self.assertEqual(len(replies), 2)
        self.assertFalse(replies[0]["ok"])
        self.assertIn("too long", replies[0]["error"])
        self.assertEqual(replies[1]["id"], 7)
        self.assertTrue(replies[1]["ok"])

    def test_exception_in_command_gives_error_line(self):
        def boom(args, progress):
            raise RuntimeError("secret internals")

        main.COMMANDS["boom"] = boom
        real_err = sys.stderr
        sys.stderr = io.StringIO()
        try:
            replies, _ = run_lines(req(8, "boom") + req(9, "version"))
        finally:
            sys.stderr = real_err
            del main.COMMANDS["boom"]
        self.assertFalse(replies[0]["ok"])
        self.assertEqual(replies[0]["id"], 8)
        self.assertNotIn("secret internals", replies[0]["error"])
        self.assertTrue(replies[1]["ok"])

    def test_progress_lines_come_before_reply(self):
        def slow(args, progress):
            progress(0.5, "half")
            return {"done": True}

        main.COMMANDS["slow"] = slow
        try:
            replies, _ = run_lines(req(10, "slow"))
        finally:
            del main.COMMANDS["slow"]
        self.assertEqual(replies[0], {"id": 10, "progress": 0.5, "note": "half"})
        self.assertEqual(replies[1], {"id": 10, "ok": True, "result": {"done": True}})

    def test_stray_print_does_not_reach_protocol_output(self):
        def chatty(args, progress):
            print("hello from a library")
            return {}

        main.COMMANDS["chatty"] = chatty
        real_err = sys.stderr
        sys.stderr = io.StringIO()
        try:
            out = io.StringIO()
            main.run(io.StringIO(req(11, "chatty")), out, guard_stdout=True)
            err_text = sys.stderr.getvalue()
        finally:
            sys.stderr = real_err
            del main.COMMANDS["chatty"]
        for line in out.getvalue().splitlines():
            json.loads(line)
        self.assertIn("hello from a library", err_text)

    def test_deeply_nested_json_fails_and_loop_goes_on(self):
        replies, _ = run_lines("[" * 200000 + "\n" + req(20, "version"))
        self.assertEqual(len(replies), 2)
        self.assertFalse(replies[0]["ok"])
        self.assertIsNone(replies[0]["id"])
        self.assertEqual(replies[1]["id"], 20)
        self.assertTrue(replies[1]["ok"])

    def test_only_a_real_int_id_is_echoed(self):
        lines = (
            '{"id": true, "cmd": "version"}\n'
            '{"id": NaN, "cmd": "version"}\n'
            '{"id": "7", "cmd": "version"}\n'
            '{"id": 1.5, "cmd": "version"}\n'
            '{"id": 21, "cmd": "version"}\n'
        )
        replies, raw = run_lines(lines)
        self.assertEqual([r["id"] for r in replies], [None, None, None, None, 21])
        self.assertNotIn("NaN", raw)

    def test_line_limit_counts_bytes_on_a_binary_stdin(self):
        # 600000 two-byte characters: under the limit in characters, over in bytes.
        big = ("\u00e9" * 600000 + "\n").encode("utf-8")
        out = io.StringIO()
        main.run(io.BytesIO(big + req(22, "version").encode()), out)
        replies = [json.loads(line) for line in out.getvalue().splitlines()]
        self.assertEqual(len(replies), 2)
        self.assertIn("too long", replies[0]["error"])
        self.assertEqual(replies[1]["id"], 22)

    def test_normal_lines_work_on_a_binary_stdin(self):
        out = io.StringIO()
        main.run(io.BytesIO((req(23, "version") + req(24, "version")).encode()), out)
        self.assertEqual([json.loads(l)["id"] for l in out.getvalue().splitlines()], [23, 24])

    def test_quit_ends_loop(self):
        replies, _ = run_lines(req(12, "quit") + req(13, "version"))
        self.assertEqual([r["id"] for r in replies], [12])
        self.assertTrue(replies[0]["ok"])

    def test_eof_ends_loop(self):
        replies, raw = run_lines("")
        self.assertEqual(replies, [])
        self.assertEqual(raw, "")

    def test_blank_lines_are_ignored(self):
        replies, _ = run_lines("\n\n" + req(14, "version"))
        self.assertEqual([r["id"] for r in replies], [14])


class SubprocessTests(unittest.TestCase):
    def start(self):
        env = {"PYTHONIOENCODING": "utf-8", "PYTHONUNBUFFERED": "1",
               "PYTHONDONTWRITEBYTECODE": "1"}
        return subprocess.Popen(
            [sys.executable, "-I", "-B", os.path.join(HELPER, "main.py")],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            text=True, cwd=HELPER, env=env)

    def test_real_process_ping_then_quit(self):
        p = self.start()
        try:
            p.stdin.write(req(1, "ping"))
            p.stdin.flush()
            reply = json.loads(p.stdout.readline())
            self.assertTrue(reply["ok"])
            self.assertTrue(reply["result"]["pong"])
            p.stdin.write(req(2, "quit"))
            p.stdin.flush()
            self.assertTrue(json.loads(p.stdout.readline())["ok"])
            self.assertEqual(p.wait(timeout=10), 0)
        finally:
            p.kill()
            p.communicate()

    def test_real_process_exits_on_eof(self):
        p = self.start()
        try:
            out, _ = p.communicate("", timeout=10)
            self.assertEqual(out, "")
            self.assertEqual(p.returncode, 0)
        finally:
            p.kill()

    def test_native_write_to_fd1_does_not_break_the_protocol(self):
        code = (
            "import os, sys\n"
            "sys.path.insert(0, %r)\n"
            "import main\n"
            "out = main.protect_stdout()\n"
            "os.write(1, b'native noise\\n')\n"
            "main.run(sys.stdin.buffer, out)\n" % HELPER
        )
        p = subprocess.Popen(
            [sys.executable, "-I", "-B", "-c", code],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            cwd=HELPER, env={"PYTHONDONTWRITEBYTECODE": "1"})
        try:
            out, err = p.communicate(req(1, "version").encode(), timeout=10)
        finally:
            p.kill()
        lines = out.decode().splitlines()
        self.assertEqual(len(lines), 1)
        self.assertEqual(json.loads(lines[0])["id"], 1)
        self.assertIn(b"native noise", err)

    def test_real_process_stdout_only_has_protocol_lines(self):
        p = self.start()
        try:
            out, _ = p.communicate(req(1, "version") + "garbage\n", timeout=10)
        finally:
            p.kill()
        lines = out.splitlines()
        self.assertEqual(len(lines), 2)
        for line in lines:
            json.loads(line)



class PlainWordsTests(unittest.TestCase):
    def test_every_error_sentence_is_plain_and_has_a_next_step(self):
        replies, _ = run_lines("{bad\n[1]\n" + "x" * (main.MAX_LINE + 5) + "\n" + req(1, "nope"))
        self.assertEqual(len(replies), 4)
        for reply in replies:
            text = reply["error"].lower()
            for word in ("helper", "job", "json", "request", "4k", "command"):
                self.assertNotIn(word, text)
            self.assertIn("try again", text)

    def test_a_crash_inside_a_command_says_try_again(self):
        def boom(args, progress):
            raise RuntimeError("secret internals")

        main.COMMANDS["boom"] = boom
        real_err = sys.stderr
        sys.stderr = io.StringIO()
        try:
            replies, _ = run_lines(req(8, "boom"))
        finally:
            sys.stderr = real_err
            del main.COMMANDS["boom"]
        self.assertEqual(replies[0]["error"], main.FAILED)
        self.assertNotIn("command", main.FAILED.lower())


class BigReplyTests(unittest.TestCase):
    def test_a_reply_over_one_megabyte_becomes_a_plain_error_at_once(self):
        def huge(args, progress):
            return {"notes": [{"pitch": 60, "startS": 1.0, "endS": 2.0, "hand": "right"}] * 25000}

        main.COMMANDS["huge"] = huge
        try:
            replies, raw = run_lines(req(30, "huge") + req(31, "version"))
        finally:
            del main.COMMANDS["huge"]
        self.assertEqual([r["id"] for r in replies], [30, 31])
        self.assertFalse(replies[0]["ok"])
        self.assertEqual(replies[0]["error"], main.TOO_MUCH)
        self.assertTrue(replies[1]["ok"])
        self.assertLess(len(raw), main.MAX_LINE)


class PriorityAndIdleTests(unittest.TestCase):
    def test_posix_priority_is_lowered_with_nice(self):
        from unittest import mock
        with mock.patch.object(sys, "platform", "linux"), mock.patch.object(os, "nice", create=True) as nice:
            main.lower_priority()
        nice.assert_called_once_with(5)

    def test_a_failure_to_lower_priority_is_ignored(self):
        from unittest import mock
        with mock.patch.object(sys, "platform", "linux"), \
                mock.patch.object(os, "nice", create=True, side_effect=OSError("no")):
            main.lower_priority()

    def test_idle_for_two_minutes_stops_the_helper(self):
        self.assertEqual(main.IDLE_SECONDS, 120)
        clock = [1000.0]
        state = main.Activity(lambda: clock[0])
        self.assertFalse(state.idle_for(120))
        clock[0] += 119
        self.assertFalse(state.idle_for(120))
        clock[0] += 2
        self.assertTrue(state.idle_for(120))

    def test_a_busy_helper_is_never_idle(self):
        clock = [0.0]
        state = main.Activity(lambda: clock[0])
        state.begin()
        clock[0] += 10000
        self.assertFalse(state.idle_for(120))
        state.end()
        self.assertFalse(state.idle_for(120))
        clock[0] += 121
        self.assertTrue(state.idle_for(120))

    def test_the_loop_marks_work_as_busy_and_done(self):
        from unittest import mock
        seen = []
        state = main.Activity()
        real_begin, real_end = state.begin, state.end
        state.begin = lambda: (seen.append("begin"), real_begin())
        state.end = lambda: (seen.append("end"), real_end())
        out = io.StringIO()
        main.run(io.StringIO(req(1, "version")), out, activity=state)
        self.assertEqual(seen, ["begin", "end"])


if __name__ == "__main__":
    unittest.main()
