"""Tests for the listening practice tests: their validator, and which audio belongs to them."""
import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from make_audio import NARRATOR, clip_file, clip_sources
from update_index import SKILLS, load_items
from validate_listening_exam import validate_exam

WOMAN, MAN = "af_heart", "bm_george"


def make_questions(count: int, first: int = 0) -> list[dict]:
    return [
        {
            "type": "Detail",
            "question": f"What is said in part {number}?",
            "choices": {key: f"Choice {key} {number}" for key in "ABCD"},
            "correct": "ABCD"[(first + number) % 4],
            "explanation": 'The speaker says "word word".',
        }
        for number in range(count)
    ]


def make_part(kind: str, first: int = 0) -> dict:
    words, count = {"response": (6, 1), "conversation": (30, 2), "announcement": (60, 2), "talk": (150, 4)}[kind]
    text = " ".join(["word"] * words) + "."
    lines = [{"voice": WOMAN, "text": text}]
    if kind == "conversation":
        lines.append({"voice": MAN, "text": text})
    part = {"type": kind, "lines": lines, "questions": make_questions(count, first)}
    if kind == "response":
        part["questions"][0].update(type="Response", question="")
    else:
        part["setting"] = f"Listen to a {kind}."
    return part


def make_exam() -> dict:
    layouts = [["response"] * 8 + ["conversation"] * conversations + ["announcement", "talk"] for conversations in (2, 1)]
    return {
        "id": "listening_001", "title": "Listening Practice Test 1", "minutes": 20, "added": "2026-12-25",
        "modules": [{"parts": [make_part(kind, first) for first, kind in enumerate(layout)]} for layout in layouts],
    }


class ValidatorTest(unittest.TestCase):
    def assert_reported(self, change, text: str) -> None:
        exam = make_exam()
        change(exam["modules"][0]["parts"])
        errors = validate_exam(exam, "listening_001")
        self.assertTrue(any(text in error for error in errors), errors)

    def test_a_complete_test_is_valid(self):
        self.assertEqual(validate_exam(make_exam(), "listening_001"), [])

    def test_mistakes_are_reported(self):
        long_response = {"voice": WOMAN, "text": " ".join(["word"] * 21)}
        for change, text in [
            (lambda parts: parts.pop(), "parts must be"),
            (lambda parts: parts[0]["lines"][0].update(voice="Samantha"), "unknown voice 'Samantha'"),
            (lambda parts: parts[8]["lines"][1].update(voice=WOMAN), "two different voices"),
            (lambda parts: parts[0]["lines"][0].update(voice=NARRATOR), "voice of the narrator"),
            (lambda parts: parts[0].update(lines=[long_response]), "21 words (expected 3-20)"),
            (lambda parts: parts[8]["questions"][0].update(explanation='He says "never said".'), "'never said'"),
            (lambda parts: parts[8].pop("setting"), "missing setting"),
            (lambda parts: parts[0]["questions"][0].update(question="What?"), "must be empty"),
            (lambda parts: parts[8]["questions"][0].pop("correct"), "missing field correct"),
            (lambda parts: parts[8]["lines"][0].pop("text"), "voice and text"),
        ]:
            with self.subTest(text=text):
                self.assert_reported(change, text)


class AudioTest(unittest.TestCase):
    def test_every_part_has_a_clip_named_by_module_and_part(self):
        sources = clip_sources(make_exam())
        self.assertEqual(len(sources), 12 + 11)
        self.assertEqual(sources["1-1"]["setting"], None)
        self.assertEqual(sources["2-9"]["setting"], "Listen to a conversation.")
        self.assertEqual([line["voice"] for line in sources["2-9"]["lines"]], [WOMAN, MAN])

    def test_a_changed_clip_gets_another_file_name(self):
        source = clip_sources(make_exam())["1-9"]
        for name, value in [("text", "Something else."), ("voice", "am_michael")]:
            changed = copy.deepcopy(source)
            changed["lines"][0][name] = value
            self.assertNotEqual(clip_file("1-9", changed), clip_file("1-9", source))
        self.assertEqual(clip_file("1-9", copy.deepcopy(source)), clip_file("1-9", source))


class IndexTest(unittest.TestCase):
    def test_the_exam_index_lists_both_sections(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in ("reading_001", "listening_001", "notes_001"):
                (Path(folder) / f"{name}.json").write_text(json.dumps({"id": name}), encoding="utf-8")
            items = load_items(Path(folder), SKILLS["exam"])
        self.assertEqual({item["id"] for item in items}, {"reading_001", "listening_001"})


class DataTest(unittest.TestCase):
    def test_every_listening_test_is_valid(self):
        for path in sorted((ROOT / "data" / "exam").glob("listening_*.json")):
            with self.subTest(file=path.name):
                self.assertEqual(validate_exam(json.loads(path.read_text(encoding="utf-8")), path.stem), [])


if __name__ == "__main__":
    unittest.main()
