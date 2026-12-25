"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const { splitIntoSentences, cursorLineIndex, sentenceBlurStates, evaluateSummaryTargets } =
  require("../../app/ui/js/reading/summary-core.js");

test("splitIntoSentences numbers sentences across paragraphs and keeps abbreviations intact", () => {
  const { paragraphs, totalSentences } = splitIntoSentences(
    "Dr. Smith studied U.S. peatlands for 3.5 years. Decay slows down in water.\n\n" +
    "However, draining them releases carbon! Why does that happen? Because oxygen enters.");
  assert.equal(totalSentences, 5);
  assert.deepEqual(paragraphs.map((p) => p.sentences.map((s) => [s.index, s.text])), [
    [[0, "Dr. Smith studied U.S. peatlands for 3.5 years."], [1, "Decay slows down in water."]],
    [[2, "However, draining them releases carbon!"], [3, "Why does that happen?"], [4, "Because oxygen enters."]],
  ]);
});

test("Enter blurs the finished sentence, and moving back up unblurs it", () => {
  const text = "First line.\nSecond line.\n";
  const blurredAt = (cursor) => sentenceBlurStates(3, cursorLineIndex(text, cursor)).map((s) => s.blurred);
  assert.deepEqual(blurredAt(11), [false, false, false]);        // end of line 1, before Enter
  assert.deepEqual(blurredAt(text.length), [true, true, false]); // on line 3
  assert.deepEqual(blurredAt(12), [true, false, false]);         // back up to line 2
});

test("time and pace are judged against the target pace", () => {
  const judge = (elapsedSec, wpm) => {
    const result = evaluateSummaryTargets({
      score: null, elapsedSec, wpm, wordCount: 480, targets: { score: 8, paceWpm: 120 },
    });
    return [result.time.targetSec, result.time.met, result.pace.met, result.score];
  };
  assert.deepEqual(judge(260, 111), [240, false, false, null]);
  assert.deepEqual(judge(200, 144), [240, true, true, null]);
});
