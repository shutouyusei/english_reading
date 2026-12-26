# TOEFL Study App

A desktop app for macOS and Linux to take practice tests in the style of the 2026 TOEFL iBT. The
tests and your records stay on your computer, and the app does not need the internet.

> ⚠️ All passages, questions and explanations are AI-generated and not reviewed by an
> expert. Unofficial material, not affiliated with ETS or TOEFL.

## What it does

The home page has full practice tests: the four sections one after the other, about 75 minutes. Each
section is saved when it ends, so you can stop between two sections and continue another day.

- **Reading**: two 20-question modules in the layout of the 2026 TOEFL iBT, with 12
  minutes each
- **Listening**: two modules, 34 questions. Each recording is played once, and each
  question has its own time
- **Writing**: ten sentences to put in order, an email and a post in a class discussion,
  23 minutes. The sentences are scored. The two texts are saved, but not scored
- **Speaking**: seven sentences to repeat and an interview with four questions, about 8
  minutes. Your answers are recorded and saved, but not scored. You can listen to them at the end
- **Question formats** (folded up at the bottom): every format on its own, without a time limit and without saving. This
  is for looking at a format while it is being developed

## Run

```bash
sh app/build.sh
TOEFL_REPO_ROOT="$(pwd)" app/target/release/app_shell
```

- **macOS**: `sh app/install-macos.sh` adds `TOEFL Study.app` to `/Applications`.
  It starts the binary built here, so keep this folder where it is. Run it again after
  pulling a new version
- **Linux** (Ubuntu 24.04), install these first:
  `sudo apt install -y pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev libdbus-1-dev libxdo-dev`
- **Your records** are appended to `.jsonl` files in `~/Documents/TOEFLReading/` (macOS)
  or `~/.local/share/toefl-reading/` (Linux). The recordings of the speaking tests are in `recordings/` there
- **Microphone**: the speaking test needs it, and macOS asks once. If you said no: System Settings,
  Privacy & Security, Microphone. On Linux the speaking test was not tried and probably cannot record yet

## Audio for the listening and speaking tests

The recordings are not in this repository. Make them on your computer with
[uv](https://docs.astral.sh/uv/), once per computer and after new tests arrive:

```bash
uv run scripts/make_audio.py
```

It uses the free speech model [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0). The
first run downloads it (about 350 MB, to `~/.cache/toefl-study/`). Nothing is sent anywhere. So far
this was only tried on macOS.

## Folders

| Folder | Contents |
|---|---|
| `app/ui/` | Every screen: HTML, CSS and plain JavaScript, with no build step. In `js/`: `home/`, `exam/` (the test) and `shared/` |
| `app/src/` | Rust: the window, the requests from the screens, reading files safely and appending records |
| `data/` | `exam/`: the tests, one JSON file per section, and the list `index.json`. `audio/` is made on your computer |
| `scripts/` | Python: check a test, rebuild `index.json`, make and check audio |
| `tests/` | JavaScript and Python tests. Rust tests are next to the code |
| `docs/` | Project notes (`memory.md`) and the design documents of the test |

## Add tests

Run `/new-exam` (reading), `/new-listening-exam`, `/new-writing-exam` or `/new-speaking-exam` in Claude Code to write and check a new practice test.
Sections with the same number make one full test. It appears on the home page when all four are there.
The app picks up new files without a rebuild.

## Tests

```bash
python3 -m unittest discover -s tests/python   # content scripts
node --test "tests/js/**/*.test.js"            # screens
(cd app && cargo test)                         # Rust
```

## Licence

[MIT](LICENSE).
