"""The frame command: save one still picture from a video as a JPEG."""
import math
import os

from commands.probe import UserError, check_path, open_video, read_info

NAME = "frame"
MAX_WIDTH = 1280


def run(args, progress):
    import cv2

    path = check_path(args.get("path"))
    time_s = args.get("timeS")
    out = args.get("out")
    if isinstance(time_s, bool) or not isinstance(time_s, (int, float)) \
            or not math.isfinite(time_s) or time_s < 0:
        raise UserError("That time is not inside the video. Move the slider and try again.")
    if not isinstance(out, str) or not out.lower().endswith(".jpg"):
        raise UserError("The picture could not be read. Try another time in the video.")

    cap = open_video(path)
    try:
        info = read_info(cap)
        index = int(round(time_s * info["fps"]))
        if index >= info["frameCount"]:
            raise UserError("That time is not inside the video. Move the slider and try again.")
        cap.set(cv2.CAP_PROP_POS_FRAMES, index)
        ok, image = cap.read()
        if not ok or image is None:
            raise UserError("That time is not inside the video. Move the slider and try again.")
    finally:
        cap.release()

    height, width = image.shape[:2]
    scale = 1
    if width > MAX_WIDTH:
        scale = MAX_WIDTH / width
        width = MAX_WIDTH
        height = max(1, int(round(height * scale)))
        image = cv2.resize(image, (width, height), interpolation=cv2.INTER_AREA)

    folder = os.path.dirname(out)
    if folder:
        os.makedirs(folder, exist_ok=True)
    if not cv2.imwrite(out, image, [cv2.IMWRITE_JPEG_QUALITY, 90]):
        raise UserError("The picture could not be saved. Check that the disk has room, then try again.")
    return {"width": width, "height": height, "scale": scale}
