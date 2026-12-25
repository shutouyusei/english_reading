# TOEFL Study App

A desktop app for macOS and Linux to practise for the TOEFL. Problems and your records stay
on your computer. The only thing that needs the internet is the link from a word to the
Cambridge Dictionary.

> ⚠️ All passages, questions and explanations are AI-generated and not reviewed by an
> expert. Unofficial material, not affiliated with ETS or TOEFL.

## What it does

- **Practice test**: one 20-question module of the 2026 TOEFL iBT reading section in the layout
  of the real test, with a 12-minute limit. The result shows the score for each task type
- **Home page**: complete the word "Start", as in the test, or select the Start button
- **Question formats**: every format on its own, without a time limit and without saving. This
  is for looking at a format while it is being developed

The screens of earlier versions (long reading passages with word notes and a summary mode,
listening, writing) are still in `app/ui/`, but the home page no longer links to them.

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
  or `~/.local/share/toefl-reading/` (Linux)

## Folders

| Folder | Contents |
|---|---|
| `app/ui/` | Every screen: HTML, CSS and plain JavaScript, with no build step. `js/` has one folder per section, and `js/shared/` for the rest |
| `app/src/` | Rust: the window, the requests from the screens, reading files safely and appending records |
| `data/` | The problems, one JSON file each, plus an `index.json` per section |
| `scripts/` | Python: check a problem file and rebuild `index.json` |
| `tests/` | JavaScript and Python tests. Rust tests are next to the code |
| `docs/` | Project notes (`memory.md`) and past design documents |

## Add problems

There is no command for practice tests yet: add a file to `data/exam/` and check it with
`scripts/validate_exam.py`.
For the earlier screens, run `/new-passage`, `/new-listening` or `/new-writing` in Claude Code.
The app picks up new files without a rebuild.

## Tests

```bash
python3 -m unittest discover -s tests/python   # content scripts
node --test "tests/js/**/*.test.js"            # screens
(cd app && cargo test)                         # Rust
```

## Licence

[MIT](LICENSE). The common-words list in `scripts/common_words.txt` comes from
[google-10000-english](https://github.com/first20hours/google-10000-english).
