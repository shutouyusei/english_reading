# Reading Module 2: design

Date: 2026-12-25. Status: approved and built.

## Why

A real reading section has two modules in a row. The practice test has only the first, so the
learner cannot practise the length of the section or the point where there is no way back.

## Goals and non-goals

- One run goes from Module 1 through Module 2 to one result of 40 questions
- Both existing tests get a Module 2, and `/new-exam` writes both modules
- Not in this change: adaptive difficulty, a band score, explanations, pausing and resuming

## Approaches

- **A. The same Module 2 for everyone (chosen).** 20 new questions per test. Results of the same
  test can be compared
- B. An easy and a hard Module 2, chosen by the score of Module 1. Closer to the real test, but it
  needs 40 new questions per test, 20 of them are not seen in a run, and the limit between the two
  would be a guess. It can be added later by giving a module two versions

## What the learner sees

```text
Home -> Start -> Module 1 (12 min) -> Between -> Module 2 (12 min) -> Result
```

- **Start**: "40 questions, 24 minutes", and that each module has its own time
- **Modules**: the same screens as now. Questions count from 1 to 20 in each module. The bar shows
  "Module 1" or "Module 2". Review lists only the questions of the current module
- **Between**: "Module 1 is finished. You cannot go back to it." No score. No clock runs until
  Continue. If the time ran out, it says so
- **Result**: the total of 40, the score of each module, and the score of each task type
- **Quitting** at any point saves nothing, as now. This includes the page between the modules

## Data

`minutes` and `parts` move into a list of modules. The top-level `minutes` is the sum, for the list.

```json
{"id": "reading_002", "title": "Reading Practice Test 2", "minutes": 24, "added": "2026-12-25",
 "modules": [{"minutes": 12, "parts": []}, {"minutes": 12, "parts": []}]}
```

Module 2 has the same three task types and numbers of questions as Module 1. It is a little harder:
less common words in the gaps, and more questions about inference and purpose. The word limits stay.

A result in `exams.jsonl` keeps its fields, now for all 40 questions, and gets `modules`: score,
total, time used and whether the time ran out, for each module. Earlier results stay as they are
and are shown as "of 20" on the home page.

## Code

| File | Change |
|---|---|
| `exam-core.js` | Scores over several modules |
| `exam.js` | Runs one module after the other, with the page between them |
| `exam-result.js` (new) | Result and saving, moved out so that `exam.js` stays below 400 lines |
| `home.js` | Reads the modules. Links to one format get `&module=M&part=N` (both from 0) |
| `validate_exam.py` | Checks each module with the present rules, that there are two, and that `minutes` is their sum |
| `new-exam.md` | Writes two modules and has both solved without the answers |

## Stages

1. Data format, validator, core and screens, tried with Module 1 used twice (not committed)
2. Module 2 for tests 1 and 2, each solved by a fresh agent without the answers
3. `/new-exam`, notes, and a draft pull request

## Checks

- Tests for scoring two modules and for the validator: one module only, wrong sum of minutes
- The whole flow in a browser: time-out in each module, no way back, failed save, quitting between
  the modules, an earlier 20-question result on the home page

## Known limits

The 12 minutes per module are calculated, not official. That the questions of Module 2 start from 1
again follows the layout of the ETS practice test 1.
