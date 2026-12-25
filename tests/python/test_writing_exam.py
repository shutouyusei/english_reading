"""Tests for the validator of the writing practice tests."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from validate_writing_exam import validate_exam


def words(count: int) -> str:
    return " ".join(["word"] * count)


def make_exam() -> dict:
    sentence = {"prompt": "How was it?", "reply": "It [was] [much] [better] [than] [before].", "extra": ["most"]}
    email = {"situation": words(40), "instruction": "Write an email.", "points": ["a", "b", "c"], "to": "x", "subject": "y"}
    post = {"name": "Hana", "text": words(50)}
    discussion = {"course": "business", "professor": {"name": "Dr. A", "text": words(70) + "?"}, "students": [post, dict(post)]}
    return {
        "id": "writing_001", "title": "Writing Practice Test 1", "minutes": 23, "added": "2026-12-25",
        "modules": [
            {"minutes": 6, "parts": [{"type": "sentence", **sentence} for _ in range(10)]},
            {"minutes": 7, "parts": [{"type": "email", **email}]},
            {"minutes": 10, "parts": [{"type": "discussion", **discussion}]},
        ],
    }


class ValidatorTest(unittest.TestCase):
    def test_a_complete_test_is_valid(self):
        self.assertEqual(validate_exam(make_exam(), "writing_001"), [])

    def test_mistakes_are_reported(self):
        for module, change, text in [
            (0, {"reply": "It [was] [much] [better] [than] [before]"}, "must end with"),
            (0, {"reply": "It [was] [much] [better] [than] before]."}, "does not belong to a blank"),
            (0, {"reply": "It [was] [better] [than] [before]."}, "4 blanks (expected 5-7)"),
            (0, {"extra": ["Better"]}, "must all be different"),
            (0, {"extra": ["a", "b"]}, "at most 1"),
            (0, {"reply": "[a] [b] [c] [d] [e].", "extra": []}, "alphabetical order"),
            (0, {"reply": "It [a] [b] [d] [e] [f].", "extra": ["c"]}, "alphabetical order"),
            (1, {"points": ["a", "b"]}, "points must be 3"),
            (1, {"situation": words(10)}, "situation has 10 words"),
            (1, {"to": " "}, "to must be"),
            (2, {"students": []}, "expected 2 students"),
            (2, {"professor": {"name": "Dr. A", "text": words(70)}}, "must ask a question"),
            (2, {"professor": {"name": "Dr. A"}}, "needs a name and a text"),
        ]:
            with self.subTest(text=text):
                exam = make_exam()
                exam["modules"][module]["parts"][0].update(change)
                errors = validate_exam(exam, "writing_001")
                self.assertTrue(any(text in error for error in errors), errors)

    def test_an_id_the_app_cannot_open_is_reported(self):
        exam = {**make_exam(), "id": "writing_abc"}
        self.assertIn("id must look like writing_001, got 'writing_abc'", validate_exam(exam, "writing_abc"))

    def test_a_missing_sentence_and_a_wrong_time_are_reported(self):
        exam = make_exam()
        exam["modules"][0]["parts"].pop()
        exam["modules"][1]["minutes"] = 8
        errors = "\n".join(validate_exam(exam, "writing_001"))
        self.assertIn("10 x sentence", errors)
        self.assertIn("minutes must be 7, got 8", errors)


class DataTest(unittest.TestCase):
    def test_every_writing_test_is_valid(self):
        paths = sorted((ROOT / "data" / "exam").glob("writing_*.json"))
        self.assertTrue(paths)
        for path in paths:
            with self.subTest(file=path.name):
                self.assertEqual(validate_exam(json.loads(path.read_text(encoding="utf-8")), path.stem), [])


if __name__ == "__main__":
    unittest.main()
