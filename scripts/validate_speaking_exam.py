#!/usr/bin/env python3
"""Validate a speaking practice test (data/exam/speaking_NNN.json).

The layout is described in docs/superpowers/specs/2026-12-25-speaking-exam-design.md.
"""
from __future__ import annotations

import re
import sys
import xml.etree.ElementTree as ElementTree

from extract_hard_words import WORD_RE
from make_audio import DATA_DIR, NARRATOR, VOICES
from validation import check_added, check_id, missing_fields, run

REQUIRED_FIELDS = ["id", "title", "minutes", "added", "modules"]
ID_RE = re.compile(r"speaking_\d{3}")
MINUTES = 8
# The tasks in order: type, number of parts, words of what is said.
LAYOUT = [("repeat", 7, (4, 16)), ("interview", 4, (20, 65))]
INTRODUCTION_WORDS = (10, 45)
FIRST_SENTENCE_MAX = 6
LAST_SENTENCE_MIN = 14
UNREADABLE_RE = re.compile(r"[\d()\[\]{}<>*_/&%$#–—]")  # the speech model misreads these
SPOT_RE = re.compile(r"[a-z][a-z0-9-]*")
# The picture is put into the page, so it may only hold shapes. A text would give words away.
SHAPES = {"svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon"}


def _is_text(value: object) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _check_length(name: str, text: str, limits: tuple[int, int]) -> list[str]:
    words = len(WORD_RE.findall(text))
    low, high = limits
    return [] if low <= words <= high else [f"{name} has {words} words (expected {low}-{high})"]


def _validate_part(part: dict, is_first: bool, limits: tuple[int, int]) -> list[str]:
    lines = part.get("lines")
    if not isinstance(lines, list) or len(lines) != 1 or not isinstance(lines[0], dict) or not _is_text(lines[0].get("text")):
        return ["expected 1 line with a text"]
    errors = _check_length("the line", lines[0]["text"], limits)
    voice = lines[0].get("voice")
    if voice not in VOICES or voice == NARRATOR:
        errors.append(f"unknown voice {voice!r}, or the voice of the narrator")
    setting = part.get("setting")
    if UNREADABLE_RE.search(lines[0]["text"] + str(setting or "")):
        errors.append("write digits and symbols as words, because the speech model misreads them")
    if not is_first:
        return errors + (["only the first part has a setting"] if setting else [])
    if not _is_text(setting):
        return [*errors, "missing setting"]
    return errors + _check_length("the setting", setting, INTRODUCTION_WORDS)


def _validate_spots(part: dict) -> list[str]:
    spots = part.get("spots")
    if not isinstance(spots, list) or not spots or not all(SPOT_RE.fullmatch(str(spot)) for spot in spots):
        return ["spots must name at least one part of the picture"]
    return []


def validate_picture(data: dict, svg: str) -> list[str]:
    """Return the problems of the picture for the sentences to repeat (data/exam/<id>.svg)."""
    try:
        root = ElementTree.fromstring(svg)
    except ElementTree.ParseError as error:
        return [f"picture: {error}"]
    errors = [] if root.get("viewBox") else ["picture: missing viewBox"]
    spots = set()
    for element in root.iter():
        tag = element.tag.rpartition("}")[2]
        if tag not in SHAPES:
            errors.append(f"picture: <{tag}> is not allowed")
        errors.extend(
            f"picture: attribute {name} is not allowed"
            for name in element.keys()
            if name.lower().startswith("on") or name.endswith("href") or name == "style"
        )
        if element.get("data-spot"):
            spots.add(element.get("data-spot"))
            if not any(shape.get("data-color") for shape in element.iter()):
                errors.append(f"picture: {element.get('data-spot')!r} has no data-color")
    wanted = {spot for part in data["modules"][0]["parts"] for spot in part["spots"]}
    return errors + [f"picture: there is no {spot!r}" for spot in sorted(wanted - spots)]


def _validate_module(module: dict, kind: str, count: int, limits: tuple[int, int]) -> list[str]:
    parts = module.get("parts", [])
    kinds = [part.get("type") for part in parts]
    if kinds != [kind] * count:
        return [f"parts must be {count} x {kind}, got {kinds}"]
    errors = [
        f"{kind} {number}: {error}"
        for number, part in enumerate(parts, start=1)
        for error in _validate_part(part, number == 1, limits) + (_validate_spots(part) if kind == "repeat" else [])
    ]
    if errors:
        return errors
    if len({part["lines"][0]["voice"] for part in parts}) != 1:
        errors.append("one person says everything in a task, so there must be one voice")
    if kind == "repeat":
        lengths = [len(WORD_RE.findall(part["lines"][0]["text"])) for part in parts]
        if lengths != sorted(lengths):
            errors.append(f"the sentences must get longer, got {lengths} words")
        if lengths[0] > FIRST_SENTENCE_MAX or lengths[-1] < LAST_SENTENCE_MIN:
            errors.append(
                f"the first sentence has at most {FIRST_SENTENCE_MAX} words and the last at least {LAST_SENTENCE_MIN}, got {lengths}"
            )
    return errors


def validate_exam(data: dict, filename_stem: str) -> list[str]:
    """Return a list of problems. An empty list means the test is valid."""
    missing = missing_fields(data, REQUIRED_FIELDS)
    if missing:
        return missing
    errors = check_id(data, filename_stem) + check_added(data)
    if not ID_RE.fullmatch(str(data["id"])):
        errors.append(f"id must look like speaking_001, got {data['id']!r}")
    if not _is_text(data["title"]):
        errors.append("title must be a non-empty text")
    if data["minutes"] != MINUTES:
        errors.append(f"minutes must be {MINUTES}, got {data['minutes']!r}")
    modules = data["modules"]
    if len(modules) != len(LAYOUT):
        errors.append(f"expected {len(LAYOUT)} modules, got {len(modules)}")
    for number, (module, layout) in enumerate(zip(modules, LAYOUT), start=1):
        errors.extend(f"module {number}: {error}" for error in _validate_module(module, *layout))
    return errors


def validate_with_picture(data: dict, filename_stem: str) -> list[str]:
    """Check the test, and then the picture that belongs to it."""
    errors = validate_exam(data, filename_stem)
    if errors:
        return errors
    path = DATA_DIR / "exam" / f"{filename_stem}.svg"
    if not path.exists():
        return [f"missing picture {path.name}"]
    return validate_picture(data, path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    sys.exit(run(__doc__, validate_with_picture))
