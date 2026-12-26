"""What the validate_*.py scripts share: common rules, and the command line."""
from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter
from collections.abc import Callable, Iterable
from pathlib import Path

from extract_hard_words import WORD_RE

CHOICE_KEYS = {"A", "B", "C", "D"}
TOPICS = {"Science", "Society", "History", "Arts", "Environment"}
WORD_COUNT_TOLERANCE = 10
EXAM_FIELDS = ["id", "title", "minutes", "added", "modules"]
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
# Double-quoted text: straight "..." or curly “...”. Nesting is not expected.
# Single quotes are deliberately not matched (see missing_quotes).
QUOTE_RE = re.compile('"([^"]*)"|“([^“”]*)”')


def missing_fields(data: dict, names: Iterable[str]) -> list[str]:
    return [f"missing field {name}" for name in names if name not in data]


def is_positive_int(value: object) -> bool:
    return type(value) is int and value > 0  # type(), because True is an int as well


def is_text(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def check_length(name: str, text: str, limits: tuple[int, int]) -> list[str]:
    """Report a text with too few or too many words."""
    words = len(WORD_RE.findall(text))
    low, high = limits
    return [] if low <= words <= high else [f"{name} has {words} words (expected {low}-{high})"]


def check_id(data: dict, filename_stem: str) -> list[str]:
    if data["id"] == filename_stem:
        return []
    return [f"id {data['id']!r} does not match filename {filename_stem!r}"]


def check_added(data: dict) -> list[str]:
    if DATE_RE.match(str(data["added"])):
        return []
    return [f"added must be YYYY-MM-DD, got {data['added']!r}"]


def check_exam_name(data: dict, section: str) -> list[str]:
    """Check the form of the id and the title of a practice test."""
    errors: list[str] = []
    if not re.fullmatch(rf"{section}_\d{{3}}", str(data["id"])):
        errors.append(f"id must look like {section}_001, got {data['id']!r}")
    if not is_text(data["title"]):
        errors.append("title must be a non-empty text")
    return errors


def check_answer_spread(questions: Iterable[dict], limit: int) -> list[str]:
    """Report a letter that is the correct answer too often."""
    counts = Counter(question.get("correct") for question in questions)
    return [
        f"correct answer {letter} used {counts[letter]} times (max {limit})"
        for letter in sorted(CHOICE_KEYS)
        if counts[letter] > limit
    ]


def missing_quotes(text: object, source: str) -> list[str]:
    """Return the double-quoted parts of text that do not appear in source.

    Double quotes are reserved for the exact words of the source, and paraphrases go in single
    quotes, which are not checked. If the source is corrected and a quote is not, the learner
    reads words that were never there as the evidence (this happened in listening_002).

    Only differences in whitespace are absorbed, because anything fancier would hide real
    mismatches. A period added at the end of a quote is accepted.
    """
    haystack = " ".join(source.split())
    quotes = (" ".join((a or b).split()) for a, b in QUOTE_RE.findall(str(text)))
    return [quote for quote in quotes if quote.rstrip(".") not in haystack]


def run(
    description: str | None,
    validate: Callable[[dict, str], list[str]],
    length_warning: Callable[[dict], str | None] = lambda data: None,
) -> int:
    """Check the file named on the command line and return the exit code.

    validate(data, filename_stem) returns the problems. A length warning is shown as well, but
    does not make the file invalid.
    """
    parser = argparse.ArgumentParser(description=description)
    parser.add_argument("path", type=Path, help="path to the JSON file of one problem")
    path = parser.parse_args().path
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        print(f"ERROR: cannot read {path.name}: {error}", file=sys.stderr)
        return 1
    errors = validate(data, path.stem)
    warning = length_warning(data)
    if warning:
        print(f"WARNING: {warning}", file=sys.stderr)
    for error in errors:
        print(f"ERROR: {error}", file=sys.stderr)
    if errors:
        return 1
    print(f"OK: {path.name} is valid")
    return 0
