"""Tests for the list of practice tests that the home page reads."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "scripts"))

from update_index import EXAM_DIR, build_index, load_exams


class IndexTest(unittest.TestCase):
    def test_only_practice_tests_are_listed(self):
        with tempfile.TemporaryDirectory() as folder:
            for name in ("reading_001", "listening_001", "notes_001"):
                (Path(folder) / f"{name}.json").write_text(json.dumps({"id": name}), encoding="utf-8")
            exams = load_exams(Path(folder))
        self.assertEqual({exam["id"] for exam in exams}, {"reading_001", "listening_001"})

    def test_the_index_is_up_to_date(self):
        index = json.loads((EXAM_DIR / "index.json").read_text(encoding="utf-8"))
        self.assertEqual(index, build_index(load_exams(EXAM_DIR)))


if __name__ == "__main__":
    unittest.main()
