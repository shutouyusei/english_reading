#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10"
# dependencies = ["pypdf==6.1.1"]
# ///
"""List the sentences a practice test or a screen shares with the free practice test of ETS.

Usage: uv run scripts/check_overlap.py [speaking_001 ...]   (no argument: every test)

The screens in app/ui are always checked too. The PDF is downloaded once and never goes into Git.
Short stock phrases such as "What is the main purpose of the email?" are not reported.
"""
from __future__ import annotations

import os
import re
import sys
import urllib.request
from pathlib import Path

REPO_DIR = Path(__file__).resolve().parent.parent
PDF_URL = "https://www.ets.org/pdfs/toefl/toefl-ibt-full-length-practice-test-1.pdf"
SHORTEST_RUN = 9  # words in a row


def words_of(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", text.lower().replace("’", "'"))


def shared_runs(text: str, official: str, shortest: int = SHORTEST_RUN) -> list[str]:
    """The longest runs of words in `text` that are also in `official`."""
    haystack = f" {' '.join(words_of(official))} "
    words = words_of(text)
    runs, start = [], 0
    while start + shortest <= len(words):
        end = start + shortest
        if f" {' '.join(words[start:end])} " not in haystack:
            start += 1
            continue
        while end < len(words) and f" {' '.join(words[start:end + 1])} " in haystack:
            end += 1
        runs.append(" ".join(words[start:end]))
        start = end
    return runs


def official_text() -> str:
    from pypdf import PdfReader

    cache = Path(os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache") / "toefl-study"
    path = cache / "ets-practice-test-1.pdf"
    if not path.exists():
        cache.mkdir(parents=True, exist_ok=True)
        unfinished = path.with_suffix(".part")
        urllib.request.urlretrieve(PDF_URL, unfinished)
        unfinished.replace(path)
    return "\n".join(page.extract_text() for page in PdfReader(path).pages)


def main(argv: list[str]) -> int:
    exam_dir = REPO_DIR / "data" / "exam"
    tests = [exam_dir / f"{name}.json" for name in argv[1:]] or sorted(exam_dir.glob("*_*.json"))
    missing = [path.name for path in tests if not path.exists()]
    if missing:
        print(f"ERROR: not in data/exam/: {', '.join(missing)}", file=sys.stderr)
        return 1
    screens = sorted((REPO_DIR / "app" / "ui").rglob("*.js"))
    official = official_text()
    found = [(path, run) for path in tests + screens for run in shared_runs(path.read_text(encoding="utf-8"), official)]
    for path, run in found:
        print(f"{path.relative_to(REPO_DIR)}: {run}")
    if not found:
        print(f"OK: {len(tests)} tests and the screens share no {SHORTEST_RUN} words in a row with it")
    return 1 if found else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
