"""The download command: fetch a YouTube video with yt-dlp (no shell, no ffmpeg)."""
import os
import re
from urllib.parse import urlsplit

from commands.probe import UserError

NAME = "download"

HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}
FORMAT = "best[height<=720][ext=mp4]/best[height<=720]/best"
MAX_BYTES = 800 * 1024 * 1024
NOT_YOUTUBE = "That link is not a YouTube video."
FAILED = "The video could not be downloaded. Check your internet connection."
ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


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
    return url.strip()


def run(args, progress):
    url = check_url(args.get("url"))
    out_dir = args.get("outDir")
    if not isinstance(out_dir, str) or not out_dir:
        raise UserError("The app has no folder to save the video in.")
    try:
        os.makedirs(out_dir, exist_ok=True)
    except OSError:
        raise UserError("The folder for the video could not be created.")

    ytdlp = _load_ytdlp()

    def hook(d):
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
            size = info.get("filesize") or info.get("filesize_approx")
            if isinstance(size, (int, float)) and size > MAX_BYTES:
                raise UserError("That video is too big. The limit is 800 MB.")
            info = ydl.extract_info(url, download=True)
            _check_info(info)
    except UserError:
        raise
    except Exception:
        raise UserError(FAILED)

    path = _find_file(out_dir, info["id"])
    if path is None:
        raise UserError(FAILED)
    title = info.get("title")
    return {
        "path": path,
        "id": info["id"],
        "title": title if isinstance(title, str) else "",
    }


def _check_info(info):
    if not isinstance(info, dict) or info.get("_type") == "playlist" or "entries" in info:
        raise UserError(NOT_YOUTUBE)
    vid = info.get("id")
    if not isinstance(vid, str) or not ID_RE.match(vid):
        raise UserError(NOT_YOUTUBE)


def _find_file(out_dir, vid):
    for name in sorted(os.listdir(out_dir)):
        base, ext = os.path.splitext(name)
        if base == vid and ext not in (".part", ".ytdl"):
            return os.path.join(out_dir, name)
    return None
