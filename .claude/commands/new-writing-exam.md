---
description: Generate a new TOEFL writing practice test (three tasks, 12 questions), check it, and add it to the full test with its number
---

# /new-writing-exam — add a new writing practice test

Carry out the steps below in order. The layout comes from
`docs/superpowers/specs/2026-12-25-writing-exam-design.md`. `data/exam/writing_001.json` is a
complete example of the JSON.

**Everything in the data file is written in English.**

## 1. Decide the ID and the subjects
- Take the next sequential ID (`writing_NNN`, zero-padded to 3 digits) from `data/exam/`. The title
  is `Writing Practice Test N`, `added` is today's date (YYYY-MM-DD). The times are always 6, 7 and 10
  minutes, 23 in all.
- Read the existing writing tests. Do not repeat their situations, questions or sentences.
- A claim of fact in the professor's post needs a source. Keep it for step 6.

## 2. Write the three tasks
**Build a Sentence**: 10 parts of type `sentence`.
- `prompt` is what someone says, and `reply` is a natural answer to it. The words to put in order are
  in brackets: 5 to 7 of them, one to three words each, in lower case except names and "I". The final
  mark stays outside
- Anything outside the brackets is shown from the start. Use it to rule out a second order
- `extra` holds a word that does not belong, such as another form of one that does ("was" next to
  "were"), in two or three of the ten. Otherwise it is `[]`
- Mix the structures: indirect questions, relative clauses, passives, comparisons, reported speech.
  Three to five of the ten are questions
- **Only one order may be right.** Adverbs that can move ("only", "often"), two people or things that
  can change places, and an "if" clause that can go first all give a second one.
  So do a question whose "do you" is among the words, two verbs that can both follow "who", and an
  extra word that is a bare verb ("repair")

**Write an Email**: `situation` in 30-70 words, a problem or an event from daily or campus life; an
`instruction` that says to whom; three `points` that each start with a verb; `to` (an address that ends
in `.example`) and `subject`.

**Write for an Academic Discussion**: `course` as in "a class on business"; the post of the professor
in 50-110 words, which ends with a question of opinion; two `students` with opposite positions in
35-70 words each. Leave other good arguments for the learner.

## 3. Validate
`python3 scripts/validate_writing_exam.py data/exam/writing_NNN.json`

Fix the test, not the validator, and run it again until it prints OK.

Then compare the words with the free practice test of ETS, whose text must not be copied:
`uv run scripts/check_overlap.py writing_NNN`

Rewrite every line it lists, unless nobody could ask the question in other words.

## 4. Have someone else solve it
Print the test as the learner sees it:

```bash
python3 - data/exam/writing_NNN.json <<'EOS'
import json, re, sys
sentences, email, discussion = json.load(open(sys.argv[1], encoding="utf-8"))["modules"]
for number, part in enumerate(sentences["parts"], start=1):
    words = sorted(re.findall(r"\[([^]]+)\]", part["reply"]) + part["extra"], key=str.lower)
    print(number, part["prompt"], re.sub(r"\[[^]]+\]", "____", part["reply"]), " / ".join(words), "", sep="\n")
print(json.dumps([email, discussion], indent=1, ensure_ascii=False))
EOS
```

Give the output to a fresh subagent that has not seen the file, and tell it not to open any other
file. Ask for the answer to each sentence, **every other order that is grammatical** even if it is odd,
and anything in the other two tasks that is unclear, unnatural or impossible to answer in the time.

Rewrite each sentence with a second possible order, then repeat step 3 and this step.

## 5. Update the index
`python3 scripts/update_index.py`

The home page shows a test only when all four sections with the same number are in `data/exam/`. Tell the
user which of them are still missing.
`python3 -m unittest discover -s tests/python`

The app picks up the new test without a rebuild.

## 6. Confirm and commit
- Show the user the sentences, the situation, the question of the professor, and what was changed
  because of the solver.
- After the user approves, commit, with the sources if there are any:
  `git add data/exam && git commit -m "content: add writing practice test N"`
  If a remote is configured, also push the current branch, but never `main` directly.
