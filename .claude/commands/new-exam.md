---
description: Generate a new TOEFL reading practice test (two modules, 40 questions), check it, and add it to the full test with its number
---

# /new-exam — add a new reading practice test

Carry out the steps below in order. The layout comes from
`docs/superpowers/specs/2026-12-25-reading-exam-design.md` and, for the two modules,
`2026-12-25-reading-module-2-design.md` next to it. `data/exam/reading_001.json` is a complete
example of the JSON.

**Everything in the data file is written in English**, including the explanations.

## 1. Decide the ID and the topics
- Take the next sequential ID (`reading_NNN`, zero-padded to 3 digits) from `data/exam/`. The
  title is `Reading Practice Test N`, `minutes` is 24, `added` is today's date (YYYY-MM-DD).
- Read the texts of the existing tests. Do not repeat their topics, and prefer the everyday
  formats and the academic field they use least. The four texts of a test that teach something
  are about four different subjects, and each everyday format appears once.
- The texts that teach something (parts 1 and 4 of each module) must be true. Look up every date, name,
  number and result, and leave out what no source confirms. Keep the sources for step 6.

## 2. Write the two modules
Save the test as `data/exam/reading_NNN.json`. `modules` holds two modules, each with `minutes` 12
and `parts` in this order:

| Part | `type` | Text | Questions |
|---|---|---|---|
| 1 | `words` | `text`: one paragraph of 70-100 words | 10 gaps |
| 2 | `daily` | `title`, `format` and `body`: 15-200 words | 2 |
| 3 | `daily` | the same, in another format | 3 |
| 4 | `academic` | `title` and `body`: 150-210 words, 2-4 paragraphs separated by `\n\n` | 5 |

Module 2 is a little harder than Module 1: less common words in the gaps, and more questions about
inference and purpose. The lengths stay the same.

**Complete the Words.** Write the paragraph first, then cut it.
- The first sentence stays whole. From the second sentence on, every second word loses its second
  half, until ten are cut; go on to the third word only to spare a name or a rare word. The rest
  of the paragraph stays whole.
- A gap is written in place, `mi[ght]`: the letters shown, then the missing ones. A word with an
  odd number of letters loses the longer half (`wh[ich]`, `a[nd]`).
- Only one word may fit each gap. The screen shows the first letters and the number of missing
  ones, so check for others of the same length: "Towns that sold salt grew ri__" takes both
  'rich' and 'rice'. If two fit, change the sentence.

**Read in Daily Life.** `format` is `notice`, `email`, `post` or `message`. An email starts with
`To:` and `From:` lines. A message is a short exchange: name and time, then the text.

**Read an Academic Passage.** Clear first-year university English that needs no knowledge of the
field.

**Questions.** Four choices, one of them right.
- `type` is one of Main Idea / Factual / Negative Factual / Inference / Vocabulary / Rhetorical
  Purpose. Use at least four different types in part 4 of Module 1, and three in Module 2.
- The text alone must settle the answer. Someone who knows the topic but has not read the text
  should not be able to pick it.
- Wrong choices use ideas from the text and are clearly wrong on a second look. The right one must
  not stand out by its length or by repeating the text word for word.
- Nothing else gives the answer away: neither the title of the text nor the wording of another
  question.
- Spread `correct` over A-D (the same letter at most 4 times in a module).
- `explanation` gives the evidence and says why the tempting choices are wrong. Double quotes
  ("...") always mean the exact words of the text; use single quotes for anything else.

## 3. Validate
`python3 scripts/validate_exam.py data/exam/reading_NNN.json`

Fix the test, not the validator, and run it again until it prints OK.

Then compare the words with the free practice test of ETS, whose text must not be copied:
`uv run scripts/check_overlap.py reading_NNN`

Rewrite every line it lists, unless nobody could ask the question in other words.

## 4. Have someone else solve it
The validator cannot see a second right answer. Print each module without its
answers, with 0 for the first and 1 for the second:

```bash
python3 - data/exam/reading_NNN.json 0 <<'EOF'
import json, re, sys
for part in json.load(open(sys.argv[1], encoding="utf-8"))["modules"][int(sys.argv[2])]["parts"]:
    print(f"\n## {part['type']}: {part.get('title', '')}\n")
    print(re.sub(r"\[([a-z]+)\]", lambda gap: "_" * len(gap[1]), part.get("text") or part["body"]))
    for question in part.get("questions", []):
        print("", question["question"], *(f"{key}. {text}" for key, text in question["choices"].items()), sep="\n")
EOF
```

Give each output to its own fresh subagent that has not seen the file, and tell it not to open any
other file. Ask for its 20 answers, every other word that fits a gap, every other choice that could be
defended, and any sentence that is wrong or unnatural.

Compare the answers with the key. Rewrite each question it missed or doubted unless the text
clearly settles it, then repeat step 3. After larger changes, repeat this step with a new subagent.

## 5. Update the index and look at it
`python3 scripts/update_index.py`

The home page shows a test only when all four sections with the same number are in `data/exam/`. Tell the
user which of them are still missing.
`python3 -m unittest discover -s tests/python`

The app picks up the new test without a rebuild.

## 6. Confirm and commit
- Show the user the topics of the eight parts, the question types, and what the solver got wrong and
  what was changed because of it.
- After the user approves, commit with the sources of the facts in the message:
  `git add data/exam && git commit -m "content: add reading practice test N" -m "Sources: ..."`
  If a remote is configured, also push the current branch, but never `main` directly.
