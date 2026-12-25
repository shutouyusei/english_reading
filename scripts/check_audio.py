#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["faster-whisper==1.2.1"]
# ///
"""Turn the clips of a listening test back into text and show where they differ from the script.

Usage: uv run scripts/check_audio.py listening_001

A difference is not always a mistake: the recogniser spells names and numbers in its own way.
Listen to every clip that is listed. The recogniser is downloaded once.
"""
from __future__ import annotations

import difflib
import json
import re
import sys

from make_audio import AUDIO_DIR

RECOGNISER = "small.en"


def words(text: str) -> list[str]:
    return re.findall(r"[a-z0-9']+", text.lower().replace("\u2019", "'").replace("-", " "))


def differences(script: str, heard: str) -> list[str]:
    left, right = words(script), words(heard)
    return [
        f"{' '.join(left[a:b]) or '(nothing)'} -> {' '.join(right[c:d]) or '(nothing)'}"
        for kind, a, b, c, d in difflib.SequenceMatcher(None, left, right, autojunk=False).get_opcodes()
        if kind != "equal"
    ]


def main(argv: list[str]) -> int:
    if len(argv) != 2:
        print(__doc__, file=sys.stderr)
        return 1
    from faster_whisper import WhisperModel

    directory = AUDIO_DIR / argv[1]
    clips = json.loads((directory / "manifest.json").read_text(encoding="utf-8"))["clips"]
    model = WhisperModel(RECOGNISER, device="cpu", compute_type="int8")
    different = 0
    for key, clip in clips.items():
        segments, _ = model.transcribe(str(directory / clip["file"]), language="en")
        heard = " ".join(segment.text for segment in segments)
        script = " ".join([clip["setting"] or "", *(line["text"] for line in clip["lines"])])
        found = differences(script, heard)
        different += bool(found)
        for difference in found:
            print(f"{key} ({clip['file']}): {difference}", flush=True)
    print(f"{argv[1]}: {len(clips)} clips, {different} with differences")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
