"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const { examSteps, scoreExam, countQuestions, answerSeconds, hasAudio, moduleName } = require("../../app/ui/js/exam/exam-core.js");

const part = (type, words) => ({ type, lines: [{ voice: "x", text: Array(words).fill("word").join(" ") }] });
const exam = { id: "speaking_001", modules: [{ parts: [part("repeat", 5), part("repeat", 14)] }, { parts: [part("interview", 40)] }] };

test("a recorded answer is counted as a question but never scored", () => {
  assert.deepEqual(countQuestions(exam).sections.map((s) => [s.label, s.total]), [["Listen and Repeat", 2], ["Take an Interview", 1]]);
  const steps = examSteps(exam.modules[0]);
  assert.deepEqual(steps.map((step) => step.first), [0, 1]);
  assert.deepEqual(scoreExam(steps, ["a.m4a", null]), { score: 0, total: 0, sections: [] });
});

test("a longer sentence gets more time, within the 8 to 12 seconds of ETS", () => {
  assert.deepEqual([4, 6, 7, 11, 12, 16].map((words) => answerSeconds(part("repeat", words))), [8, 8, 10, 10, 12, 12]);
  assert.equal(answerSeconds(part("interview", 40)), 45);
});

test("listening and speaking tests need audio, and the tasks of a speaking test have names", () => {
  assert.deepEqual(["reading_001", "listening_001", "writing_001", "speaking_001"].map((id) => hasAudio({ id })), [false, true, false, true]);
  assert.equal(moduleName(exam, 1), "Take an Interview");
});
