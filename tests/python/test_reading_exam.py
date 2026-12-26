"""Tests for the reading practice tests and their validator, run against the real files in data/."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from validate_exam import validate_exam

EXAM_DIR = ROOT / "data" / "exam"


def load(name: str) -> dict:
    return json.loads((EXAM_DIR / f"{name}.json").read_text(encoding="utf-8"))


class ValidatorTest(unittest.TestCase):
    def assert_reported(self, errors: list[str], text: str) -> None:
        self.assertTrue(any(text in error for error in errors), errors)

    def test_quotation_missing_from_the_text_is_reported(self):
        # Happened once: the text was corrected, the quotation was not.
        for quoted in ('"This was never there."', "\u201cThis was never there.\u201d"):
            data = load("reading_001")
            data["modules"][0]["parts"][1]["questions"][0]["explanation"] = f"The text says {quoted}"
            self.assert_reported(validate_exam(data, "reading_001"), "does not appear in the text")

    def test_id_that_does_not_match_the_file_name_is_reported(self):
        self.assert_reported(validate_exam(load("reading_001"), "reading_999"), "does not match filename")

    def test_broken_gaps_are_reported(self):
        for right, wrong, message in [
            ("sm[all]", "smal[l]", "must be sm[all]"),
            ("obj[ects]", "obj[ect]s", "not part of a gap"),
            ("sm[all] beads", "small be[ads]", "every second word"),
        ]:
            with self.subTest(wrong=wrong):
                data = load("reading_001")
                words = data["modules"][0]["parts"][0]
                self.assertIn(right, words["text"])
                words["text"] = words["text"].replace(right, wrong)
                self.assert_reported(validate_exam(data, "reading_001"), message)

    def test_a_missing_module_and_a_wrong_time_are_reported(self):
        data = load("reading_001")
        data["minutes"] = 12
        self.assert_reported(validate_exam(data, "reading_001"), "sum of the modules, 24")
        data["modules"].pop()
        self.assert_reported(validate_exam(data, "reading_001"), "expected 2 modules, got 1")


class DataTest(unittest.TestCase):
    def test_every_reading_test_is_valid(self):
        paths = sorted(EXAM_DIR.glob("reading_*.json"))
        self.assertTrue(paths)
        for path in paths:
            with self.subTest(file=path.name):
                self.assertEqual(validate_exam(load(path.stem), path.stem), [])


if __name__ == "__main__":
    unittest.main()
