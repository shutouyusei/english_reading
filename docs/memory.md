# Project memory

Read this at the start of a session. Update it on major decisions.

## Current state (2026-12-26)

- Desktop app only. No public site, no Anki, no AI calls inside the app
- The home page has only full practice tests: the four sections with the same number, one after the other,
  each saved on its own with the same `run` (`superpowers/specs/2026-12-26-full-test-design.md`). `reading_002`
  waits for the other three. Folded up below: every question format on its own, for development
- The sections run in `app/ui/exam.html`
  (design and stages: `superpowers/specs/2026-12-25-reading-exam-design.md`, `2026-12-25-reading-module-2-design.md`,
  `2026-12-25-listening-exam-design.md`, `2026-12-25-writing-exam-design.md` and
  `2026-12-25-speaking-exam-design.md`)
- The practice test is the only feature. The earlier screens (long reading passages with word notes and
  summary training, listening, writing), their problems and commands, and all documents from before the
  practice test were removed on 2026-12-26. The last commit with them is `f7b44c3`

## Decisions

- **The app is called Eigo.** It was "TOEFL Study" until 2026-12-26. ETS does not allow its trademarks in
  the name of a product (<https://www.ets.org/legal/trademarks.html>), so TOEFL only appears in descriptions, with the
  notice on the home page and in the README. The data folder, `TOEFL_REPO_ROOT` and the model cache keep
  their old names, so that nothing on the learner's computer is lost
- **No sentences of ETS**, not even directions. `scripts/check_overlap.py` compares a test and the screens with the
  free practice test
- **AI comes back later, if at all.** The removed code (Claude, Gemini and `agy` runners,
  prompts, settings screen) is in git at `bd96489`
- **One Rust program.** `app-shell/` and `core/` were merged into `app/`. The binary keeps the
  name `app_shell`, because macOS stores the settings of the screens under that name
- **The 2026 TOEFL iBT is the target.** Its longest text has about 200 words
- **The practice test copies the layout of the real one**: buttons at the top right, time below
  them, one task in the whole window. Sources are in the design document
- **The home page is the list of full practice tests**, simple and in the colours of the test
  (variables at the top of `app/ui/exam.css`). The learner found the list of single sections ugly and does not
  want a mode for training one section yet. A version where "Start" was a word to complete, with an
  animation, was judged too elaborate (`6e187e6`)
- **New practice tests come from `/new-exam`.** A fresh agent solves each one without the answers,
  because the validator cannot see a second right answer. Facts need a source, which goes in the
  commit message
- **No explanations after a test for now.** They stay in the JSON files (the validator asks for
  them) and the answers are saved, so a review screen can come back
- **Audio is never committed.** Kokoro makes it on each computer (`uv run scripts/make_audio.py`). The
  learner chose it over macOS `say` after hearing both. The app starts a listening test only if
  `data/audio/<id>/manifest.json` matches the test
- **Speaking answers are only saved too**, as files in `recordings/<run>/` next to `exams.jsonl`. No page
  for testing the microphone: the learner did not want one, so the test screen warns about silence
- **The email and the discussion are only saved** (the last two `answers` of a `writing_NNN` row in
  `exams.jsonl`). The learner wants Claude Code to score them later, and to leave the connection to an
  AI open until then. The ETS scoring guides are linked in the design document
- **No worktrees**: work on a branch in the main checkout
- **Records are append-only** and their format must stay readable. The data directory of the learner
  still holds files of the removed screens (`attempts.jsonl`, `essays.jsonl`, `summaries.jsonl`, `listening.jsonl`,
  `audio/`). The app no longer reads them. Never delete them
- Everything in the repository is written in English
- **Design documents stay, plans do not**: a plan is deleted when its work is merged

## Next

- Linux: turn on `enable-media-stream` in WebKitGTK (wry does not), or the speaking test cannot record
- Scoring the written texts and the recordings. Module 2 is the same for everyone; an easy and a hard version could be added

## Pitfalls

- `app/Info.plist` is built into the binary for the microphone text. It must not get a
  `CFBundleIdentifier`: macOS would look for the settings of the screens under another name
- Open the microphone without echo cancellation: that mode is made for calls and changes other sounds
- Never mute a clip to test the real app quietly: WebKit pauses a muted one when the window is hidden.
  Use a low volume
- Set the position of an `<audio>` only after `loadedmetadata`. Set earlier, the clip starts at 0
- `app/ui/js/shared/native-ipc-shim.js` must not replace `window.webkit`: on macOS that breaks
  wry's own channel and recurses forever
- The binary and `app/ui/` must match, so rebuild after pulling (`sh app/build.sh`)
- On macOS 26 another process can put the arrow back on each mouse move, while WebKit sets the
  hand only once. `app/src/cursor.rs` sets the wanted cursor again after each move. Which process
  it is was not proven (WezTerm is the main suspect). Tried without success: CSS, cursor rects,
