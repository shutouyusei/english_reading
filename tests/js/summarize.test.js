"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const {
  splitIntoSentences,
  cursorLineIndex,
  sentenceBlurStates,
  computeWpm,
  safeSummaryScore,
  sanitizeSummaryTargets,
  targetSecondsForPassage,
  evaluateSummaryTargets,
  normalizeSummaryReview,
  compareCopyText,
} = require("../../docs/js/summarize.js");

test("splitIntoSentences splits paragraphs into indexed sentences and keeps abbreviations intact", () => {
  const body =
    "Dr. Smith studied U.S. peatlands for 3.5 years. Decay slows down in water.\n\n" +
    "However, draining them releases carbon! Why does that happen? Because oxygen enters.";
  const result = splitIntoSentences(body);
  assert.equal(result.paragraphs.length, 2);
  assert.equal(result.totalSentences, 5);
  assert.deepEqual(
    result.paragraphs[0].sentences.map((s) => s.text),
    [
      "Dr. Smith studied U.S. peatlands for 3.5 years.",
      "Decay slows down in water.",
    ]
  );
  assert.deepEqual(
    result.paragraphs[1].sentences.map((s) => ({ index: s.index, text: s.text })),
    [
      { index: 2, text: "However, draining them releases carbon!" },
      { index: 3, text: "Why does that happen?" },
      { index: 4, text: "Because oxygen enters." },
    ]
  );
});

test("cursorLineIndex tracks current line as user types Enter or moves back up", () => {
  const text = "First line.\nSecond line.\nThird line.";
  assert.equal(cursorLineIndex(text, 0), 0);
  assert.equal(cursorLineIndex(text, 11), 0);
  assert.equal(cursorLineIndex(text, 12), 1);
  assert.equal(cursorLineIndex(text, 24), 1);
  assert.equal(cursorLineIndex(text, 25), 2);
  assert.equal(cursorLineIndex(text, text.length), 2);
});

test("sentenceBlurStates blurs finished sentences on line break and unblurs when moving back up", () => {
  assert.deepEqual(sentenceBlurStates(3, 0), [
    { blurred: false, current: true },
    { blurred: false, current: false },
    { blurred: false, current: false },
  ]);
  assert.deepEqual(sentenceBlurStates(3, 1), [
    { blurred: true, current: false },
    { blurred: false, current: true },
    { blurred: false, current: false },
  ]);
  assert.deepEqual(sentenceBlurStates(3, 2), [
    { blurred: true, current: false },
    { blurred: true, current: false },
    { blurred: false, current: true },
  ]);
  assert.deepEqual(sentenceBlurStates(3, 0).map((s) => s.blurred), [false, false, false]);
  assert.deepEqual(sentenceBlurStates(3, 3), [
    { blurred: true, current: false },
    { blurred: true, current: false },
    { blurred: true, current: false },
  ]);
});

test("computeWpm and safeSummaryScore handle edge cases cleanly", () => {
  assert.equal(computeWpm(450, 180), 150);
  assert.equal(computeWpm(450, 0), 0);
  assert.equal(safeSummaryScore(8), 8);
  assert.equal(safeSummaryScore(11), null);
  assert.equal(safeSummaryScore("8"), null);
});

test("evaluateSummaryTargets computes target time and compares score, time, and pace", () => {
  assert.deepEqual(sanitizeSummaryTargets({ score: 99, paceWpm: 10 }), { score: 10, paceWpm: 40 });
  assert.equal(targetSecondsForPassage(480, 120), 240);

  const missed = evaluateSummaryTargets({
    score: 7,
    elapsedSec: 260,
    wpm: 111,
    wordCount: 480,
    targets: { score: 8, paceWpm: 120 },
  });
  assert.equal(missed.score.met, false);
  assert.equal(missed.score.diff, -1);
  assert.equal(missed.time.targetSec, 240);
  assert.equal(missed.time.met, false);
  assert.equal(missed.time.diffSec, 20);
  assert.equal(missed.pace.met, false);
  assert.equal(missed.pace.diffWpm, -9);

  const met = evaluateSummaryTargets({
    score: 9,
    elapsedSec: 200,
    wpm: 144,
    wordCount: 480,
    targets: { score: 8, paceWpm: 120 },
  });
  assert.equal(met.score.met, true);
  assert.equal(met.time.met, true);
  assert.equal(met.pace.met, true);
});

test("normalizeSummaryReview extracts score, overall, and modelSummary safely", () => {
  assert.deepEqual(
    normalizeSummaryReview({
      score: 8,
      overall: "Clear understanding.",
      model_summary: "Peatlands store vast carbon.",
    }),
    {
      score: 8,
      overall: "Clear understanding.",
      modelSummary: "Peatlands store vast carbon.",
    }
  );
  assert.deepEqual(normalizeSummaryReview(null), {
    score: null,
    overall: "",
    modelSummary: "",
  });
});

test("compareCopyText tracks matched words, in-progress prefix, mismatches, and completion", () => {
  const model = "Peatlands store vast carbon.";

  const typing = compareCopyText(model, "Peatlands sto");
  assert.equal(typing.matchedCount, 1);
  assert.equal(typing.wrongCount, 0);
  assert.equal(typing.complete, false);
  assert.deepEqual(typing.words.map((w) => w.status), ["ok", "next", "todo", "todo"]);

  const typo = compareCopyText(model, "Peatlands stx ");
  assert.equal(typo.matchedCount, 1);
  assert.equal(typo.wrongCount, 1);
  assert.deepEqual(typo.words.map((w) => w.status), ["ok", "ng", "next", "todo"]);

  const done = compareCopyText(model, "peatlands store vast carbon");
  assert.equal(done.matchedCount, 4);
  assert.equal(done.wrongCount, 0);
  assert.equal(done.complete, true);
});

test("summarizer.native.js pairs summaries with their latest analysis", async () => {
  const source = fs.readFileSync(
    path.join(__dirname, "../../app/ui/js/summarizer.native.js"),
    "utf8"
  );
  const calls = [];
  const rows = [
    { kind: "summary", summaryId: "s1", passageId: "passage_001", text: "Line 1", writtenAt: "2026-11-25T01:00:00Z" },
    { kind: "analysis", summaryId: "s1", score: 6, analyzedAt: "2026-11-25T01:00:10Z" },
    { kind: "analysis", summaryId: "s1", score: 8, analyzedAt: "2026-11-25T01:01:00Z" },
  ];
  const context = {
    window: {
      webkit: {
        messageHandlers: {
          summarizer: {
            async postMessage(payload) {
              calls.push(payload);
              if (payload.action === "loadAll") return rows;
              if (payload.action === "analyze") return { score: 9, overall: "Great." };
              return null;
            },
          },
        },
      },
    },
  };
  vm.createContext(context);
  vm.runInContext(source, context);

  await context.window.Summaries.init();
  const latest = context.window.Summaries.latest("passage_001");
  assert.equal(latest.summary.summaryId, "s1");
  assert.equal(latest.analysis.score, 8);

  const analyzed = await context.window.Summaries.analyze({
    passageId: "passage_001",
    summaryText: "Peat holds carbon.",
  });
  assert.equal(analyzed.score, 9);
  assert.equal(calls[1].action, "analyze");
});
