#!/usr/bin/env python3
"""Validate a writing practice test (data/exam/writing_NNN.json).

The layout is described in docs/superpowers/specs/2026-12-25-writing-exam-design.md.
"""
from __future__ import annotations

import re
import sys

from extract_hard_words import WORD_RE
from validation import check_added, check_id, missing_fields, run

REQUIRED_FIELDS = ["id", "title", "minutes", "added", "modules"]
ID_RE = re.compile(r"writing_\d{3}")
# The tasks in order: type, number of parts, minutes.
LAYOUT = [("sentence", 10, 6), ("email", 1, 7), ("discussion", 1, 10)]
PART_FIELDS = {
    "sentence": ["prompt", "reply", "extra"],
    "email": ["situation", "instruction", "points", "to", "subject"],
    "discussion": ["course", "professor", "students"],
}
SLOT_RE = re.compile(r"\[([^\[\]]+)\]")
SLOT_COUNT = (5, 7)
MAX_EXTRA = 1
POINT_COUNT = 3
STUDENT_COUNT = 2
SITUATION_WORDS = (30, 70)
PROFESSOR_WORDS = (50, 110)
STUDENT_WORDS = (35, 70)


def _is_text(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _check_length(name: str, text: str, limits: tuple[int, int]) -> list[str]:
    words = len(WORD_RE.findall(text))
    low, high = limits
    return [] if low <= words <= high else [f"{name} has {words} words (expected {low}-{high})"]


def _validate_sentence(part: dict) -> list[str]:
    if not _is_text(part["prompt"]) or not _is_text(part["reply"]):
        return ["prompt and reply must be non-empty texts"]
    extra = part["extra"]
    if not isinstance(extra, list) or len(extra) > MAX_EXTRA or not all(map(_is_text, extra)):
        return [f"extra must be a list of at most {MAX_EXTRA} word"]
    errors: list[str] = []
    slots = SLOT_RE.findall(part["reply"])
    outside = SLOT_RE.sub("", part["reply"])
    if "[" in outside or "]" in outside:
        errors.append("reply has a bracket that does not belong to a blank")
    if not part["reply"].endswith((".", "?", "!")):
        errors.append("reply must end with . ? or ! outside of the brackets")
    low, high = SLOT_COUNT
    if not low <= len(slots) <= high:
        errors.append(f"reply has {len(slots)} blanks (expected {low}-{high})")
    words = [word.lower() for word in slots + extra]
    if any(word != word.strip() for word in words):
        errors.append("a word has a space at its edge")
    if len(set(words)) != len(words):
        errors.append("the words must all be different")
    answer = [slot.lower() for slot in slots]
    if answer == sorted(answer):
        errors.append("the answer is in alphabetical order, which is how the words are shown")
    return errors


def _validate_email(part: dict) -> list[str]:
    errors = [
        f"{name} must be a non-empty text"
        for name in ("situation", "instruction", "to", "subject")
        if not _is_text(part[name])
    ]
    points = part["points"]
    if not isinstance(points, list) or len(points) != POINT_COUNT or not all(map(_is_text, points)):
        errors.append(f"points must be {POINT_COUNT} non-empty texts")
    return errors or _check_length("situation", part["situation"], SITUATION_WORDS)


def _validate_discussion(part: dict) -> list[str]:
    students = part["students"]
    if not isinstance(students, list) or len(students) != STUDENT_COUNT:
        return [f"expected {STUDENT_COUNT} students"]
    posts = [part["professor"], *students]
    if not all(isinstance(post, dict) and _is_text(post.get("name")) and _is_text(post.get("text")) for post in posts):
        return ["every post needs a name and a text"]
    errors = [] if _is_text(part["course"]) else ["course must be a non-empty text"]
    if "?" not in part["professor"]["text"]:
        errors.append("the professor must ask a question")
    errors.extend(_check_length("the professor's post", part["professor"]["text"], PROFESSOR_WORDS))
    for student in students:
        errors.extend(_check_length(f"the post of {student['name']}", student["text"], STUDENT_WORDS))
    return errors


CHECKS = {"sentence": _validate_sentence, "email": _validate_email, "discussion": _validate_discussion}


def _validate_module(module: dict, kind: str, count: int, minutes: int) -> list[str]:
    errors: list[str] = []
    if module.get("minutes") != minutes:
        errors.append(f"minutes must be {minutes}, got {module.get('minutes')!r}")
    parts = module.get("parts", [])
    kinds = [part.get("type") for part in parts]
    if kinds != [kind] * count:
        return [*errors, f"parts must be {count} x {kind}, got {kinds}"]
    for number, part in enumerate(parts, start=1):
        found = missing_fields(part, PART_FIELDS[kind]) or CHECKS[kind](part)
        errors.extend(f"{kind} {number}: {error}" for error in found)
    return errors


def validate_exam(data: dict, filename_stem: str) -> list[str]:
    """Return a list of problems. An empty list means the test is valid."""
    missing = missing_fields(data, REQUIRED_FIELDS)
    if missing:
        return missing
    errors = check_id(data, filename_stem) + check_added(data)
    if not ID_RE.fullmatch(str(data["id"])):
        errors.append(f"id must look like writing_001, got {data['id']!r}")
    if not _is_text(data["title"]):
        errors.append("title must be a non-empty text")
    total = sum(minutes for _, _, minutes in LAYOUT)
    if data["minutes"] != total:
        errors.append(f"minutes must be {total}, got {data['minutes']!r}")
    modules = data["modules"]
    if len(modules) != len(LAYOUT):
        errors.append(f"expected {len(LAYOUT)} modules, got {len(modules)}")
    for number, (module, (kind, count, minutes)) in enumerate(zip(modules, LAYOUT), start=1):
        errors.extend(f"module {number}: {error}" for error in _validate_module(module, kind, count, minutes))
    return errors


if __name__ == "__main__":
    sys.exit(run(__doc__, validate_exam))
