"""The probe command: size, speed and length of a video file."""
import math
import os

NAME = "probe"


class UserError(Exception):
    """An error whose text is a plain sentence meant for Bar."""


def check_path(value):
    if not isinstance(value, str) or not value:
        raise UserError("That video file could not be found.")
    if not os.path.isfile(value):
        raise UserError("That video file could not be found.")
    return value


def open_video(path):
    import cv2

    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        cap.release()
        raise UserError("That file could not be read as a video.")
    return cap


def read_info(cap):
    import cv2

    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    fps = float(cap.get(cv2.CAP_PROP_FPS))
    count = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    if width <= 0 or height <= 0 or not math.isfinite(fps) or fps <= 0 or count <= 0:
        raise UserError("That file could not be read as a video.")
    return {
        "width": width,
        "height": height,
        "fps": fps,
        "frameCount": count,
        "durationS": count / fps,
    }


def run(args, progress):
    path = check_path(args.get("path"))
    cap = open_video(path)
    try:
        return read_info(cap)
    finally:
        cap.release()
