#!/usr/bin/env python3
"""Validate a listening practice test (data/exam/listening_NNN.json).

The layout is described in docs/superpowers/specs/2026-12-25-listening-exam-design.md.
"""
from __future__ import annotations

import sys

from extract_hard_words import WORD_RE
from make_audio import NARRATOR, VOICES
from validation import (
    CHOICE_KEYS,
    check_added,
    check_answer_spread,
    check_id,
    is_positive_int,
    missing_fields,
    missing_quotes,
    run,
)

REQUIRED_FIELDS = ["id", "title", "minutes", "added", "modules"]
QUESTION_FIELDS = ["type", "question", "choices", "correct", "explanation"]
QUESTION_TYPES = {"Main Idea", "Detail", "Inference", "Purpose", "Function", "Prediction"}
RESPONSE = "Response"
# The parts of each module in order.
LAYOUTS = [
    ["response"] * 8 + ["conversation", "conversation", "announcement", "talk"],
    ["response"] * 8 + ["conversation", "announcement", "talk"],
]
QUESTION_COUNT = {"response": 1, "conversation": 2, "announcement": 2, "talk": 4}
WORD_LIMITS = {"response": (3, 20), "conversation": (35, 100), "announcement": (40, 85), "talk": (100, 250)}
MAX_SAME_CORRECT = 6


def _validate_lines(kind: str, lines: list[dict]) -> list[str]:
    errors: list[str] = []
    if not lines or any(not line.get("voice") or not str(line.get("text", "")).strip() for line in lines):
        return ["every line needs voice and text"]
    voices = {line["voice"] for line in lines}
    errors.extend(f"unknown voice {voice!r}" for voice in sorted(voices - set(VOICES)))
    if NARRATOR in voices:
        errors.append(f"{NARRATOR!r} is the voice of the narrator")
    if kind == "conversation":
        if len(voices) != 2:
            errors.append("a conversation needs two different voices")
    elif len(lines) != 1:
        errors.append(f"expected 1 line, got {len(lines)}")
    low, high = WORD_LIMITS[kind]
    words = sum(len(WORD_RE.findall(line["text"])) for line in lines)
    if not low <= words <= high:
        errors.append(f"script has {words} words (expected {low}-{high})")
    return errors


def _validate_question(kind: str, question: dict, script: str) -> list[str]:
    missing = missing_fields(question, QUESTION_FIELDS)
    if missing:
        return missing
    errors: list[str] = []
    types = {RESPONSE} if kind == "response" else QUESTION_TYPES
    if question["type"] not in types:
        errors.append(f"invalid type {question['type']!r}, expected one of {sorted(types)}")
    if kind == "response" and question["question"]:
        errors.append("question must be empty, because the clip is the question")
    if kind != "response" and not str(question["question"]).strip():
        errors.append("question must not be empty")
    if not str(question["explanation"]).strip():
        errors.append("explanation must not be empty")
    choices = question["choices"]
    if set(choices) != CHOICE_KEYS or len({str(text).strip() for text in choices.values()} - {""}) != len(CHOICE_KEYS):
        errors.append("choices must be A-D with four different, non-empty texts")
    if question["correct"] not in CHOICE_KEYS:
        errors.append("correct must be one of A-D")
    for name in ("question", "explanation"):
        for quote in missing_quotes(question[name], script):
            errors.append(f"{name} quotes {quote!r}, which nobody says")
    return errors


def _validate_part(part: dict) -> list[str]:
    kind = part["type"]
    lines = part.get("lines", [])
    errors = _validate_lines(kind, lines)
    if kind == "response":
        if part.get("setting"):
            errors.append("a response has no setting")
    elif not str(part.get("setting", "")).strip():
        errors.append("missing setting")
    questions = part.get("questions", [])
    if len(questions) != QUESTION_COUNT[kind]:
        errors.append(f"expected {QUESTION_COUNT[kind]} questions, got {len(questions)}")
    script = " ".join(str(line.get("text", "")) for line in lines)
    for number, question in enumerate(questions, start=1):
        errors.extend(f"question {number}: {error}" for error in _validate_question(kind, question, script))
    return errors


def _validate_module(module: dict, layout: list[str]) -> list[str]:
    parts = module.get("parts", [])
    kinds = [part.get("type") for part in parts]
    if kinds != layout:
        return [f"parts must be {layout}, got {kinds}"]
    errors = [
        f"part {number} ({part['type']}): {error}"
        for number, part in enumerate(parts, start=1)
        for error in _validate_part(part)
    ]
    questions = [question for part in parts for question in part.get("questions", [])]
    return errors + check_answer_spread(questions, MAX_SAME_CORRECT)


def validate_exam(data: dict, filename_stem: str) -> list[str]:
    """Return a list of problems. An empty list means the test is valid."""
    missing = missing_fields(data, REQUIRED_FIELDS)
    if missing:
        return missing
    errors = check_id(data, filename_stem) + check_added(data)
    if not is_positive_int(data["minutes"]):
        errors.append(f"minutes must be a positive integer, got {data['minutes']!r}")
    modules = data["modules"]
    if len(modules) != len(LAYOUTS):
        errors.append(f"expected {len(LAYOUTS)} modules, got {len(modules)}")
    for number, (module, layout) in enumerate(zip(modules, LAYOUTS), start=1):
        errors.extend(f"module {number}: {error}" for error in _validate_module(module, layout))
    return errors


if __name__ == "__main__":
    sys.exit(run(__doc__, validate_exam))
