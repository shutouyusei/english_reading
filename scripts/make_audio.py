#!/usr/bin/env python3
# /// script
# requires-python = ">=3.10,<3.14"
# dependencies = ["kokoro-onnx==0.6.1", "soundfile==0.13.1"]
# ///
"""Make the audio of the listening and speaking practice tests on this computer.

Usage: uv run scripts/make_audio.py [listening_001 ...]   (no argument: every such test)

The files go to data/audio/<test id>/, which is not in Git. Clips that are already there and
whose lines did not change are kept. The speech model (about 350 MB) is downloaded once.
"""
from __future__ import annotations

import hashlib
import json
import os
import sys
import urllib.request
from pathlib import Path

DATA_DIR = Path(__file__).resolve().parent.parent / "data"
AUDIO_DIR = DATA_DIR / "audio"

# The voices of the Kokoro model that its authors grade C or better, and their language.
VOICES = {
    "af_heart": "en-us", "af_bella": "en-us", "af_aoede": "en-us", "af_kore": "en-us", "af_nova": "en-us",
    "am_michael": "en-us", "am_fenrir": "en-us", "am_puck": "en-us",
    "bf_emma": "en-gb", "bf_isabella": "en-gb", "bm_george": "en-gb", "bm_fable": "en-gb",
    "af_sarah": "en-us",
}
NARRATOR = "af_sarah"
SAMPLE = {
    "setting": None,
    "lines": [{"voice": NARRATOR, "text": "This is a sample. Set the volume so that you can hear my voice clearly."}],
}

MODEL_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.1/"
MODEL_FILES = {
    "kokoro-v1.0.onnx": "beb0d1848dee9a49da392cc3df26958d46cfa35d321edf434f52949153f0df3a",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}

# Raise this when the settings below change, so that every clip is made again.
SOUND_VERSION = 1
SAMPLE_RATE = 24000
LOUDNESS = 0.1  # root mean square of the parts with speech
PEAK = 0.95
PAUSE_AFTER_NARRATOR = 0.9
PAUSE_BETWEEN_LINES = 0.35
SILENCE_AT_START = 0.4
SILENCE_AT_END = 0.5


def clip_sources(exam: dict) -> dict[str, dict]:
    """What each clip is made from. The key is "<module>-<part>", both counted from 1."""
    return {
        f"{module_number}-{part_number}": {"setting": part.get("setting"), "lines": part["lines"]}
        for module_number, module in enumerate(exam["modules"], start=1)
        for part_number, part in enumerate(module["parts"], start=1)
    }


def clip_file(key: str, source: dict) -> str:
    """The file name of a clip. It changes with the source, so an old clip is never played."""
    text = json.dumps([SOUND_VERSION, NARRATOR, source], sort_keys=True)
    return f"{key}-{hashlib.sha256(text.encode()).hexdigest()[:12]}.mp3"


def model_dir() -> Path:
    cache = os.environ.get("XDG_CACHE_HOME") or Path.home() / ".cache"
    return Path(cache) / "toefl-study"


def download_model() -> list[Path]:
    """Return the paths of the model files. Downloads the missing ones and checks them."""
    directory = model_dir()
    directory.mkdir(parents=True, exist_ok=True)
    paths = []
    for name, checksum in MODEL_FILES.items():
        path = directory / name
        if not path.exists():
            print(f"Downloading {name} ...", flush=True)
            unfinished = path.with_suffix(".part")
            urllib.request.urlretrieve(MODEL_URL + name, unfinished)
            if hashlib.sha256(unfinished.read_bytes()).hexdigest() != checksum:
                unfinished.unlink()
                raise ValueError(f"{name} is damaged or is not the expected version")
            unfinished.replace(path)
        paths.append(path)
    return paths


def make_clip(kokoro, source: dict, path: Path) -> float:
    """Write one clip and return its length in seconds."""
    import numpy as np
    import soundfile

    def silence(seconds: float):
        return np.zeros(int(SAMPLE_RATE * seconds), dtype=np.float32)

    def speak(voice: str, text: str):
        samples, _ = kokoro.create(text, voice=voice, lang=VOICES[voice])
        # The voices differ in loudness, so each line is set to the same level.
        spoken = samples[np.abs(samples) > 0.01]
        level = float(np.sqrt(np.mean(spoken**2)))
        return samples * min(LOUDNESS / level, PEAK / float(np.abs(samples).max()))

    pieces = [silence(SILENCE_AT_START)]
    if source["setting"]:
        pieces += [speak(NARRATOR, source["setting"]), silence(PAUSE_AFTER_NARRATOR)]
    for number, line in enumerate(source["lines"]):
        if number:
            pieces.append(silence(PAUSE_BETWEEN_LINES))
        pieces.append(speak(line["voice"], line["text"]))
    pieces.append(silence(SILENCE_AT_END))
    sound = np.concatenate(pieces)
    unfinished = path.with_suffix(".part")
    soundfile.write(unfinished, sound, SAMPLE_RATE, format="MP3", subtype="MPEG_LAYER_III")
    unfinished.replace(path)
    return len(sound) / SAMPLE_RATE


def make_test(exam: dict, load_model) -> None:
    """Make the missing clips of one test, then the manifest, then remove what is not used."""
    directory = AUDIO_DIR / exam["id"]
    directory.mkdir(parents=True, exist_ok=True)
    sources = clip_sources(exam)
    files = {key: clip_file(key, source) for key, source in {"sample": SAMPLE, **sources}.items()}
    made = 0
    for key, name in files.items():
        if (directory / name).exists():
            continue
        seconds = make_clip(load_model(), sources.get(key, SAMPLE), directory / name)
        made += 1
        print(f"  {name}  {seconds:.1f} s", flush=True)

    # The app plays a test only if the manifest matches it, so the manifest comes last.
    clips = {key: {"file": files[key], **source} for key, source in sources.items()}
    unfinished = directory / "manifest.part"
    unfinished.write_text(json.dumps({"sample": files["sample"], "clips": clips}, indent=2) + "\n", encoding="utf-8")
    unfinished.replace(directory / "manifest.json")
    for path in directory.glob("*.mp3"):
        if path.name not in files.values():
            path.unlink()
    print(f"{exam['id']}: {made} clips made, {len(files) - made} kept")


def main(argv: list[str]) -> int:
    names = argv[1:] or sorted(
        path.stem for section in ("listening", "speaking") for path in (DATA_DIR / "exam").glob(f"{section}_*.json")
    )
    if not names:
        print("There is no listening or speaking test in data/exam/.", file=sys.stderr)
        return 1
    models = []

    def load_model():
        if not models:
            from kokoro_onnx import Kokoro

            models.append(Kokoro(*map(str, download_model())))
        return models[0]

    for name in names:
        path = DATA_DIR / "exam" / f"{name}.json"
        try:
            exam = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            print(f"ERROR: cannot read {path.name}: {error}", file=sys.stderr)
            return 1
        make_test(exam, load_model)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
