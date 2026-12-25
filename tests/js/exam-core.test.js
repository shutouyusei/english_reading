"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const { parseGaps, examSteps, scoreExam, combineResults, countQuestions, secondsLeft } = require("../../app/ui/js/exam/exam-core.js");
const exam = require("../../data/exam/reading_001.json");
const [module1, module2] = exam.modules;

test("parseGaps separates the shown half of a word from the missing one", () => {
  assert.deepEqual(parseGaps("We mi[ght] go."), [
    { text: "We " }, { shown: "mi", missing: "ght" }, { text: " go." },
  ]);
});

test("a module has 20 answers: ten gaps on one step, then one step per question", () => {
  const steps = examSteps(module1);
  assert.deepEqual(steps.map((step) => step.first), [0, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19]);
  assert.equal(steps[0].key.length, 10);
  assert.equal(steps.flatMap((step) => step.key).length, 20);
});

test("scoreExam counts each task type and ignores case and spaces, but not empty answers", () => {
  const steps = examSteps(module1);
  const given = steps.flatMap((step) => step.key);
  given[0] = ` ${given[0].toUpperCase()} `; // still right
  given[1] = null;
  given[19] = given[19] === "A" ? "B" : "A";
  assert.deepEqual(scoreExam(steps, given), {
    score: 18, total: 20,
    sections: [
      { label: "Complete the Words", score: 9, total: 10 },
      { label: "Read in Daily Life", score: 5, total: 5 },
      { label: "Read an Academic Passage", score: 4, total: 5 },
    ],
  });
});

test("combineResults adds up the modules and their task types", () => {
  const right = (module) => examSteps(module).flatMap((step) => step.key);
  const results = [
    scoreExam(examSteps(module1), right(module1)),
    scoreExam(examSteps(module2), right(module2).fill(null, 0, 10)),
  ];
  assert.deepEqual(combineResults(results), {
    score: 30, total: 40,
    sections: [
      { label: "Complete the Words", score: 10, total: 20 },
      { label: "Read in Daily Life", score: 10, total: 10 },
      { label: "Read an Academic Passage", score: 10, total: 10 },
    ],
  });
  assert.equal(countQuestions(exam).total, 40);
});

test("secondsLeft reaches 0 only when the time is really over, and stays there", () => {
  assert.equal(secondsLeft(10_000, 9_999), 1);
  assert.equal(secondsLeft(10_000, 10_000), 0);
  assert.equal(secondsLeft(10_000, 999_999), 0); // the computer was asleep
});
