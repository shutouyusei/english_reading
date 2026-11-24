# TOEFL Study App

Practice for the TOEFL in two forms:

- **Public site** (reading only): https://shutouyusei.github.io/english_reading/
- **Local app** for macOS and Linux: reading, listening and writing, with a dashboard
  that analyses your results

> ⚠️ All passages, questions and explanations are AI-generated and not reviewed by an
> expert. Unofficial material, not affiliated with ETS or TOEFL.

## What it does

- **Reading**: solve a passage in the real test layout, then study it. Click any word for
  an English note (etymology, definition, role in the passage) and add it to Anki
- **Writing**: email and academic discussion tasks, graded by Claude or Gemini (configurable via `llm.json` or environment variables)
- **Listening**: sets can be opened and their scripts studied. **Audio does not work yet**
- **Dashboard**: sets done and average score per section, where you lose points by
  question type, a set to do next, and written AI study advice on request
- **Speaking**: not built yet

## Run the local app

```bash
bash app-shell/build.sh
TOEFL_REPO_ROOT="$(pwd)" app-shell/target/release/app_shell
```

- **macOS**: `sh app-shell/install-macos.sh` adds `TOEFL Study.app` to `/Applications`.
  It starts the binary built here, so keep this folder where it is
- **Linux** (Ubuntu 24.04), install these first:
  `sudo apt install -y pkg-config libgtk-3-dev libwebkit2gtk-4.1-dev libsoup-3.0-dev libjavascriptcoregtk-4.1-dev libdbus-1-dev libxdo-dev`
- **Grading and advice** default to Claude Code (`claude` CLI, logged in; set `TOEFL_CLAUDE_BIN` if not on PATH). To use **Gemini** (or switch between multiple providers), copy `docs/llm.example.json` to `~/Documents/TOEFLReading/llm.json` (macOS) or `~/.local/share/toefl-reading/llm.json` (Linux) — see [AI provider configuration](#ai-provider-configuration) below
- **Your records** are appended to `.jsonl` files in `~/Documents/TOEFLReading/` (macOS)
  or `~/.local/share/toefl-reading/` (Linux)

### AI provider configuration

Click **AI Settings** in the top bar of the app to switch between **Antigravity (`agy`)**, **Gemini API**, and **Claude CLI**, enter your Gemini API key (if using Gemini API), test the connection, and save. On macOS, API keys entered in the app are stored encrypted in **macOS Keychain** (not plaintext in `llm.json`), and non-secret settings are saved to `~/Documents/TOEFLReading/llm.json` (`~/.local/share/toefl-reading/llm.json` on Linux, mode `0600`).

You can also edit `llm.json` by hand (or point `TOEFL_LLM_CONFIG` to any JSON file). Define multiple named profiles in `providers`, pick one with `active`, and optionally override per task (`tasks.grade`, `tasks.advise`, `tasks.generate`). See [`docs/llm.example.json`](docs/llm.example.json) for a full template.

Supported provider `type` values:

| `type` | How it connects | Key settings / env vars |
|---|---|---|
| `claude_cli` *(default)* | Local Claude Code `claude -p` subprocess | `binary` / `TOEFL_CLAUDE_BIN`, `model` |
| `agy_cli` | Local Antigravity CLI (`agy --print --output-format json`) | `binary` / `TOEFL_AGY_BIN`, `model` |
| `gemini_api` | Gemini Developer REST API (`generativelanguage.googleapis.com`) | `api_key` or `api_key_env` (default `GEMINI_API_KEY` / `GOOGLE_API_KEY`), `model` (default `gemini-3.8-flash`) |
| `gemini_cli` | Local Gemini CLI (`gemini -p "" --output-format json`) | `binary` / `TOEFL_GEMINI_BIN`, `model`, `use_system_md` (default `true`) |
| `gemini_vertex` | Google Cloud Vertex AI REST API | `project` / `GOOGLE_CLOUD_PROJECT`, `location` (default `us-central1` or `global`), `auth` (`auto`, `gcloud`, `bearer`, `api_key`) |
| `openai_compatible` | OpenAI Chat Completions HTTP API (defaults to Gemini's OpenAI endpoint) | `base_url` / `TOEFL_OPENAI_BASE_URL`, `api_key` / `TOEFL_OPENAI_API_KEY` / `GEMINI_API_KEY`, `model` |

Quick env-only switch (no `llm.json` needed):

```bash
TOEFL_LLM_PROVIDER=gemini_api GEMINI_API_KEY="..." TOEFL_REPO_ROOT="$(pwd)" app-shell/target/release/app_shell
TOEFL_LLM_PROVIDER=gemini_cli TOEFL_REPO_ROOT="$(pwd)" app-shell/target/release/app_shell
```

You can also override per task with `TOEFL_LLM_GRADE_PROVIDER` and `TOEFL_LLM_ADVISE_PROVIDER`, or override the model with `TOEFL_LLM_MODEL` / `TOEFL_GEMINI_MODEL`.

## Run the public site locally

```bash
python3 -m http.server 8000 -d docs    # then open http://localhost:8000/
```

To add Anki cards from the public site, allow `https://shutouyusei.github.io` in
AnkiConnect's `webCorsOriginList`
([setup guide](https://shutouyusei.github.io/english_reading/guide.html#anki)).

## Add questions

- **In the app** (works with **Gemini API** or **Claude CLI**): open **Reading**, **Writing**, or **Listening** and click **+ Make Problem**. The app generates the problem, runs the validator scripts (`scripts/validate_*.py`), saves the JSON under `docs/data/`, and refreshes `index.json` automatically.
- **In Claude Code**: you can also run `/new-passage`, `/new-listening`, or `/new-writing`. The app picks up new files without a rebuild.

## Tests

```bash
python3 -m unittest discover -s tests/python   # content scripts
node --test "tests/js/**/*.test.js"            # screens
(cd core && cargo test)                        # Rust core
(cd app-shell && cargo test)                   # Rust app shell
```

## Contributing

Improvements are welcome as pull requests to this repository.

## Licence

[MIT](LICENSE). The common-words list in `scripts/common_words.txt` comes from
[google-10000-english](https://github.com/first20hours/google-10000-english).
