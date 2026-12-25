# App-only cleanup — design

Date: 2026-12-25. Status: approved in conversation.

## Why

The project should be easy to manage before the next feature (running one full practice
test from start to finish) is built. Everything that is not needed to solve problems, keep
records and read results inside the desktop app goes away for now.

## Decisions

| Topic | Decision |
|---|---|
| Public site | Removed. GitHub Pages is disabled (it was `main`, `/docs`, legacy build) |
| Anki | Removed (button, settings, native bridge, Rust client). Word notes stay |
| AI in the app | Removed: grading, summary analysis, study advice, problem generation, provider settings, API keys. How to bring AI back is decided later |
| Past AI results | Still shown. Rows already in `essays.jsonl` and `summaries.jsonl` are read as before |
| New problems | Made in Claude Code with `/new-passage`, `/new-listening`, `/new-writing` |
| Learner records | Files in the data directory are not touched, and their format does not change |

## Layout

- `app/ui/`: every screen, script and style
- `app/src/`: the Rust program (was `app-shell/` and `core/`)
- `data/`: problems (was `docs/data/`)
- `docs/`: design documents only

## Approaches considered

1. **Remove AI from the app (chosen).** Most code and the only non-JSON dependency of
   `core/` go away. Cost: no one-click grading inside the app for now.
2. Keep three providers and build a better connection screen. Rejected: about 86% of
   `core/` served AI, for two gradings and one summary analysis on record.
3. Keep every provider and only split the large files. Rejected: nothing less to manage.

## Not in this change

- The full practice test
- Any AI integration, inside or outside the app
- Listening audio, which still does not work
- Re-enabling the listening and writing rows on the dashboard

The last commit that contains the removed AI code is `bd96489`.
