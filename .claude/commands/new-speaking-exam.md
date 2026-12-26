---
description: Generate a new TOEFL speaking practice test (two tasks, 11 questions), check it, make its audio, and add it to the full test with its number
---

# /new-speaking-exam — add a new speaking practice test

Carry out the steps below in order. The layout comes from
`docs/superpowers/specs/2026-12-25-speaking-exam-design.md`. `data/exam/speaking_001.json` is a
complete example of the JSON.

**Everything in the data file is written in English.**

## 1. Decide the ID and the subjects
- Take the next sequential ID (`speaking_NNN`, zero-padded to 3 digits) from `data/exam/`. The title
  is `Speaking Practice Test N`, `minutes` is 8, `added` is today's date (YYYY-MM-DD).
- Read the existing speaking tests. Do not repeat their situations or questions.

## 2. Write the two tasks
**Listen and Repeat**: 7 parts of type `repeat`. The first has a `setting`, which the narrator reads:
"This is your first day as ... Your manager says each sentence once. Say it after her."
- The situation is in academic or campus life, and one person says all seven sentences
- They get longer, from 4-6 words to 14-16, and more complex: first a single clause, at the end a
  relative clause, a condition or a passive
- Each one must make sense alone and be remembered after one hearing. No names, numbers or lists of
  more than three things

**Take an Interview**: 4 parts of type `interview`. The first has a `setting`: who
asks, what about, and that the learner answers each question aloud.
- 20 to 65 words each. The interviewer reacts in a word or two ("Great."), gives a thought or two
  sides, and asks. The questions belong to one subject
- The first asks about the learner's own experience, the second about a preference, the third for an
  opinion, the fourth for an opinion on a wider matter with "Why or why not?"
- Anyone can answer without special knowledge and speak about it for 45 seconds

Use contractions and short sentences. No brackets, dashes, abbreviations or symbols, because the
speech model misreads them. Take the voices from `VOICES` in `scripts/make_audio.py`, one per task and
not the narrator's. "She" and "he" in the `setting` must fit (`af_`, `bf_` women; `am_`, `bm_` men).

## 3. Draw the picture
`data/exam/speaking_NNN.svg` shows the whole place of the sentences, seen a little from above. Look at
`speaking_001.svg` first, in grey and in colour. Draw it yourself; never copy a picture of ETS.
- `viewBox="0 0 600 480"`, only shapes (`path`, `rect`, `circle` ...), no text, `style` or links
- Everything has a grey `fill`. What a sentence is about is a `<g data-spot="rose-garden">`, and its
  shapes also have `data-color`, the fill when it is their turn
- Each `repeat` part names its groups in `spots`, one or two. Each sentence has other ones
- The picture and the sentences agree: what is "on your left" is on the left, seen from the entrance
- Turn it into a PNG, once as it is and once with every `data-color`, and look at both

## 4. Validate
`python3 scripts/validate_speaking_exam.py data/exam/speaking_NNN.json`

Fix the test, not the validator, and run it again until it prints OK.

Then compare the words with the free practice test of ETS, whose text must not be copied:
`uv run scripts/check_overlap.py speaking_NNN`

Rewrite every line it lists, unless nobody could ask the question in other words.

## 5. Have someone else read it
Give the file to a fresh subagent. Ask for every sentence that is unnatural, hard to say or hard to
remember, every question that is unclear, too narrow or answered in ten seconds, and any jump between
the questions. Rewrite what it finds and repeat step 4.

## 6. Make the audio and check it
```
uv run scripts/make_audio.py speaking_NNN
uv run scripts/check_audio.py speaking_NNN
```
The second command turns the clips back into text and lists the differences. Where a word is really
misread, reword the sentence and run both again. The audio stays on this computer and is not committed.

## 7. Update the index
`python3 scripts/update_index.py`

The home page shows a test only when all four sections with the same number are in `data/exam/`. Tell the
user which of them are still missing.
`python3 -m unittest discover -s tests/python`

The app picks up the new test without a rebuild.

## 8. Confirm and commit
- Show the user the picture, the sentences, the questions and what was changed because of the reader.
- After the user approves:
  `git add data/exam && git commit -m "content: add speaking practice test N"`
  If a remote is configured, also push the current branch, but never `main` directly.
