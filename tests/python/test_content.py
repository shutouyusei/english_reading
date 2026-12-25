"""Tests for the scripts that check problems, run against the real files in data/."""
import copy
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

import validate_exam
import validate_listening
import validate_passage
import validate_writing
from extract_hard_words import extract_hard_words
from update_index import DATA_DIR, SKILLS, build_index, load_items


def load(relative_path: str) -> dict:
    return json.loads((DATA_DIR / relative_path).read_text(encoding="utf-8"))


class DataTest(unittest.TestCase):
    def test_every_problem_is_valid(self):
        checks = {
            "reading": lambda path, data: validate_passage.validate(data),
            "listening": lambda path, data: validate_listening.validate(data),
            "writing": lambda path, data: validate_writing.validate_prompt(data, path.stem),
            "exam": lambda path, data: validate_exam.validate_exam(data, path.stem),
        }
        for name, check in checks.items():
            paths = sorted((DATA_DIR / name).glob(f"{SKILLS[name].file_prefix}_*.json"))
            self.assertTrue(paths, name)
            for path in paths:
                with self.subTest(file=path.name):
                    self.assertEqual(check(path, json.loads(path.read_text(encoding="utf-8"))), [])

    def test_every_index_is_up_to_date(self):
        for name, skill in SKILLS.items():
            with self.subTest(skill=name):
                self.assertEqual(load(f"{name}/index.json"), build_index(skill, load_items(DATA_DIR / name, skill)))


class ValidatorTest(unittest.TestCase):
    def assert_reported(self, errors: list[str], text: str) -> None:
        self.assertTrue(any(text in error for error in errors), errors)

    def test_quotation_missing_from_the_script_is_reported(self):
        # Happened in listening_002: the script was corrected, the quotation was not.
        for quoted in ('"I will go down there now."', "\u201cI will go down there now.\u201d"):
            data = load("listening/listening_001.json")
            data["questions"][0]["explanation"] = f"At the end the speaker says {quoted}"
            self.assert_reported(validate_listening.validate(data), "does not appear in the script")

    def test_unknown_speaker_is_reported(self):
        data = load("listening/listening_001.json")
        data["script"][0]["speaker"] = "nobody"
        self.assert_reported(validate_listening.validate(data), "speaker")

    def test_vocabulary_that_no_click_can_reach_is_reported(self):
        # The app only strips suffixes from the clicked word, so a note for "blorped"
        # can never be opened from "blorp" in the text.
        data = load("reading/passage_001.json")
        data["body"] += " They blorp."
        data["vocab"]["blorped"] = copy.deepcopy(next(iter(data["vocab"].values())))
        self.assert_reported(validate_passage.validate(data), "'blorped'")

    def test_id_that_does_not_match_the_file_name_is_reported(self):
        errors = validate_writing.validate_prompt(load("writing/writing_001.json"), "writing_999")
        self.assert_reported(errors, "does not match filename")

    def test_broken_gaps_are_reported(self):
        for right, wrong, message in [
            ("sm[all]", "smal[l]", "must be sm[all]"),
            ("obj[ects]", "obj[ect]s", "not part of a gap"),
            ("sm[all] beads", "small be[ads]", "every second word"),
        ]:
            with self.subTest(wrong=wrong):
                data = load("exam/reading_001.json")
                words = data["modules"][0]["parts"][0]
                self.assertIn(right, words["text"])
                words["text"] = words["text"].replace(right, wrong)
                self.assert_reported(validate_exam.validate_exam(data, "reading_001"), message)


    def test_a_missing_module_and_a_wrong_time_are_reported(self):
        data = load("exam/reading_001.json")
        data["minutes"] = 12
        self.assert_reported(validate_exam.validate_exam(data, "reading_001"), "sum of the modules, 24")
        data["modules"].pop()
        self.assert_reported(validate_exam.validate_exam(data, "reading_001"), "expected 2 modules, got 1")


class HardWordsTest(unittest.TestCase):
    def test_common_words_and_their_inflections_are_left_out(self):
        body = "The reefs changed, changing often. Disequilibria."
        self.assertEqual(extract_hard_words(body, {"the", "reef", "change", "often"}), ["disequilibria"])


if __name__ == "__main__":
    unittest.main()
