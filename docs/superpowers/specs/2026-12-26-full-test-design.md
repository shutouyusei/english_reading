# Full practice test and a simpler home page

**Why:** all four sections exist, but the home page lists them as separate tests, in a crowded list.
The learner wants to take them as one test, like the real one, and a home page that is easy to read.

**Not goals:** a list for training one section, a total TOEFL score, opening old results again.

## Approaches
- **A, chosen by the learner: a full test is a row of the four existing sections**, each saved when it ends.
  The screens and the records stay as they are, and the learner can stop between two sections
- B: one large test that is saved once. Stopping after an hour would lose everything

## What is a full test
Sections with the same number: `reading_001`, `listening_001`, `writing_001` and `speaking_001` are
Practice Test 1. It is on the home page as soon as all four are in `data/exam/index.json`. There is no
extra file to keep up to date. A section without the other three is not shown (now `reading_002`).

## Going through it
- Order of the real test: Reading, Listening, Writing, Speaking, about 75 minutes
- Each section opens with its directions, and no clock runs before "Continue"
- After a section the answers are saved. The page says what comes next, without a score, like the
  real test. The learner can go on or go home
- The next section opens only after the answers were saved. If that fails, they can be saved again
- Leaving in the middle of a section loses that section only
- After Speaking one page shows the results of all four and the recordings

## Records
The rows in `exams.jsonl` stay one per section. Sections of a full test also have `run`, for example
`test_001_20261226T010203_ab12`, the same for all four. The newest run of a test is the one that the home
page shows, and "Continue" opens its first section without a row. `exam.html?id=listening_001&run=...` is
a section in a run. Without `run` a section works on its own, as before.

## Home page
- The same teal, white and large type. One block per test: its name, one button, and the four sections
  side by side, each with a line that is filled when it is done, and its result or its minutes
- The button says "Start", "Continue" or "Start again". "Start over" is a small link during a test
- The question formats are folded up at the bottom, because they are only for development
