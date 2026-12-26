#!/usr/bin/env python3
"""Rebuild data/exam/index.json from the practice tests next to it.

Usage: update_index.py
"""
from __future__ import annotations

import json
from pathlib import Path

EXAM_DIR = Path(__file__).resolve().parent.parent / "data" / "exam"
SECTIONS = ("reading", "listening", "writing", "speaking")
FIELDS = ("id", "title", "minutes", "added")


def build_index(exams: list[dict]) -> dict:
    """Reduce the tests to the rows that the home page needs, newest first."""
    rows = [{name: exam[name] for name in FIELDS} for exam in exams]
    rows.sort(key=lambda row: (row["added"], row["id"]), reverse=True)
    return {"exams": rows}


def load_exams(directory: Path) -> list[dict]:
    paths = [path for section in SECTIONS for path in sorted(directory.glob(f"{section}_*.json"))]
    return [json.loads(path.read_text(encoding="utf-8")) for path in paths]


def main() -> None:
    index = build_index(load_exams(EXAM_DIR))
    path = EXAM_DIR / "index.json"
    path.write_text(json.dumps(index, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{path}: {len(index['exams'])} exams")


if __name__ == "__main__":
    main()
