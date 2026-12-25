#!/usr/bin/env python3
"""Validate a passage JSON file against the app schema."""
from __future__ import annotations

import sys

from extract_hard_words import WORD_RE, candidates
from validation import (
    CHOICE_KEYS,
    TOPICS,
    WORD_COUNT_TOLERANCE,
    check_answer_spread,
    missing_fields,
    run,
)

REQUIRED_FIELDS = ["id", "title", "topic", "body", "word_count", "added", "questions", "vocab"]
QUESTION_FIELDS = ["id", "type", "question", "target_word", "choices", "correct", "explanation"]
QUESTION_TYPES = {"Factual", "Inference", "Vocabulary", "Reference", "Rhetorical Purpose"}
VOCAB_FIELDS = ["etymology", "definition", "usage_in_passage", "related_terms", "context_sentence"]
MAX_SAME_CORRECT = 3
TARGET_LENGTH_RANGE = (450, 500)


def body_word_forms(body: str) -> set[str]:
    """All lowercase tokens in body plus their suffix-stripped forms."""
    forms: set[str] = set()
    for token in WORD_RE.findall(body):
        forms.update(candidates(token))
    return forms


def _validate_question(q: dict, forms: set[str]) -> list[str]:
    qid = q.get("id", "?")
    errors = [f"question {qid}: {error}" for error in missing_fields(q, QUESTION_FIELDS)]
    if q.get("type") not in QUESTION_TYPES:
        errors.append(f"question {qid}: invalid type {q.get('type')!r}")
    if set(q.get("choices", {})) != CHOICE_KEYS:
        errors.append(f"question {qid}: choices must have exactly keys A-D")
    if q.get("correct") not in CHOICE_KEYS:
        errors.append(f"question {qid}: correct must be one of A-D")
    if q.get("type") == "Vocabulary":
        target = q.get("target_word")
        if not target:
            errors.append(f"question {qid}: Vocabulary question requires target_word")
        elif target.lower() not in forms:
            errors.append(f"question {qid}: target_word {target!r} not found in body")
    return errors


def _validate_vocab(word: str, entry: dict, forms: set[str]) -> list[str]:
    errors = [f"vocab {word!r}: {error}" for error in missing_fields(entry, VOCAB_FIELDS)]
    if word.lower() not in forms:
        errors.append(f"vocab {word!r}: not found in body")
    if word.lower() not in entry.get("context_sentence", "").lower():
        errors.append(f"vocab {word!r}: context_sentence does not contain the word")
    return errors


def validate(passage: dict) -> list[str]:
    """Return a list of error messages. Empty list means valid."""
    errors = missing_fields(passage, REQUIRED_FIELDS)
    if errors:
        return errors

    if passage["topic"] not in TOPICS:
        errors.append(f"topic must be one of {sorted(TOPICS)}: got {passage['topic']!r}")

    actual = len(WORD_RE.findall(passage["body"]))
    if abs(actual - passage["word_count"]) > WORD_COUNT_TOLERANCE:
        errors.append(f"word_count {passage['word_count']} differs from actual {actual}")

    questions = passage["questions"]
    if len(questions) != 5:
        errors.append(f"expected 5 questions, got {len(questions)}")
    forms = body_word_forms(passage["body"])
    for q in questions:
        errors.extend(_validate_question(q, forms))
    errors.extend(check_answer_spread(questions, MAX_SAME_CORRECT))

    for word, entry in passage["vocab"].items():
        errors.extend(_validate_vocab(word, entry, forms))
    return errors


def length_warning(passage: dict) -> str | None:
    actual = len(WORD_RE.findall(passage.get("body", "")))
    low, high = TARGET_LENGTH_RANGE
    return None if low <= actual <= high else f"body has {actual} words (target {low}-{high})"


if __name__ == "__main__":
    sys.exit(run(__doc__, lambda data, _stem: validate(data), length_warning))
