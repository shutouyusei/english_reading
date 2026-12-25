"""Tests for the validator of the speaking practice tests."""
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from make_audio import NARRATOR, clip_sources
from validate_speaking_exam import validate_exam, validate_picture, validate_with_picture


def words(count: int) -> str:
    return " ".join(["word"] * count)


def make_module(kind: str, lengths: list[int]) -> dict:
    parts = [{"type": kind, "lines": [{"voice": "am_michael", "text": words(length)}]} for length in lengths]
    parts[0]["setting"] = words(20)
    if kind == "repeat":
        for part in parts:
            part["spots"] = ["gate"]
    return {"parts": parts}


def make_exam() -> dict:
    return {
        "id": "speaking_001", "title": "Speaking Practice Test 1", "minutes": 8, "added": "2026-12-25",
        "modules": [make_module("repeat", [5, 6, 7, 9, 11, 12, 14]), make_module("interview", [30, 30, 30, 40])],
    }


class ValidatorTest(unittest.TestCase):
    def test_a_complete_test_is_valid(self):
        self.assertEqual(validate_exam(make_exam(), "speaking_001"), [])

    def test_mistakes_are_reported(self):
        def line(module: int, part: int):
            return lambda exam: exam["modules"][module]["parts"][part]["lines"][0]

        for change, text in [
            (lambda exam: exam["modules"][0]["parts"].pop(), "7 x repeat"),
            (lambda exam: exam["modules"].pop(), "expected 2 modules"),
            (lambda exam: exam.update(minutes=16), "minutes must be 8"),
            (lambda exam: exam["modules"][0]["parts"][0].pop("setting"), "missing setting"),
            (lambda exam: exam["modules"][0]["parts"][1].update(setting=words(20)), "only the first part"),
            (lambda exam: exam["modules"][1]["parts"][1].update(lines=[]), "expected 1 line"),
            (lambda exam: exam["modules"][0]["parts"][1].update(spots=[]), "spots must name"),
            (lambda exam: line(0, 3)(exam).update(text=words(4)), "must get longer"),
            (lambda exam: line(0, 6)(exam).update(text=words(12)), "the last at least 14"),
            (lambda exam: line(0, 2)(exam).update(text=words(6) + " 25"), "digits and symbols"),
            (lambda exam: line(1, 3)(exam).update(text=words(66)), "66 words (expected 20-65)"),
            (lambda exam: line(1, 3)(exam).update(voice="bf_emma"), "one voice"),
            (lambda exam: line(1, 3)(exam).update(voice=NARRATOR), "voice of the narrator"),
        ]:
            with self.subTest(text=text):
                exam = make_exam()
                change(exam)
                errors = validate_exam(exam, "speaking_001")
                self.assertTrue(any(text in error for error in errors), errors)

    def test_every_question_has_its_own_clip_and_the_first_has_the_introduction(self):
        sources = clip_sources(make_exam())
        self.assertEqual(len(sources), 11)
        self.assertEqual([key for key, source in sources.items() if source["setting"]], ["1-1", "2-1"])


class PictureTest(unittest.TestCase):
    def test_a_picture_has_only_shapes_and_every_spot(self):
        gate = '<g data-spot="gate"><path d="M0 0" fill="#ccc" data-color="#a00"/></g>'
        picture = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9">{}</svg>'
        self.assertEqual(validate_picture(make_exam(), picture.format(gate)), [])
        for content, text in [
            ("", "there is no 'gate'"),
            (gate.replace("data-color", "data-colour"), "no data-color"),
            (gate + "<script/>", "<script> is not allowed"),
            (gate + "<text>rose</text>", "<text> is not allowed"),
            (gate.replace("<path", '<path onclick="x()"'), "attribute onclick"),
            ("<g>", "picture: "),
        ]:
            with self.subTest(text=text):
                errors = validate_picture(make_exam(), picture.format(content))
                self.assertTrue(any(text in error for error in errors), errors)


class DataTest(unittest.TestCase):
    def test_every_speaking_test_is_valid(self):
        paths = sorted((ROOT / "data" / "exam").glob("speaking_*.json"))
        self.assertTrue(paths)
        for path in paths:
            with self.subTest(file=path.name):
                self.assertEqual(validate_with_picture(json.loads(path.read_text(encoding="utf-8")), path.stem), [])


if __name__ == "__main__":
    unittest.main()
