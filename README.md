<div align="center">

<img src="docs/images/icon.png" width="120" alt="">

# TOEFL Study

**A full TOEFL iBT practice test, on your own computer.**

[![License: MIT](https://img.shields.io/badge/license-MIT-086a6d)](LICENSE)
![macOS | Linux](https://img.shields.io/badge/platform-macOS%20%7C%20Linux-086a6d)
![Built with Rust](https://img.shields.io/badge/built%20with-Rust-086a6d?logo=rust&logoColor=white)

<img src="docs/images/demo.gif" width="800" alt="A practice test from start to finish: filling in letters, answering a conversation, dragging words into a sentence, and repeating sentences about a picture">

</div>

## Features

- **All four sections** in the 2026 format, about 75 minutes
- **Feels like test day**: one task on the screen, a clock, and recordings that play only once
- **Stop and continue**: every section is saved when you finish it
- **Private**: no account, no ads, and your answers never leave your computer

| Reading | Listening |
|:---:|:---:|
| <img src="docs/images/reading.png" alt="An academic passage with a question"> | <img src="docs/images/listening.png" alt="A question about a conversation"> |
| **Writing** | **Speaking** |
| <img src="docs/images/writing.png" alt="Words to drag into a sentence"> | <img src="docs/images/speaking.png" alt="A picture with the pond in colour, and the time to answer"> |

Reading, Listening and Build a Sentence are scored. Your essays and recordings are saved for you to review.

## Quick start

You need [Rust](https://rustup.rs) and [uv](https://docs.astral.sh/uv/). On macOS:

```bash
git clone https://github.com/shutouyusei/english_reading.git
cd english_reading
uv run scripts/make_audio.py   # makes the voices, once (downloads about 350 MB)
sh app/install-macos.sh        # adds TOEFL Study to your Applications
```

Keep the folder: the app runs from it.

<details>
<summary><b>Linux</b></summary>

<br>

On Ubuntu 24.04. The speaking section was not tried on Linux and probably cannot record yet.

```bash
sudo apt install -y pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev libsoup-3.0-dev \
  libjavascriptcoregtk-4.1-dev libdbus-1-dev libxdo-dev
uv run scripts/make_audio.py
sh app/build.sh
TOEFL_REPO_ROOT="$(pwd)" app/target/release/app_shell
```

</details>

<details>
<summary><b>Where are my answers?</b></summary>

<br>

In `~/Documents/TOEFLReading/` on macOS and `~/.local/share/toefl-reading/` on Linux. Results and essays are
in `exams.jsonl`, and your voice is in `recordings/`.

</details>

<details>
<summary><b>The microphone does not work</b></summary>

<br>

macOS asks once. If you said no, allow it in System Settings, Privacy & Security, Microphone.

</details>

## Make your own tests

Every test is a JSON file in [`data/exam/`](data/exam). With [Claude Code](https://claude.com/claude-code), four commands
write and check a new one:

`/new-exam` (reading) · `/new-listening-exam` · `/new-writing-exam` · `/new-speaking-exam`

Four sections with the same number become one test on the home page.

## Development

Plain JavaScript in `app/ui/`, a small Rust window in `app/src/`, and Python scripts in `scripts/`. No build step for the screens.

```bash
node --test "tests/js/**/*.test.js"
python3 -m unittest discover -s tests/python
(cd app && cargo test)
```

## Good to know

All questions are AI-generated and were not reviewed by an expert. This is unofficial material, not affiliated with
or endorsed by ETS. TOEFL iBT is a trademark of ETS.

The voices come from [Kokoro](https://huggingface.co/hexgrad/Kokoro-82M) (Apache 2.0) and are made on your computer.

[MIT License](LICENSE)
