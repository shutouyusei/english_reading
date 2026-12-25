"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { fullTests, testProgress, testTitle, rowResult } = require("../../app/ui/js/exam/full-test-core.js");

const row = (examId, run, minute, more = {}) =>
  ({ examId, run, finishedAt: `2026-12-26T01:${String(minute).padStart(2, "0")}:00.000Z`, ...more });

test("a full test needs all four sections with its number, and the newest comes first", () => {
  const ids = ["reading_003", "speaking_001", "reading_002", "writing_001", "reading_001", "listening_001",
    "speaking_002", "writing_002", "listening_002"];
  const tests = fullTests(ids.map((id) => ({ id })));
  assert.deepEqual(tests.map(({ number }) => number), ["002", "001"]);
  assert.deepEqual(tests[1].sections.map(({ id }) => id), ["reading_001", "listening_001", "writing_001", "speaking_001"]);
  assert.equal(testTitle("012"), "Practice Test 12");
});

test("a test that was never taken starts with reading; a section taken on its own does not count", () => {
  const { run, done, next } = testProgress("001", [row("reading_001", undefined, 1)]);
  assert.equal(run, null);
  assert.equal(done.size, 0);
  assert.equal(next, "reading_001");
});

test("the newest run counts, and it goes on with its first open section", () => {
  const rows = [row("reading_001", "b", 9), row("speaking_001", "a", 8), row("reading_001", "a", 1), row("listening_001", "b", 12)];
  const { run, done, next } = testProgress("001", rows);
  assert.equal(run, "b");
  assert.deepEqual([...done.keys()], ["reading_001", "listening_001"]);
  assert.equal(next, "writing_001");
  assert.equal(testProgress("002", rows).run, null);
});

test("a finished run has no next section, and the newest of two rows counts", () => {
  const rows = ["speaking", "writing", "listening", "reading"].map((name, i) => row(`${name}_001`, "a", 20 - i, { score: 1 }));
  const { next, done } = testProgress("001", [row("reading_001", "a", 30, { score: 5 }), ...rows]);
  assert.equal(next, null);
  assert.equal(done.get("reading_001").score, 5);
});

test("the result in words", () => {
  assert.equal(rowResult({ examId: "reading_001", score: 32, total: 40 }), "32 of 40");
  assert.equal(rowResult({ examId: "writing_001", score: 8, total: 10 }), "8 of 10 sentences");
  assert.equal(rowResult({ examId: "speaking_001", score: 0, total: 0 }), "Recorded");
});
