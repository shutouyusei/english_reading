#!/usr/bin/env python3
"""Validate a listening item JSON file against the app schema."""
from __future__ import annotations

import re
import sys

from extract_hard_words import WORD_RE
from validation import (
    CHOICE_KEYS,
    TOPICS,
    WORD_COUNT_TOLERANCE,
    check_added,
    check_answer_spread,
    missing_fields,
    missing_quotes,
    run,
)

REQUIRED_FIELDS = [
    "id", "type", "title", "topic", "added", "word_count", "speakers", "script", "questions",
]
QUESTION_FIELDS = ["id", "type", "question", "choices", "correct", "explanation"]
QUESTION_TYPES = {
    "Gist-Content", "Gist-Purpose", "Detail", "Function", "Attitude", "Inference",
}
SPEAKER_COUNT = {"lecture": 1, "conversation": 2}
LENGTH_RANGE = {"lecture": (500, 700), "conversation": (300, 450)}
QUESTION_COUNT = 6
MIN_DISTINCT_TYPES = 3
MAX_SAME_CORRECT = 3
ID_RE = re.compile(r"^listening_\d{3}$")


def script_text(script: list[dict]) -> str:
    """Join the script into one string. Words are counted from this string.

    Malformed lines (not a dict) are skipped. _validate_script reports them separately as
    "script[i] must be an object", so crashing here would leave only an AttributeError
    traceback without the real diagnosis.
    """
    return " ".join(str(line.get("text", "")) for line in script if isinstance(line, dict))


def count_words(script: list[dict]) -> int:
    return len(WORD_RE.findall(script_text(script)))


def _validate_speakers(data: dict) -> list[str]:
    errors: list[str] = []
    speakers = data["speakers"]
    if not isinstance(speakers, list):
        return ["speakers must be a list"]

    expected = SPEAKER_COUNT.get(data["type"])
    if expected is not None and len(speakers) != expected:
        errors.append(
            f"speakers must have {expected} entries for type {data['type']!r}, got {len(speakers)}"
        )
    seen: set[str] = set()
    seen_voices: set[str] = set()
    is_conversation = data["type"] == "conversation"
    for index, speaker in enumerate(speakers):
        if not isinstance(speaker, dict):
            errors.append(f"speakers[{index}] must be an object")
            continue
        for name in ("id", "role", "voice"):
            if not str(speaker.get(name, "")).strip():
                errors.append(f"speakers[{index}].{name} must not be empty")
        speaker_id = str(speaker.get("id", ""))
        if speaker_id in seen:
            errors.append(f"duplicate speaker id {speaker_id!r}")
        seen.add(speaker_id)
        # Giving two speakers the same voice makes them indistinguishable in the audio
        # (.claude/commands/new-listening.md). A lecture has one speaker, so it is exempt.
        if is_conversation:
            voice = str(speaker.get("voice", ""))
            if voice and voice in seen_voices:
                errors.append(
                    f"speakers[{index}].voice {voice!r} is reused; "
                    "a conversation needs a distinct voice per speaker"
                )
            seen_voices.add(voice)
    return errors


def _validate_script(data: dict) -> list[str]:
    errors: list[str] = []
    script = data["script"]
    if not isinstance(script, list) or not script:
        return ["script must be a non-empty list"]

    speakers = data.get("speakers", [])
    if isinstance(speakers, list):
        known = {str(s.get("id")) for s in speakers if isinstance(s, dict)}
    else:
        known = set()
    for index, line in enumerate(script):
        if not isinstance(line, dict):
            errors.append(f"script[{index}] must be an object")
            continue
        speaker = str(line.get("speaker", ""))
        if speaker not in known:
            errors.append(f"script[{index}].speaker {speaker!r} is not in speakers")
        if not str(line.get("text", "")).strip():
            errors.append(f"script[{index}].text must not be empty")
    return errors


def _validate_question(question: dict, index: int) -> list[str]:
    errors: list[str] = []
    missing = [name for name in QUESTION_FIELDS if name not in question]
    if missing:
        return [f"questions[{index}] missing {', '.join(missing)}"]

    if question["type"] not in QUESTION_TYPES:
        errors.append(
            f"questions[{index}] has invalid type {question['type']!r}, "
            f"expected one of {sorted(QUESTION_TYPES)}"
        )
    choices = question["choices"]
    if not isinstance(choices, dict) or set(choices) != CHOICE_KEYS:
        errors.append(f"questions[{index}] choices must have exactly keys A, B, C, D")
    else:
        for key in sorted(CHOICE_KEYS):
            if not str(choices[key]).strip():
                errors.append(f"questions[{index}] choice {key} must not be empty")
    if question["correct"] not in CHOICE_KEYS:
        errors.append(f"questions[{index}] correct must be one of A, B, C, D")
    if not str(question["explanation"]).strip():
        errors.append(f"questions[{index}] explanation must not be empty")
    return errors


def _validate_questions(data: dict) -> list[str]:
    errors: list[str] = []
    questions = data["questions"]
    if not isinstance(questions, list):
        return ["questions must be a list"]
    if len(questions) != QUESTION_COUNT:
        errors.append(f"questions must have exactly {QUESTION_COUNT} entries, got {len(questions)}")

    for index, question in enumerate(questions):
        if isinstance(question, dict):
            errors.extend(_validate_question(question, index))
        else:
            errors.append(f"questions[{index}] must be an object")

    types = {q.get("type") for q in questions if isinstance(q, dict)}
    if len(types & QUESTION_TYPES) < MIN_DISTINCT_TYPES:
        errors.append(
            f"questions must use at least {MIN_DISTINCT_TYPES} distinct types, "
            f"got {len(types & QUESTION_TYPES)}"
        )
    return errors + check_answer_spread((q for q in questions if isinstance(q, dict)), MAX_SAME_CORRECT)


def _validate_explanation_quotes(data: dict) -> list[str]:
    """Check that every double-quoted text in an explanation appears in the script."""
    script = data["script"]
    questions = data["questions"]
    if not isinstance(script, list) or not isinstance(questions, list):
        return []
    text = script_text(script)
    return [
        f"questions[{index}] explanation quotes {quote!r}, which does not appear in the script"
        for index, question in enumerate(questions)
        if isinstance(question, dict)
        for quote in missing_quotes(question.get("explanation", ""), text)
    ]


def validate(data: dict) -> list[str]:
    """Return a list of problems. An empty list means the item is valid."""
    missing = missing_fields(data, REQUIRED_FIELDS)
    if missing:
        return missing

    errors: list[str] = []
    if not ID_RE.match(str(data["id"])):
        errors.append(f"id {data['id']!r} must look like listening_001")
    if data["type"] not in SPEAKER_COUNT:
        errors.append(
            f"invalid type {data['type']!r}, expected one of {sorted(SPEAKER_COUNT)}"
        )
    if data["topic"] not in TOPICS:
        errors.append(f"invalid topic {data['topic']!r}, expected one of {sorted(TOPICS)}")
    errors.extend(check_added(data))
    if not str(data["title"]).strip():
        errors.append("title must not be empty")

    errors.extend(_validate_speakers(data))
    errors.extend(_validate_script(data))
    errors.extend(_validate_questions(data))
    errors.extend(_validate_explanation_quotes(data))

    if isinstance(data["script"], list) and data["script"]:
        actual = count_words(data["script"])
        declared = data["word_count"]
        if not isinstance(declared, int) or isinstance(declared, bool):
            errors.append(f"word_count must be an integer, got {declared!r}")
        elif abs(declared - actual) > WORD_COUNT_TOLERANCE:
            errors.append(f"word_count {declared} differs from actual {actual}")
    return errors


def length_warning(data: dict) -> str | None:
    if not isinstance(data.get("script"), list) or data.get("type") not in LENGTH_RANGE:
        return None
    actual = count_words(data["script"])
    low, high = LENGTH_RANGE[data["type"]]
    return None if low <= actual <= high else f"script has {actual} words (target {low}-{high})"


if __name__ == "__main__":
    sys.exit(run(__doc__, lambda data, _stem: validate(data), length_warning))
