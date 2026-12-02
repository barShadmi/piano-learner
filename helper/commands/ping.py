"""The ping command: proves Python, OpenCV and numpy all load."""
import platform

NAME = "ping"


def run(args, progress):
    import cv2
    import numpy

    return {
        "pong": True,
        "python": platform.python_version(),
        "cv2": cv2.__version__,
        "numpy": numpy.__version__,
    }
