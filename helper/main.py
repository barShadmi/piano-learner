"""PianoLearner helper: reads JSON lines on stdin, answers JSON lines on stdout.

Request:  {"id": 1, "cmd": "ping", "args": {}}
Reply:    {"id": 1, "ok": true, "result": {...}} or {"id": 1, "ok": false, "error": "..."}
Progress: {"id": 1, "progress": 0.5, "note": "text"}
stdout carries only these lines; anything else printed goes to stderr.
"""
import json
import os
import sys
import traceback

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from commands import ping  # noqa: E402

MAX_LINE = 1024 * 1024


def _version(args, progress):
    return {"helper": 1}


COMMANDS = {
    "ping": ping.run,
    "version": _version,
}


def _send(out, obj):
    out.write(json.dumps(obj, separators=(",", ":")) + "\n")
    out.flush()


def _fail(out, req_id, message):
    _send(out, {"id": req_id, "ok": False, "error": message})


def _read_line(stdin):
    """Return (line, too_long). A too-long line is drained and discarded."""
    line = stdin.readline(MAX_LINE + 1)
    if len(line) > MAX_LINE and not line.endswith("\n"):
        while True:
            rest = stdin.readline(MAX_LINE)
            if rest == "" or rest.endswith("\n"):
                break
        return "", True
    return line, False


def run(stdin, out, guard_stdout=False):
    """Serve requests until quit or end of input."""
    real_stdout = sys.stdout
    if guard_stdout:
        sys.stdout = sys.stderr
    try:
        while True:
            line, too_long = _read_line(stdin)
            if too_long:
                _fail(out, None, "That request line is too long.")
                continue
            if line == "":
                return
            if not line.strip():
                continue
            try:
                request = json.loads(line)
            except ValueError:
                _fail(out, None, "That request was not valid JSON.")
                continue
            if not isinstance(request, dict):
                _fail(out, None, "A request must be a JSON object.")
                continue
            req_id = request.get("id")
            cmd = request.get("cmd")
            args = request.get("args")
            if not isinstance(args, dict):
                args = {}
            if cmd == "quit":
                _send(out, {"id": req_id, "ok": True, "result": {}})
                return
            handler = COMMANDS.get(cmd) if isinstance(cmd, str) else None
            if handler is None:
                _fail(out, req_id, "Unknown command.")
                continue

            def progress(value, note="", _id=req_id):
                _send(out, {"id": _id, "progress": value, "note": note})

            try:
                result = handler(args, progress)
                _send(out, {"id": req_id, "ok": True, "result": result})
            except Exception:
                traceback.print_exc(file=sys.stderr)
                _fail(out, req_id, "That command failed.")
    finally:
        sys.stdout = real_stdout


def main():
    if hasattr(sys.stdin, "reconfigure"):
        sys.stdin.reconfigure(encoding="utf-8", errors="replace")
    out = sys.stdout
    if hasattr(out, "reconfigure"):
        out.reconfigure(encoding="utf-8")
    run(sys.stdin, out, guard_stdout=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
