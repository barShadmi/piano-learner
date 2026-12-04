"""The download command: fetch a YouTube video with yt-dlp (no shell, no ffmpeg)."""
import errno
import os
import re
import time
from urllib.parse import parse_qs, urlsplit

import cancel
from commands.probe import UserError

NAME = "download"

HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}
# Video only (the app reads pixels, not sound), up to full HD, in a format OpenCV can open.
FORMAT = "bestvideo[height<=1080][vcodec^=avc1][ext=mp4]/best[height<=720][ext=mp4]/best"
MAX_BYTES = 800 * 1024 * 1024
CANCEL_CHECK_SECONDS = 0.25

NOT_YOUTUBE = "That link is not a YouTube video. Copy the link from a video page and try again."
PLAYLIST = "That link is a playlist. Open one video and copy its link."
LIVE = "That video is a live stream, so it cannot be read yet. Use the link to a finished video and try again."
TOO_BIG = "That video is too big (the limit is 800 MB). Choose a shorter video and try again."
NO_FOLDER = "The app has no place to save the video. Close PianoLearner and open it again, then try again."
FOLDER_FAILED = "The app could not make a folder for the video. Check that your disk has room, then try again."
NETWORK = "The video could not be downloaded. Check your internet connection and try again."
PRIVATE = "That video is private or needs a sign-in, so the app cannot get it. Choose a video that anyone can watch and try again."
UNAVAILABLE = "That video is not available any more. Check the link or choose another video, then try again."
CHANGED = "YouTube would not give the app this video. Try again later or choose another video."
NOT_SAVED = "The video could not be saved. Try again, or choose a shorter video."
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
LIVE_STATUSES = {"is_live", "is_upcoming", "post_live"}

# Errors of writing the file (disk full, no permission, read-only disk), not of the network.
_FILE_ERRNOS = {errno.ENOSPC, errno.EDQUOT, errno.EACCES, errno.EPERM, errno.EROFS, errno.EIO, errno.EFBIG,
                errno.ENAMETOOLONG, errno.EMFILE, errno.ENFILE}
_PRIVATE_WORDS = ("private video", "sign in", "log in", "login", "members-only", "members only",
                  "age-restricted", "confirm your age")
_GONE_WORDS = ("unavailable", "has been removed", "been terminated", "does not exist", "not available",
               "deleted", "copyright")
_NETWORK_WORDS = ("getaddrinfo", "timed out", "timeout", "connection", "network", "urlopen", "resolution",
                  "temporary failure", "unreachable", "ssl")


class _Stopped(Exception):
    pass


def _causes(error):
    """The error and everything it was raised from or while handling."""
    seen = []
    pending = [error]
    while pending and len(seen) < 10:
        e = pending.pop()
        if not isinstance(e, BaseException) or any(e is x for x in seen):
            continue
        seen.append(e)
        pending += [e.__cause__, e.__context__]
        info = getattr(e, "exc_info", None)
        if isinstance(info, tuple) and len(info) > 1:
            pending.append(info[1])
    return seen


def _is_connection_failure(error):
    """True for a connection that failed (no internet, DNS, proxy, timeout, unreachable)."""
    for e in _causes(error):
        if isinstance(getattr(e, "code", None), int):
            continue  # YouTube answered with a refusal (HTTP 403 and the like)
        if isinstance(e, (OSError, TimeoutError)) and not isinstance(
                e, (FileNotFoundError, PermissionError, IsADirectoryError, NotADirectoryError)):
            return True
        names = [c.__name__.lower() for c in type(e).__mro__]
        if any(w in n for n in names for w in ("transporterror", "proxyerror", "timeout", "connectionerror",
                                                "urlerror")):
            return True
    return False


def _is_file_failure(error):
    """True for a file problem: the disk is full, or the file or folder may not be written."""
    return any(isinstance(e, (PermissionError, IsADirectoryError, NotADirectoryError))
               or (isinstance(e, OSError) and e.errno in _FILE_ERRNOS) for e in _causes(error))


def _explain(error):
    """A plain sentence for a yt-dlp failure."""
    text = str(error).lower()
    if _is_file_failure(error):
        return NOT_SAVED
    if _is_connection_failure(error):
        return NETWORK
    if "no suitable extractor" in text:
        return NOT_YOUTUBE
    if "not a bot" in text:
        return CHANGED
    if any(w in text for w in _PRIVATE_WORDS):
        return PRIVATE
    if any(w in text for w in _GONE_WORDS):
        return UNAVAILABLE
    if any(w in text for w in _NETWORK_WORDS):
        return NETWORK
    return CHANGED


def _load_ytdlp():
    import yt_dlp

    return yt_dlp


def check_url(url):
    """Only plain https links to YouTube hosts pass."""
    if not isinstance(url, str) or not url or len(url) > 2048:
        raise UserError(NOT_YOUTUBE)
    try:
        parts = urlsplit(url.strip())
        host = parts.hostname
        has_login = parts.username is not None or parts.password is not None
        port = parts.port
    except ValueError:
        raise UserError(NOT_YOUTUBE)
    if parts.scheme != "https" or has_login or port not in (None, 443) or host not in HOSTS:
        raise UserError(NOT_YOUTUBE)
    path = parts.path
    vid = None
    if host == "youtu.be":
        vid = path.strip("/").split("/")[0]
    elif path.startswith("/shorts/"):
        vid = path[len("/shorts/"):].split("/")[0]
    elif path == "/watch":
        values = parse_qs(parts.query).get("v")
        vid = values[0] if values else None
    elif path.rstrip("/") == "/playlist":
        raise UserError(PLAYLIST)
    if not vid or not ID_RE.match(vid):
        raise UserError(NOT_YOUTUBE)
    return "https://www.youtube.com/watch?v=" + vid


def run(args, progress):
    url = check_url(args.get("url"))
    out_dir = args.get("outDir")
    if not isinstance(out_dir, str) or not out_dir:
        raise UserError(NO_FOLDER)
    try:
        os.makedirs(out_dir, exist_ok=True)
    except OSError:
        raise UserError(FOLDER_FAILED)

    ytdlp = _load_ytdlp()
    seen = {"id": None, "stopped": False, "checked": 0.0}

    def hook(d):
        now = time.monotonic()
        if now - seen["checked"] >= CANCEL_CHECK_SECONDS:
            seen["checked"] = now
            if cancel.stdin_closed():
                seen["stopped"] = True
        if seen["stopped"]:
            raise _Stopped()
        if d.get("status") == "finished":
            progress(1.0, "Download finished")
            return
        total = d.get("total_bytes") or d.get("total_bytes_estimate")
        done = d.get("downloaded_bytes")
        if total and done is not None:
            progress(max(0.0, min(1.0, done / total)), "Downloading")

    opts = {
        "format": FORMAT,
        "noplaylist": True,
        "allowed_extractors": ["youtube"],
        "max_filesize": MAX_BYTES,
        "outtmpl": "%(id)s.%(ext)s",
        "paths": {"home": out_dir},
        "quiet": True,
        "no_warnings": True,
        "noprogress": True,
        "progress_hooks": [hook],
    }

    try:
        with ytdlp.YoutubeDL(opts) as ydl:
            info = ydl.extract_info(url, download=False)
            _check_info(info)
            seen["id"] = info["id"]
            if info.get("is_live") or info.get("live_status") in LIVE_STATUSES:
                raise UserError(LIVE)
            size = info.get("filesize") or info.get("filesize_approx")
            if isinstance(size, (int, float)) and size > MAX_BYTES:
                raise UserError(TOO_BIG)
            if cancel.stdin_closed():
                raise _Stopped()
            info = ydl.extract_info(url, download=True)
            _check_info(info)
    except UserError:
        _clean_up(out_dir, seen["id"])
        raise
    except Exception as error:
        _clean_up(out_dir, seen["id"])
        if seen["stopped"] or isinstance(error, _Stopped):
            raise UserError(cancel.DOWNLOAD_STOPPED)
        raise UserError(_explain(error))

    path = _find_file(out_dir, info["id"])
    if path is None:
        raise UserError(NOT_SAVED)
    title = info.get("title")
    return {
        "path": path,
        "id": info["id"],
        "title": title if isinstance(title, str) else "",
    }


def _clean_up(out_dir, vid):
    """Remove half-downloaded files of this video (never anything else)."""
    if not isinstance(vid, str) or not ID_RE.match(vid):
        return
    try:
        names = os.listdir(out_dir)
    except OSError:
        return
    for name in names:
        if name.startswith(vid + ".") and (".part" in name or name.endswith(".ytdl")):
            try:
                os.remove(os.path.join(out_dir, name))
            except OSError:
                pass


def _check_info(info):
    if not isinstance(info, dict):
        raise UserError(NOT_YOUTUBE)
    if info.get("_type") == "playlist" or "entries" in info:
        raise UserError(PLAYLIST)
    vid = info.get("id")
    if not isinstance(vid, str) or not ID_RE.match(vid):
        raise UserError(NOT_YOUTUBE)


def _find_file(out_dir, vid):
    for name in sorted(os.listdir(out_dir)):
        base, ext = os.path.splitext(name)
        if base == vid and ext not in (".part", ".ytdl"):
            return os.path.join(out_dir, name)
    return None
