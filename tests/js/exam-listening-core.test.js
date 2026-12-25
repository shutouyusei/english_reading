"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const { examSteps, scoreExam, isListening, answerSeconds, clipFor, audioReady } = require("../../app/ui/js/exam/exam-core.js");

const question = (correct) => ({ question: "?", correct, choices: { A: "a", B: "b", C: "c", D: "d" } });
const response = { type: "response", lines: [{ voice: "x", text: "Where is it?" }], questions: [question("A")] };
const conversation = {
  type: "conversation", setting: "Listen to a conversation.",
  lines: [{ voice: "x", text: "Hi." }, { voice: "y", text: "Hello." }],
  questions: [question("B"), question("C")],
};
const exam = { id: "listening_001", modules: [{ parts: [response, conversation] }, { parts: [response] }] };
const manifest = () => ({
  sample: "s.mp3",
  clips: {
    "1-1": { file: "a.mp3", setting: null, lines: structuredClone(response.lines) },
    "1-2": { file: "b.mp3", setting: conversation.setting, lines: structuredClone(conversation.lines) },
    "2-1": { file: "c.mp3", setting: null, lines: structuredClone(response.lines) },
  },
});

test("a listening module has one step per question and a score per task type", () => {
  const steps = examSteps(exam.modules[0]);
  assert.deepEqual(steps.map((step) => [step.first, step.part.type]), [[0, "response"], [1, "conversation"], [2, "conversation"]]);
  assert.deepEqual(scoreExam(steps, ["A", null, "C"]).sections, [
    { label: "Listen and Choose a Response", score: 1, total: 1 },
    { label: "Listen to a Conversation", score: 1, total: 2 },
  ]);
});

test("only the id decides which section a test belongs to", () => {
  assert.equal(isListening(exam), true);
  assert.equal(isListening({ id: "reading_001" }), false);
});

test("a response has 20 seconds, everything else 30", () => {
  assert.equal(answerSeconds(response), 20);
  assert.equal(answerSeconds(conversation), 30);
});

test("the audio is ready only when every clip was made from the present lines", () => {
  assert.equal(audioReady(exam, manifest()), true);
  assert.equal(clipFor(manifest(), 0, 1, conversation), "b.mp3");
  for (const broken of [null, {}, { clips: {} }, "text", []]) assert.equal(audioReady(exam, broken), false);
  for (const change of [
    (clips) => delete clips["2-1"],
    (clips) => delete clips["1-1"].file,
    (clips) => delete clips["1-1"].lines,
    (clips) => { clips["1-2"].setting = "Listen to a talk."; },
    (clips) => { clips["1-2"].lines[1].text = "Hello!"; },
    (clips) => { clips["1-2"].lines[1].voice = "x"; },
    (clips) => clips["1-2"].lines.pop(),
  ]) {
    const changed = manifest();
    change(changed.clips);
    assert.equal(audioReady(exam, changed), false, String(change));
  }
});
