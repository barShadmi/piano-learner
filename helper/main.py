"""PianoLearner helper: reads JSON lines on stdin, answers JSON lines on stdout.

Request:  {"id": 1, "cmd": "ping", "args": {}}
Reply:    {"id": 1, "ok": true, "result": {...}} or {"id": 1, "ok": false, "error": "..."}
Progress: {"id": 1, "progress": 0.5, "note": "text"}
stdout carries only these lines; anything else printed goes to stderr.
"""
import json
import os
import sys
import threading
import time
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import importlib  # noqa: E402
import pkgutil  # noqa: E402

import commands  # noqa: E402

MAX_LINE = 1024 * 1024
IDLE_SECONDS = 120  # the helper stops by itself after this long without work

LINE_TOO_LONG = "That message was too long to read. Please try again."
UNREADABLE = "That message could not be read. Please try again."
UNKNOWN = "That action is not known. Please restart the app and try again."
FAILED = "Something went wrong while reading the video. Please try again."
TOO_MUCH = "The result was too big to send. Please try a shorter video and try again."


class Activity:
    """When the helper last did something, and whether it is working now."""

    def __init__(self, clock=time.monotonic):
        self._clock = clock
        self._busy = False
        self._last = clock()

    def begin(self):
        self._busy = True

    def end(self):
        self._busy = False
        self._last = self._clock()

    def touch(self):
        self._last = self._clock()

    def idle_for(self, seconds):
        return not self._busy and self._clock() - self._last >= seconds


def lower_priority():
    """Run below normal priority so the audio engine and the screens are never starved."""
    try:
        if sys.platform == "win32":
            import ctypes

            below_normal = 0x00004000
            kernel32 = ctypes.windll.kernel32
            kernel32.SetPriorityClass(kernel32.GetCurrentProcess(), below_normal)
        else:
            os.nice(5)
    except Exception:
        pass


def _watch_idle(activity, out, seconds=IDLE_SECONDS, poll=5.0):
    def watch():
        while True:
            time.sleep(poll)
            if activity.idle_for(seconds):
                try:
                    out.flush()
                finally:
                    os._exit(0)

    thread = threading.Thread(target=watch, name="idle", daemon=True)
    thread.start()
    return thread


def _version(args, progress):
    return {"helper": 1}


COMMANDS = {
    "version": _version,
}


def _load_commands():
    """Every module in commands/ that has NAME and run(args, progress) is a command."""
    for info in pkgutil.iter_modules(commands.__path__):
        if info.name.startswith("_"):
            continue
        module = importlib.import_module("commands." + info.name)
        name = getattr(module, "NAME", None)
        run = getattr(module, "run", None)
        if isinstance(name, str) and callable(run):
            COMMANDS[name] = run


_load_commands()


def _send(out, obj):
    out.write(json.dumps(obj, separators=(",", ":")) + "\n")
    out.flush()


def _fail(out, req_id, message):
    _send(out, {"id": req_id, "ok": False, "error": message})


def _read_line(stdin):
    """Return (text, too_long). A too-long line is drained and discarded.

    On a binary stream the limit counts bytes. A text stream (used by tests)
    is counted in encoded bytes too.
    """
    line = stdin.readline(MAX_LINE + 1)
    binary = isinstance(line, bytes)
    nl = b"\n" if binary else "\n"
    size = len(line) if binary else len(line.encode("utf-8", errors="replace"))
    if size > MAX_LINE or (len(line) > MAX_LINE and not line.endswith(nl)):
        while not line.endswith(nl):
            line = stdin.readline(MAX_LINE)
            if len(line) == 0:
                break
        return "", True
    if binary:
        line = line.decode("utf-8", errors="replace")
    return line, False


def _clean_id(value):
    """Only a real integer id is echoed back; anything else becomes null."""
    if isinstance(value, int) and not isinstance(value, bool):
        return value
    return None


def protect_stdout():
    """Keep the real stdout for protocol lines; send fd 1 to stderr.

    Native code that writes to file descriptor 1 then lands on stderr.
    Returns a text stream on the saved descriptor.
    """
    saved = os.dup(1)
    os.dup2(2, 1)
    return open(saved, "w", encoding="utf-8", newline="\n", closefd=True)


def run(stdin, out, guard_stdout=False, activity=None):
    """Serve requests until quit or end of input."""
    activity = activity or Activity()
    real_stdout = sys.stdout
    if guard_stdout:
        sys.stdout = sys.stderr
    try:
        while True:
            line, too_long = _read_line(stdin)
            if too_long:
                _fail(out, None, LINE_TOO_LONG)
                continue
            if line == "":
                return
            if not line.strip():
                continue
            try:
                request = json.loads(line)
            except Exception:
                _fail(out, None, UNREADABLE)
                continue
            if not isinstance(request, dict):
                _fail(out, None, UNREADABLE)
                continue
            req_id = _clean_id(request.get("id"))
            cmd = request.get("cmd")
            args = request.get("args")
            if not isinstance(args, dict):
                args = {}
            if cmd == "quit":
                _send(out, {"id": req_id, "ok": True, "result": {}})
                return
            handler = COMMANDS.get(cmd) if isinstance(cmd, str) else None
            if handler is None:
                _fail(out, req_id, UNKNOWN)
                continue

            def progress(value, note="", _id=req_id):
                _send(out, {"id": _id, "progress": value, "note": note})

            activity.begin()
            try:
                result = handler(args, progress)
                line = json.dumps({"id": req_id, "ok": True, "result": result}, separators=(",", ":"))
                if len(line.encode("utf-8")) + 1 > MAX_LINE:
                    _fail(out, req_id, TOO_MUCH)
                else:
                    out.write(line + "\n")
                    out.flush()
            except Exception as error:
                # A UserError carries a plain sentence for Bar; anything else stays generic (the details go to stderr).
                if type(error).__name__ == "UserError" and isinstance(str(error), str) and 0 < len(str(error)) < 300:
                    _fail(out, req_id, str(error))
                else:
                    traceback.print_exc(file=sys.stderr)
                    _fail(out, req_id, FAILED)
            finally:
                activity.end()
    finally:
        sys.stdout = real_stdout


def main():
    stdin = getattr(sys.stdin, "buffer", sys.stdin)
    out = protect_stdout()
    lower_priority()
    activity = Activity()
    _watch_idle(activity, out)
    try:
        run(stdin, out, guard_stdout=True, activity=activity)
    finally:
        try:
            out.flush()
        except Exception:
            pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
