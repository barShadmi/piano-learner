import os
import re
import sys
import unittest

HELPER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HELPER)

import cancel  # noqa: E402


class SharedStopTextTests(unittest.TestCase):
    def test_stop_sentence_matches_the_shared_video_file(self):
        # Python cannot import src/shared, so the sentence is copied here. This keeps the copy honest.
        path = os.path.join(os.path.dirname(HELPER), "src", "shared", "video.ts")
        with open(path, encoding="utf-8") as f:
            found = re.findall(r"^export const VIDEO_STOPPED = '([^']*)'", f.read(), re.MULTILINE)
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0], cancel.CANCELLED)


if __name__ == "__main__":
    unittest.main()
