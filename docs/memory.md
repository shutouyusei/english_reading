# Project memory

Read this at the start of a session. Update it on major decisions.

## Current state (2026-12-25)

- Desktop app only. No public site, no Anki, no AI calls inside the app
  (design: `superpowers/specs/2026-12-25-app-only-design.md`)
- Reading works end to end. Writing and listening are switched off on the dashboard
  (`disabled: true` in `app/ui/js/home/dashboard.js`). Speaking does not exist

## Decisions

- **AI comes back later, if at all.** The removed code (Claude, Gemini and `agy` runners,
  prompts, settings screen) is in git at `bd96489`
- **One Rust program.** `app-shell/` and `core/` were merged into `app/`. The binary keeps the
  name `app_shell`, because macOS stores the settings of the screens under that name
- **Records are append-only** and their format must stay readable. `essays.jsonl` and
  `summaries.jsonl` still hold grade and analysis rows from the time the app had AI
- Everything new in the repository is written in English. Design documents from before
  2026-12-25 contain Japanese and stay as they are

## Next

- A mode that runs one full practice test from start to finish. Not designed yet

## Pitfalls

- `app/ui/js/shared/native-ipc-shim.js` must not replace `window.webkit`: on macOS that breaks
  wry's own channel and recurses forever
- Documents under `docs/superpowers/` from before 2026-12-25 use the old paths
  (`docs/data/` is now `data/`, `docs/js/` is now `app/ui/js/`, `app-shell/` and `core/` are
  now `app/`)
- The binary and `app/ui/` must match, so rebuild after pulling (`sh app/build.sh`)
