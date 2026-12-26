import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

from check_overlap import shared_runs  # noqa: E402

OFFICIAL = "Write a post responding to the\nprofessor’s question. Then stop."


class SharedRunsTest(unittest.TestCase):
    def test_finds_the_longest_run_across_lines_and_quotes(self):
        text = 'Now "write a post responding to the professor\'s question" and go'
        self.assertEqual(shared_runs(text, OFFICIAL, 5), ["write a post responding to the professor's question"])

    def test_ignores_shorter_runs_and_parts_of_words(self):
        self.assertEqual(shared_runs("write a post for me", OFFICIAL, 5), [])
        self.assertEqual(shared_runs("rewrite a post responding to", OFFICIAL, 5), [])

    def test_text_shorter_than_a_run(self):
        self.assertEqual(shared_runs("Then stop.", OFFICIAL, 5), [])


if __name__ == "__main__":
    unittest.main()
