# Listening Practice Test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A listening practice test of two modules (34 questions) from start to score, with speech made on the own computer.

**Architecture:** The test is one JSON file next to the reading tests. A Python script turns its lines into MP3 files and a manifest under `data/audio/`, outside Git. The present test screen gets a second flow, clip then questions, in its own file.

**Tech Stack:** Python with `uv run` inline dependencies (`kokoro-onnx`, `soundfile`, `faster-whisper`), plain JavaScript without a build step, `node --test`, `unittest`.

**Spec:** `docs/superpowers/specs/2026-12-25-listening-exam-design.md`

## Global Constraints

- Work on `feature/listening-exam` in the main checkout. No worktree. No AI attribution in commits
- Everything is written in English. Present tests are only added to, never changed
- 20 seconds for a response, 30 for the others. Module 1: response x8, conversation x2 (2 questions each), announcement (2), talk (4). Module 2: the same with one conversation
- Words: response 3-20, conversation 35-100, announcement 40-85, talk 100-250
- `make_audio.py` must be importable without its dependencies, because the validator and tests use it

## Review Focus

- A media key, or headphones coming off, pauses a clip: the page offers **Try again** and goes on from there (Task 3)
- A click on **Next** just as the time runs out must not skip the following question (Task 3)
- An unfinished or damaged manifest counts as "no audio", not as an error page (Tasks 1 and 2)
- Opening one format from the home page without audio shows the command as well (Task 3)
- Reading tests and earlier results look and work as before (Tasks 2 and 3)

---

### Task 1: Data format, validator, audio

**Files:** Create `scripts/make_audio.py`, `scripts/check_audio.py`, `scripts/validate_listening_exam.py`, `tests/python/test_listening_exam.py`. Modify `scripts/update_index.py`, `.gitignore`.

**Produces:**
- `make_audio.VOICES: dict[str, str]` (voice to language), `make_audio.NARRATOR: str`
- `make_audio.clip_sources(exam: dict) -> dict[str, dict]`: key `"<module>-<part>"` (both from 1) to `{"setting": str | None, "lines": [...]}`
- `make_audio.clip_file(key: str, source: dict) -> str`: the name holds a hash of the source, so a changed clip never comes from a cache
- `data/audio/<id>/manifest.json`: `{"sample": file, "clips": {key: {"file", "setting", "lines"}}}`, written last
- `validate_listening_exam.validate_exam(data: dict, filename_stem: str) -> list[str]`
- `Skill.more_prefixes: tuple[str, ...] = ()`, with `"exam"` listing `("listening",)`

- [x] Write tests on a generated valid test: valid gives `[]`; reported are a missing part, an unknown voice, one voice for both speakers, the narrator's voice in a line, a response with 21 words, a quotation not in the lines. `clip_file` changes with a text and with a voice. `load_items` finds both kinds
- [x] Run `python3 -m unittest discover -s tests/python`: the new ones fail
- [x] Implement; run again: all pass, also with `/usr/bin/python3`
- [x] Commit

### Task 2: Rules of the screen

**Files:** Modify `app/ui/js/exam/exam-core.js`. Create `tests/js/exam-listening-core.test.js`.

**Produces:** labels for the four types; `isListening(exam): boolean` (by id); `answerSeconds(part): number`; `clipFor(manifest, exam, moduleIndex, part): string | null` (file name if it was made from exactly this part); `audioReady(exam, manifest): boolean`.

- [x] Write tests: steps of a listening module carry one question each; 20 and 30 seconds; `audioReady` is false for `null`, `{}`, a missing clip, a changed text, a changed voice, a changed setting; true otherwise
- [x] Run `node --test tests/js/*.test.js`: fails; implement; passes; commit

### Task 3: Screens

**Files:** Create `app/ui/js/exam/exam-listening.js`. Modify `exam.js`, `exam-result.js`, `exam.html`, `exam.css`, `home.js`, `home.css`, `index.html`.

- [x] In `exam.js`, share the clock (`runClock`) and the choices (`choicesHtml`, `bindChoices`) and hand listening tests to `startListeningModule()`
- [x] `exam-listening.js`: start page with sample and check of the audio, clip, answering, time-out with **Next** locked for a second, **Try again** from the place it stopped
- [x] Result says on how many questions the time ran out. Home has two groups
- [x] Drive every flow of the spec's "Checks" in headless Chrome with a made-up test; drive reading as before
- [x] Commit

### Task 4: `listening_001`

- [x] Write the test; look up every fact of the two talks; validate
- [x] A fresh agent answers from the scripts alone; fix what it missed or doubted
- [x] `uv run scripts/make_audio.py`, `uv run scripts/check_audio.py`; judge every difference
- [x] `python3 scripts/update_index.py exam`; all tests; commit with the sources

### Task 5: Command, notes, pull request

- [x] `.claude/commands/new-listening-exam.md`, `docs/memory.md`, README
- [x] Release build; play a clip in the real app; all tests; independent review; draft pull request
