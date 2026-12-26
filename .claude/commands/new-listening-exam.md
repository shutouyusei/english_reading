---
description: Generate a new TOEFL listening practice test (two modules, 34 questions), check it, make its audio, and add it to the full test with its number
---

# /new-listening-exam — add a new listening practice test

Carry out the steps below in order. The layout comes from
`docs/superpowers/specs/2026-12-25-listening-exam-design.md`. `data/exam/listening_001.json` is a
complete example of the JSON.

**Everything in the data file is written in English**, including the explanations.

## 1. Decide the ID and the topics
- Take the next sequential ID (`listening_NNN`, zero-padded to 3 digits) from `data/exam/`. The title
  is `Listening Practice Test N`, `minutes` is 20, `added` is today's date (YYYY-MM-DD).
- Read the existing listening and reading tests. Do not repeat their topics or situations. The two
  talks are about two different fields: history, art and music, life science, physical science,
  business, social science.
- The talks must be true. Look up every date, name, number and result, and leave out what no source
  confirms. Keep the sources for step 7.

## 2. Write the two modules
Save the test as `data/exam/listening_NNN.json`. The parts of a module, in this order:

| `type` | How many | Words | Lines | Questions |
|---|---|---|---|---|
| `response` | 8 | 3-20 | 1 | 1 |
| `conversation` | Module 1: 2, Module 2: 1 | 35-100 | two speakers | 2 |
| `announcement` | 1 | 40-85 | 1 | 2 |
| `talk` | 1 | 100-250 | 1 | 4 |

Module 2 is a little harder: more indirect answers, idioms and questions about purpose. The lengths
stay the same.

**Spoken language.** The learner hears it once. Use contractions, short sentences and the small words
of real talk ("Now,", "So,", "Honestly,"). No brackets, dashes, abbreviations or symbols, and numbers
as words ("nineteen seventy-four"), because the speech model misreads them.

**Voices.** Take them from `VOICES` in `scripts/make_audio.py`, never the narrator's. Use American and
British, women and men, and different ones for the two people in a conversation. A question may say
"the woman" or "the man" only if the voice fits (`af_`, `bf_` women; `am_`, `bm_` men).

**`setting`** is the heading, and the narrator reads it: "Listen to a conversation.", "Listen to a talk
in a biology class." It must not give an answer away. A response has none.

**Responses.** The type is `Response` and `question` is empty. The right choice is often indirect ("I
have a shift at the bookstore."). The wrong ones repeat a word or a sound, or answer another question.
Read each wrong one as an evasive, joking or annoyed reply: if it could be one, change it.

**The other questions.** `type` is Main Idea / Detail / Inference / Purpose / Function / Prediction. The
first question about a talk is a Main Idea. Ask for nothing that nobody could remember after one
hearing. The rules for choices and explanations are those of `/new-exam`: one right answer, settled by
the recording alone, that does not stand out; double quotes only for words that are really said.
- The right choice is the longest one in about a quarter of the questions, not more
- Spread `correct` over A-D (the same letter at most 6 times in a module)

## 3. Validate
`python3 scripts/validate_listening_exam.py data/exam/listening_NNN.json`

Fix the test, not the validator, and run it again until it prints OK.

Then compare the words with the free practice test of ETS, whose text must not be copied:
`uv run scripts/check_overlap.py listening_NNN`

Rewrite every line it lists, unless nobody could ask the question in other words.

## 4. Have someone else solve it
Print each module without its answers, with 0 for the first and 1 for the second:

```bash
python3 - data/exam/listening_NNN.json 0 <<'EOF'
import json, sys
for part in json.load(open(sys.argv[1], encoding="utf-8"))["modules"][int(sys.argv[2])]["parts"]:
    print(f"\n## {part.get('setting', 'Choose the best response.')}\n")
    print(*(f"{line['voice'][1].upper()}: {line['text']}" for line in part["lines"]), sep="\n")
    for question in part["questions"]:
        print("", question["question"], *(f"{key}. {text}" for key, text in question["choices"].items()), sep="\n")
EOF
```

Give each output to its own fresh subagent that has not seen the file, and tell it not to open any
other file. Ask for its answers, every other choice that could be defended, every question that can be
answered without the recording, and any sentence that is wrong or unnatural.

Compare the answers with the key. Rewrite each question it missed or doubted unless the recording
clearly settles it, then repeat step 3. After larger changes, repeat this step with a new subagent.

## 5. Make the audio and check it
```
uv run scripts/make_audio.py listening_NNN
uv run scripts/check_audio.py listening_NNN
```
The second command turns the clips back into text and lists the differences. Other spellings of names
and numbers are fine. Where a word is really misread, reword the sentence and run both again. The
audio stays on this computer and is not committed.

## 6. Update the index
`python3 scripts/update_index.py`

The home page shows a test only when all four sections with the same number are in `data/exam/`. Tell the
user which of them are still missing.
`python3 -m unittest discover -s tests/python`

The app picks up the new test without a rebuild.

## 7. Confirm and commit
- Show the user the topics, the question types, what the solvers got wrong and what was changed
  because of it, and which clips to listen to.
- After the user approves, commit with the sources of the facts in the message:
  `git add data/exam && git commit -m "content: add listening practice test N" -m "Sources: ..."`
  If a remote is configured, also push the current branch, but never `main` directly.
