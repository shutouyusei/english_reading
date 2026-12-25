# Reading practice test: design

Date: 2026-12-25. Status: approved in conversation (stages 1 to 4 first).

## Why

The learner wants to run a real test from start to finish. The TOEFL iBT changed in January
2026, and the 450-500 word passages in `data/reading/` no longer match it. The first step is
one module of the new reading section: start, time limit, result.

## What one module looks like

Taken from the ETS full-length practice test 1, whose two reading modules share this layout.

| Questions | Task | Content |
|---|---|---|
| 1-10 | Complete the Words | One paragraph. From the second sentence on, every second word (now and then every third) has lost its second half, until ten are missing |
| 11-15 | Read in Daily Life | Two everyday texts, with 2 and 3 questions |
| 16-20 | Read an Academic Passage | One passage of up to about 200 words, 5 questions |

The time limit is 12 minutes. ETS gives about 27-30 minutes for 50 questions, so this is a
calculated value for 20 questions, not an official one.

## Decisions

- The feature is called **exam** in files and code, because `tests/` already means code tests
- A separate screen (`app/ui/exam.html`), not an extension of `reader.js`, which is built
  around one passage. Writing and the other sections can later be added as new part types
- A missing half is written in place: `mi[ght]`. The gap and its answer come from the same text
- The screen follows the real test. The bar, its colours and the order of the buttons (Review,
  Previous, Next at the top right, the time below) come from the ETS sample test; the paragraph
  across the whole window, the grey gaps, and text left with choices right come from the pictures
  in the ETS test overview. The sample was not followed as far as a question, so which buttons
  show there is assumed. Volume and Help are left out because they would do nothing
- The result is only the score for each task type. Explanations are kept in the data but not shown
- `exam.html?id=...&part=N` shows one part without time or saving, for development
- The home page uses the colours and parts of the test. Its one large element is "St___", which
  follows the rule of Complete the Words: typing "art", Enter, a click on the word or the Start
  button opens the test. The coloured field then closes into the bar of the test; when the system asks
  for reduced motion, the page changes without that movement
- Questions may be left empty. A last step lists what is unanswered before submitting
- At 0:00 the answers are submitted as they are
- Results are appended to a new file, `exams.jsonl`. Existing record files are not touched
- No estimated band score: 20 questions made here cannot support one

## Stages

1. One module of questions and a validator
2. Exam screen with Complete the Words
3. The multiple-choice parts
4. Time limit, automatic submission, result, saving. **Stop here and let the learner try it**
5. Entry on the home page. Done together with the first feedback: the home page now has only the
   practice test and the list of question formats
6. `/new-exam` command for more modules

## Not in this change

Module 2, adaptive difficulty, the other sections.

Sources: ETS practice test 1
(<https://www.ets.org/pdfs/toefl/toefl-ibt-full-length-practice-test-1.pdf>) and the 2026
blueprint (<https://www.eu.ets.org/pdfs/toefl/toefl-ibt-test-specifications-2026.pdf>). Layout:
the test overview (<https://www.ets.org/pdfs/toefl/toefl-ibt-test-overview.pdf>, pages 5 to 8) and
the interactive sample (<https://www.ets.org/toefl/test-takers/ibt/prepare/sample-test.html>).
