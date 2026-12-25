# Speaking practice test: design

Date: 2026-12-25. Status: approved and built.

## Why

Speaking is the last section of the TOEFL iBT that the app does not have. As with writing, the learner
wants to take it from start to finish and to have the answers saved. Claude Code may score them later.

## Goals

- A speaking test of two tasks, 11 questions, whose answers are recorded and saved
- Hearing one's own answers next to the sentences and questions at the end
- One finished test (`speaking_001`) and a command that makes more

**Not goals:** scores, a connection to an AI, turning speech into text, a picture of the interviewer.

**It would be a failure if** a whole test was recorded without sound and nobody noticed, or if any
recording left the computer or ended up in Git.

## The real test

From the ETS [specifications](https://www.ets.org/content/dam/ets-india/pdfs/toefl/toefl-ibt-test-specifications-2026.pdf)
and the [test overview](https://www.ets.org/pdfs/toefl/toefl-ibt-test-overview.pdf), which also has the
scoring guides (0-5 points for each question):

| Task | Questions | Time to answer |
|---|---|---|
| Listen and Repeat: sentences in one situation, longer and longer | 7 | 8 to 12 seconds |
| Take an Interview: from experience to opinion | 4 | 45 seconds |

There is no time to prepare, and the section takes about 8 minutes. The introduction is heard and read.
ETS does not say which sentence gets how many seconds. Here it is 8 for up to 6 words, 10 for up to 11
and 12 for longer ones.

## Approaches

- **A. The screen records with `MediaRecorder` (chosen).** Works in the present window. A trial in the
  real app on macOS recorded, saved and played three seconds
- B. Recording in Rust: another audio library, and the screen and the recording can drift apart
- C. No recording: the learner could neither listen nor have the answers scored later

## What the learner sees

```text
Home -> Start -> Listen and Repeat -> break -> Interview -> Result
```

- **No page for testing the microphone** (the learner's decision). Continue asks macOS for it. If it is
  not there or not allowed, the test does not start and the page says what to do
- **Listen and Repeat shows a picture**, like the one in the test overview (page 18): the whole place in
  grey, and what the sentence is about in colour with a green outline. It moves on with each sentence
- Below the picture is the box with the response time, as in the real test
- Each clip is played once. Then the recording starts by itself, with the time and a bar that shows
  how loud the voice is. If nothing at all arrives for 3 seconds, the screen says so
- When the time is up, the next clip starts. Next ends an answer earlier. There is no way back
- If the microphone goes away during an answer, the same answer can be recorded again
- The sentences are not on the screen during the test. The result shows each one with its recording
- Quitting saves nothing, as in the other sections

## Data

Each question is a part with one clip, so the audio works as in the listening test and comes from
`scripts/make_audio.py`. `setting` is the introduction. Only the first part of a module has one.

```json
{"id": "speaking_001", "title": "Speaking Practice Test 1", "minutes": 8, "added": "2026-12-25",
 "modules": [
  {"parts": [{"type": "repeat", "setting": "You are learning to ...", "spots": ["gate"], "lines": [{"voice": "", "text": ""}]}]},
  {"parts": [{"type": "interview", "setting": "You have agreed to ...", "lines": [{"voice": "", "text": ""}]}]}]}
```

The picture is `data/exam/speaking_NNN.svg`, drawn for the test (never one of ETS). Everything is grey.
What a sentence can be about is a group with `data-spot`, and its shapes have the colour that they get
in `data-color`. `spots` names the groups for a sentence. The picture has no words, because the
sentences must not be read.

The recordings are files in `recordings/<run>/01.m4a` to `11.m4a` next to `exams.jsonl`. The row in
`exams.jsonl` has their names in `answers` (`null` if there is none). They are written when the test
is finished, before the row.

## macOS

The program lies outside of the `.app` folder, so the text for the permission is built into it
(`app/Info.plist`, `app/build.rs`). After a rebuild macOS may ask again.
