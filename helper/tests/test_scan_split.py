import os
import sys
import unittest

HELPER = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, HELPER)

from commands import scan, scan_notes  # noqa: E402


class SplitTests(unittest.TestCase):
    def test_the_notes_part_lives_in_scan_notes_and_scan_uses_it(self):
        self.assertIs(scan.extract_notes, scan_notes.extract_notes)
        self.assertIs(scan.KeyLook, scan_notes.KeyLook)
        self.assertIs(scan.Strip, scan_notes.Strip)
        self.assertIs(scan.row_to_seconds, scan_notes.row_to_seconds)

    def test_scan_notes_is_not_a_command(self):
        self.assertFalse(hasattr(scan_notes, "NAME"))

    def test_fields_are_typed_and_the_gap_field_is_gap_low(self):
        self.assertIn("gap_low", scan_notes.KeyLook._fields)
        self.assertNotIn("low", scan_notes.KeyLook._fields)
        for cls in (scan_notes.KeyLook, scan_notes.Strip):
            for name, kind in cls.__annotations__.items():
                self.assertIsNot(kind, __import__("typing").Any, name)
