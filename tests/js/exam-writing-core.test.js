"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const {
  parseReply, sentenceWords, moveWord, isAnswered, examSteps, scoreExam, countQuestions, sectionOf, moduleName,
} = require("../../app/ui/js/exam/exam-core.js");

const trip = {
  type: "sentence", prompt: "How was it?", reply: "The [tour guides] [who] [helped us] [were] fantastic.", extra: ["was"],
};
const time = { type: "sentence", prompt: "The concert is today.", reply: "[what] [time] [does] [it] [start]?", extra: [] };
const exam = {
  id: "writing_001",
  modules: [{ parts: [trip, time] }, { parts: [{ type: "email" }] }, { parts: [{ type: "discussion" }] }],
};

test("a reply is split into its text and its blanks", () => {
  assert.deepEqual(parseReply("Do [you] know?"), [{ text: "Do " }, { slot: "you" }, { text: " know?" }]);
});

test("the words are shown in alphabetical order, with the one that does not belong", () => {
  assert.deepEqual(sentenceWords(trip), ["helped us", "tour guides", "was", "were", "who"]);
});

test("a word moves into a blank, to another one, or out", () => {
  const placed = ["a", "b", null];
  assert.deepEqual(moveWord(placed, "c", 2), ["a", "b", "c"]);
  assert.deepEqual(moveWord(placed, "c", 0), ["c", "b", null]); // "a" goes back to the words
  assert.deepEqual(moveWord(placed, "a", 2), [null, "b", "a"]);
  assert.deepEqual(moveWord(placed, "a", 1), ["b", "a", null]); // the two change places
  assert.deepEqual(moveWord(placed, "a", 0), placed);
  assert.deepEqual(moveWord(placed, "a", null), [null, "b", null]);
  assert.deepEqual(moveWord(placed, "c", null), placed);
  assert.deepEqual(placed, ["a", "b", null]);
});

test("a sentence is right only when every blank is", () => {
  const steps = examSteps(exam.modules[0]);
  const right = ["tour guides", "who", "helped us", "were"];
  const score = (given) => scoreExam(steps, given).score;
  assert.equal(score([right, ["what", "time", "does", "it", "start"]]), 2);
  assert.equal(score([["tour guides", "who", "helped us", "was"], null]), 0);
  assert.equal(score([["tour guides", null, "helped us", "were"], null]), 0);
  assert.deepEqual(scoreExam(steps, []).sections, [{ label: "Build a Sentence", score: 0, total: 2 }]);
});

test("a written text is counted as a question but never scored", () => {
  assert.equal(countQuestions(exam).total, 4);
  const steps = examSteps(exam.modules[1]);
  assert.equal(steps[0].key.length, 1); // it has a place among the answers
  assert.deepEqual(scoreExam(steps, ["Dear editor"]), { score: 0, total: 0, sections: [] });
});

test("a half-finished answer still needs work", () => {
  assert.equal(isAnswered(["a", null], ["a", "b"]), false);
  assert.equal(isAnswered(["b", "a"], ["a", "b"]), true);
  assert.equal(isAnswered(null, ["a"]), false);
  assert.equal(isAnswered("gh", "ght"), false);
  assert.equal(isAnswered("ght", "ght"), true);
  assert.equal(isAnswered("  ", null), false);
  assert.equal(isAnswered("Hi", null), true);
});

test("a task of a writing test has a name, a module of the others a number", () => {
  assert.equal(sectionOf(exam), "Writing");
  assert.equal(moduleName(exam, 1), "Write an Email");
  assert.equal(moduleName({ id: "reading_001" }, 1), "Module 2");
});
