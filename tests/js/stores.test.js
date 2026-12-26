"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// The learner's records. A fake bridge stands in for the native side.
function loadExams(rows, { saveRejects = false } = {}) {
  const postMessage = async ({ action }) => {
    if (action === "loadAll") return rows;
    if (saveRejects) throw new Error("write failed: permission denied");
    return null;
  };
  global.window = { webkit: { messageHandlers: { exams: { postMessage } } } };
  delete require.cache[require.resolve("../../app/ui/js/shared/stores.js")];
  require("../../app/ui/js/shared/stores.js");
  return global.window.Exams;
}

test("the attempts of a section are the saved ones and the new one", async () => {
  const exams = loadExams([{ examId: "reading_001", score: 2 }, { examId: "listening_001", score: 9 }]);
  await exams.init();
  await exams.saveAttempt({ examId: "reading_001", score: 4 });
  assert.deepEqual(exams.attempts("reading_001").map((row) => row.score), [2, 4]);
  assert.deepEqual(exams.attempts("writing_001"), []);
});

test("without any record there are no attempts", async () => {
  const exams = loadExams(null);
  await exams.init();
  assert.deepEqual(exams.attempts("reading_001"), []);
});

test("a failed save rejects and never enters the memory copy", async () => {
  const exams = loadExams([], { saveRejects: true });
  await exams.init();
  await assert.rejects(() => exams.saveAttempt({ examId: "reading_001" }), /write failed/);
  assert.deepEqual(exams.attempts("reading_001"), []);
});
