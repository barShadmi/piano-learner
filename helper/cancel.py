"""Stopping a long job: the app closes the helper's input when Bar presses stop."""
import os
import stat
import sys

CANCELLED = "Reading stopped. Press Try again to start over."
DOWNLOAD_STOPPED = "Download stopped."


def _stdin_closed(fd):
    """True when the pipe on fd has been closed by the other end and is empty.

    Nothing is read, so requests waiting on the pipe are left alone. Anything
    that is not a pipe or socket (a terminal, a file, /dev/null) never counts.
    """
    try:
        mode = os.fstat(fd).st_mode
        if not (stat.S_ISFIFO(mode) or stat.S_ISSOCK(mode)):
            return False
        if sys.platform == "win32":
            import ctypes
            import msvcrt
            from ctypes import wintypes

            handle = msvcrt.get_osfhandle(fd)
            available = wintypes.DWORD(0)
            ok = ctypes.windll.kernel32.PeekNamedPipe(
                wintypes.HANDLE(handle), None, 0, None, ctypes.byref(available), None)
            return not ok
        import fcntl
        import select
        import struct
        import termios

        readable, _, _ = select.select([fd], [], [], 0)
        if not readable:
            return False
        waiting = struct.unpack("i", fcntl.ioctl(fd, termios.FIONREAD, b"\0\0\0\0"))[0]
        return waiting == 0
    except Exception:
        return False


def stdin_closed(fd=0):
    return _stdin_closed(fd)
