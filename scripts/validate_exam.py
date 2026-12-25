#!/usr/bin/env python3
"""Validate a practice test (data/exam/reading_NNN.json).

The layout is described in docs/superpowers/specs/2026-12-25-reading-exam-design.md, and the two
modules in 2026-12-25-reading-module-2-design.md.
"""
import argparse
import json
import re
import sys
from collections import Counter
from pathlib import Path

from extract_hard_words import WORD_RE
from validate_listening import QUOTE_RE

REQUIRED_FIELDS = ["id", "title", "minutes", "added", "modules"]
QUESTION_FIELDS = ["type", "question", "choices", "correct", "explanation"]
QUESTION_TYPES = {"Main Idea", "Factual", "Negative Factual", "Inference", "Vocabulary", "Rhetorical Purpose"}
DAILY_FORMATS = {"notice", "email", "post", "message"}
MODULE_COUNT = 2
# The parts of one module in order: type and number of questions.
LAYOUT = [("words", 10), ("daily", 2), ("daily", 3), ("academic", 5)]
WORD_LIMITS = {"words": (70, 100), "daily": (15, 200), "academic": (150, 210)}
CHOICE_KEYS = {"A", "B", "C", "D"}
MAX_SAME_CORRECT = 4
# "mi[ght]": the letters shown, then the missing ones. app/ui/js/exam/exam-core.js reads the same form.
GAP_RE = re.compile(r"([A-Za-z]+)\[([a-z]+)\](?![A-Za-z])")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")


def _validate_words(text: str, gap_count: int) -> list[str]:
    errors: list[str] = []
    gaps = GAP_RE.findall(text)
    if len(gaps) != gap_count:
        errors.append(f"expected {gap_count} gaps, got {len(gaps)}")
    if re.search(r"[\[\]]", GAP_RE.sub("", text)):
        errors.append("a bracket is not part of a gap such as mi[ght]")
    first_sentence = re.split(r"(?<=[.!?])\s", text)[0]
    if "[" in first_sentence:
        errors.append("the first sentence must not have gaps")
    # Every second word, or every third where a rare word is left whole, as ETS does.
    words = text[len(first_sentence):].split()
    positions = [-1] + [index for index, word in enumerate(words) if "[" in word]
    if any(later - earlier not in (2, 3) for earlier, later in zip(positions, positions[1:])):
        errors.append("gaps must be on every second word from the second sentence on (every third at most)")
    for shown, missing in gaps:
        word = shown + missing
        if len(shown) != len(word) // 2:
            half = len(word) // 2
            errors.append(f"{shown}[{missing}] must be {word[:half]}[{word[half:]}]")
    return errors


def _validate_question(question: dict, shown_text: str) -> list[str]:
    missing = [f"missing field {name}" for name in QUESTION_FIELDS if name not in question]
    if missing:
        return missing
    errors: list[str] = []
    if question["type"] not in QUESTION_TYPES:
        errors.append(f"invalid type {question['type']!r}")
    if set(question["choices"]) != CHOICE_KEYS:
        errors.append("choices must have exactly keys A-D")
    if len({str(choice).strip() for choice in question["choices"].values()} - {""}) != len(CHOICE_KEYS):
        errors.append("choices must be four different, non-empty texts")
    for name in ("question", "explanation"):
        if not str(question[name]).strip():
            errors.append(f"{name} must not be empty")
    if question["correct"] not in CHOICE_KEYS:
        errors.append("correct must be one of A-D")
    # Double quotes always mean the exact words of the text. A question quotes a word of
    # the text, and an explanation quotes its evidence.
    for name in ("question", "explanation"):
        for match in QUOTE_RE.finditer(str(question[name])):
            quote = " ".join((match.group(1) or match.group(2) or "").split())
            if quote.rstrip(".") not in shown_text:
                errors.append(f"{name} quotes {quote!r}, which does not appear in the text")
    return errors


def _validate_part(part: dict, count: int) -> list[str]:
    kind = part["type"]
    text = part.get("text" if kind == "words" else "body", "")
    errors: list[str] = []
    low, high = WORD_LIMITS[kind]
    words = len(WORD_RE.findall(GAP_RE.sub(r"\1\2", text)))
    if not low <= words <= high:
        errors.append(f"text has {words} words (expected {low}-{high})")
    if kind == "words":
        return errors + _validate_words(text, count)

    if not part.get("title"):
        errors.append("missing title")
    if kind == "daily" and part.get("format") not in DAILY_FORMATS:
        errors.append(f"format must be one of {sorted(DAILY_FORMATS)}")
    questions = part.get("questions", [])
    if len(questions) != count:
        errors.append(f"expected {count} questions, got {len(questions)}")
    shown_text = " ".join(f"{part.get('title')} {text}".split())
    for number, question in enumerate(questions, start=1):
        errors.extend(f"question {number}: {error}" for error in _validate_question(question, shown_text))
    return errors


def _is_minutes(value: object) -> bool:
    return type(value) is int and value > 0


def _validate_module(module: dict) -> list[str]:
    errors: list[str] = []
    if not _is_minutes(module.get("minutes")):
        errors.append(f"minutes must be a positive integer, got {module.get('minutes')!r}")
    parts = module.get("parts", [])
    kinds = [part.get("type") for part in parts]
    if kinds != [kind for kind, _ in LAYOUT]:
        return errors + [f"parts must be {[kind for kind, _ in LAYOUT]}, got {kinds}"]
    for index, (part, (kind, count)) in enumerate(zip(parts, LAYOUT), start=1):
        errors.extend(f"part {index} ({kind}): {error}" for error in _validate_part(part, count))

    letters = Counter(q.get("correct") for part in parts for q in part.get("questions", []))
    for letter, used in letters.items():
        if used > MAX_SAME_CORRECT:
            errors.append(f"correct answer {letter} used {used} times (max {MAX_SAME_CORRECT})")
    return errors


def validate_exam(data: dict, filename_stem: str) -> list[str]:
    """Return a list of problems. An empty list means the test is valid."""
    missing = [f"missing field {name}" for name in REQUIRED_FIELDS if name not in data]
    if missing:
        return missing
    errors: list[str] = []
    if data["id"] != filename_stem:
        errors.append(f"id {data['id']!r} does not match filename {filename_stem!r}")
    if not DATE_RE.match(str(data["added"])):
        errors.append(f"added must be YYYY-MM-DD, got {data['added']!r}")

    modules = data["modules"]
    if len(modules) != MODULE_COUNT:
        errors.append(f"expected {MODULE_COUNT} modules, got {len(modules)}")
    for number, module in enumerate(modules, start=1):
        errors.extend(f"module {number}: {error}" for error in _validate_module(module))
    times = [module.get("minutes") for module in modules]
    if all(map(_is_minutes, times)) and data["minutes"] != sum(times):
        errors.append(f"minutes must be the sum of the modules, {sum(times)}, got {data['minutes']!r}")
    return errors


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path, help="path to a reading_NNN.json file")
    args = parser.parse_args()
    try:
        data = json.loads(args.path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        print(f"{args.path.name}: cannot read as JSON: {error}", file=sys.stderr)
        return 1
    errors = validate_exam(data, args.path.stem)
    for error in errors:
        print(f"{args.path.name}: {error}", file=sys.stderr)
    if errors:
        return 1
    print(f"{args.path.name}: OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
