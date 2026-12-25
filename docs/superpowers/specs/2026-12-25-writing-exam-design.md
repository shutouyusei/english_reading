# Writing practice test: design

Date: 2026-12-25. Status: approved and built.

## Why

Writing is the next section of the TOEFL iBT after reading and listening. The learner wants to take
it from start to finish on the present test screen, and to have the answers saved. Claude Code will
score the email and the discussion later. **How it reaches them is left open on purpose.**

## Goals

- A writing test of three tasks, 12 questions, against the clock
- Every answer saved, complete enough to be scored later without the app
- One finished test (`writing_001`) and a command that makes more

**Not goals:** any connection to an AI, a scoring command, showing scores of written texts, a review
screen, a 1-6 score, the old writing screens and `data/writing/`.

**It would be a failure if** a text the learner wrote was lost without a word.

## The real test

From the ETS [specifications](https://www.ets.org/content/dam/ets-india/pdfs/toefl/toefl-ibt-test-specifications-2026.pdf),
the [test overview](https://www.ets.org/pdfs/toefl/toefl-ibt-test-overview.pdf) and practice test 1:

| Task | Questions | Time | Points |
|---|---|---|---|
| Build a Sentence | 10 | 6 min | 10 |
| Write an Email | 1 | 7 min | 5 |
| Write for an Academic Discussion | 1 | 10 min | 5 |

The scoring guides for the later step (0-5 points each) are
[here](https://www.ets.org/content/dam/ets-india/pdfs/toefl/writing-rubrics.pdf).

ETS gives the whole section 23 minutes and the last two tasks 7 and 10. The 6 minutes are what is left.
In Build a Sentence, words in the wrong order complete the reply to a sentence. Now and then there is
one that does not belong ("were / was").

## Approaches for the two written answers

- **A. Save now, score later in Claude Code (chosen by the learner)**
- B. An AI inside the app: scores at once, but brings back the runners and the settings screen
- C. The learner compares the text with a model answer: simple, but one's own mistakes are hard to see

## What the learner sees

```text
Home -> Start -> Build a Sentence -> break -> Email -> break -> Discussion -> Result
```

- Each task has its own clock and there is no way back to an earlier task. No clock runs in a break
- When the time is up, the answers are taken as they are
- **Build a Sentence**: words are dragged into the blanks, as in the real test ("test takers must drag the
  words into the blanks", [ETS lesson plan](https://www.ets.org/content/dam/ets-india/pdfs/toefl/toefl-ibt-lesson-plan-writing.pdf)).
  A word dropped on a filled blank changes places with the one there, and one dropped outside goes back.
  Selecting works too, which the keyboard needs: it puts a word into the first empty blank, or takes it
  out. Previous, Next and Review work as in the reading test. Going back is allowed in the same task of
  the TOEFL Essentials; for the iBT it is not confirmed
- **Email, discussion**: the task on the left and the text on the right, with a word count. The browser
  does not check or correct the spelling. Next leads to a page that shows the number of words and asks
  before submitting
- **Result**: the score of Build a Sentence, and the number of words of the two texts, "not scored"

## Data

Each task is a module, so the clock, the breaks and the result work as in the other sections.

```json
{"id": "writing_001", "title": "Writing Practice Test 1", "minutes": 23, "added": "2026-12-25",
 "modules": [
  {"minutes": 6, "parts": [{"type": "sentence", "prompt": "What was the highlight of your trip?",
    "reply": "The [tour guides] [who] [showed us around] [the] [old city] [were] fantastic.",
    "extra": ["was"]}]},
  {"minutes": 7, "parts": [{"type": "email", "situation": "", "instruction": "Write an email to ...",
    "points": ["", "", ""], "to": "", "subject": ""}]},
  {"minutes": 10, "parts": [{"type": "discussion", "course": "social studies",
    "professor": {"name": "", "text": ""}, "students": [{"name": "", "text": ""}]}]}]}
```

The words of a sentence are shown in alphabetical order. The validator refuses a sentence whose
answer is in that order.

A finished test is one row in `exams.jsonl`, like the other sections. `answers` has 12 entries: for each
sentence the list of the chosen words (`null` for an empty blank), then the two texts (`null` if
nothing was written). `score` and `total` count Build a Sentence only.
