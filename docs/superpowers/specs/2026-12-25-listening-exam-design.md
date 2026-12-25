# Listening practice test: design

Date: 2026-12-25. Status: waiting for approval.

## Why

The learner wants to run a real test from start to finish. Reading is done; listening is the next
section of the TOEFL iBT. The app cannot make any sound today, and the two items in
`data/listening/` (440 and 676 words) are longer than anything in the 2026 test (250 words at most).

## Goals

- A listening test of two modules, 34 questions, from start to score, on the present test screen
- Speech that sounds natural
- One finished test (`listening_001`) and a command that makes more

**Not goals:** an adaptive Module 2, a review screen with scripts and explanations, a 1-6 score,
Australian voices, the old listening screens.

**It would be a failure if** a test started and then stayed silent, if a clip could be replayed, or
if audio files ended up in Git.

## The real test

From ETS practice test 1 (page numbers 14 to 23), whose layout is copied:

| Task | Heard | Questions | Module 1 | Module 2 |
|---|---|---|---|---|
| Listen and Choose a Response | one question or statement | 1 | 8 | 8 |
| Listen to a Conversation | two speakers | 2 | 2 conversations | 1 |
| Listen to an Announcement | one speaker, 40-85 words | 2 | 1 | 1 |
| Listen to an Academic Talk | one speaker, 100-250 words | 4 | 1 | 1 |
| | | | **18 questions** | **16 questions** |

Recordings are played once. There is no way back to an earlier question. The clock shows the time
for each question. What was said is never written on the screen. A picture shows the speakers.

## Approaches

| | Good | Bad |
|---|---|---|
| **A. A free speech model makes files beforehand (chosen)** | Natural; the app only plays files | About 490 MB to install where audio is made |
| B. The same with macOS `say` | Nothing to install | Sounds mechanical |
| C. The app calls `say` during the test | No files | As B, and macOS only |

The learner heard A (Kokoro) and B side by side, including short sentences, and chose A.
The learner also decided that **audio does not go into the repository**.

## What the learner sees

1. **Home.** The list of tests has two groups, Reading and Listening.
2. **Start.** Number of questions, about how long it takes, the rules, and a **Play a sample**
   button to set the volume. If the audio is missing or out of date, the page says so, shows the
   command that makes it, and **Continue** is disabled.
3. **Listening.** The heading ("Listen to a conversation."), a simple drawing of one or two people,
   and no question. No clock, no Next, no pause. The clip starts by itself.
4. **Answering.** When the clip ends, the question and its choices appear on the right and the clock
   starts. **Next** is always available, also without an answer. At 0:00 the test goes on by itself
   and keeps what was selected. The other questions about the same clip follow without playing it
   again.
5. **Between the modules** and **Result**: as in reading. No list of questions, because there is no
   way back.

```
 TOEFL Study   Quit                                            Next
 Listening, Module 1      Question 9 of 18          0:24  Hide Timer
 ------------------------------------------------------------------
 Listen to a conversation.
                              What does the woman suggest?
        o    o                 ( ) Ask for another shift
       /|\  /|\                ( ) Call the library
       / \  / \                ( ) Practice on Tuesday
                               ( ) Turn down the job
```

**Time per question** (an estimate, shown as such on the start page): 20 seconds for a response, 30
seconds for the others. That is 14 minutes of answering plus about 6 of audio for 34 questions. ETS
gives about 29 minutes for 47, which is the same pace.

**If a clip fails during the test**, the page says so and offers **Try again**. The clock does
not run. The clip goes on from where it stopped, so nothing is heard twice.

**Links to one format** on the home page also work for listening, with the clock off and nothing
saved. They need the audio as well.

## Data

`data/exam/listening_NNN.json`, next to the reading tests:

```json
{"id": "listening_001", "title": "Listening Practice Test 1", "minutes": 20, "added": "2026-12-25",
 "modules": [{"parts": [
   {"type": "conversation", "setting": "Listen to a conversation.",
    "lines": [{"voice": "af_heart", "text": "Hey, did you hear back?"},
              {"voice": "bm_george", "text": "I did."}],
    "questions": [{"type": "Detail", "question": "", "choices": {"A": "", "B": "", "C": "", "D": ""},
                   "correct": "B", "explanation": ""}]}]}]}
```

- `type` is `response`, `conversation`, `announcement` or `talk`. A response has one line, and its one
  question has no `question` text: the heading is "Choose the best response."
- `setting` is the heading and is also read out first by a narrator, except for a response
- `minutes` is the approximate total and is only shown; modules have no `minutes`

A result goes into `exams.jsonl` in the present format. `timedOut` is true if the time ran out on any
question, and the result page then says on how many. `elapsedSec` is the time in the module,
clips included.

## Audio

`uv run scripts/make_audio.py [listening_NNN ...]` (no argument: every listening test)

- Uses Kokoro (`kokoro-onnx`, model licence Apache 2.0) on the own computer. No text is sent anywhere.
  The model is downloaded once into the user's cache folder and its checksum is checked
- Writes one MP3 per part to `data/audio/<test id>/`, all at the same loudness, and one sample clip
- `data/audio/` is in `.gitignore`
- Writes `manifest.json` last, holding the settings and lines each clip was made from. The app
  compares it with the test, so an unfinished run or a script edited later counts as "out of date"
- Makes only clips whose lines changed
- Voices: American and British, women and men, only those graded C or better by the authors of the
  model. Kokoro has no Australian voice, which the real test does have

Each computer makes its own audio. Linux should work the same way but has not been tried.

## Code

| File | Change |
|---|---|
| `scripts/make_audio.py` (new) | As above |
| `scripts/validate_listening_exam.py` (new) | Layout, word limits, known voices, two voices in a conversation, answers, quotes. Shares `validation.py` |
| `scripts/check_audio.py` (new) | Turns each clip back into text and lists the differences from the script |
| `scripts/update_index.py` | The exam index lists both kinds. The present `file_prefix` stays, because `test_content.py` uses it to find the reading tests |
| `exam-core.js` | Steps and labels for the four new types, time per question, comparison with the manifest |
| `exam-listening.js` (new) | Playing and the clock per question. Reading keeps its flow in `exam.js` |
| `exam.js`, `exam-result.js`, `home.js`, `exam.html`, `exam.css` | Section name, start page, groups, drawing |
| `.claude/commands/new-listening-exam.md` (new) | Like `/new-exam`: write, validate, have it solved by an agent that sees only the scripts, make the audio, check it |

The app in Rust should need no change: it already serves `data/` and MP3 files.

Content rules: responses 3-20 words, conversations 35-100, announcements 40-85, talks 100-250. Facts in a
talk need a source, which goes in the commit message. Topics do not repeat those of the reading tests.

## Stages

1. Data format, validator, audio script
2. Screens, tried with a short made-up test (not committed)
3. `listening_001`, solved by a fresh agent without the answers
4. `/new-listening-exam`, project notes, draft pull request

## Checks

- Tests for the new rules in `exam-core.js`, the validator and the manifest. The present tests are not
  changed, apart from additions
- The whole flow in a browser: time running out, no way back, no replay, audio missing, out of
  date and failing in the middle, failed save, and reading as before
- Sound in the real app on macOS
- Every clip turned back into text by a speech recogniser and compared with its script, because a wrong
  word would make a question unfair. This is a step of `/new-listening-exam` for every test. Differences only
  in spelling, names or numbers are judged by hand. The learner has the last word on how it sounds

## Known limits

The seconds per question are calculated, not official. The three regions of the real test are only two here.

## Left to the builder

The drawing, the wording of messages, clip file names, the pauses between lines, the loudness, and which speech recogniser.

Sources: ETS practice test 1 (<https://www.ets.org/pdfs/toefl/toefl-ibt-full-length-practice-test-1.pdf>),
the test overview (<https://www.ets.org/pdfs/toefl/toefl-ibt-test-overview.pdf>, pages 8 to 13), the 2026
blueprint (<https://www.eu.ets.org/pdfs/toefl/toefl-ibt-test-specifications-2026.pdf>), and Kokoro
(<https://huggingface.co/hexgrad/Kokoro-82M>).
