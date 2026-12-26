"use strict";

/* The learner's records. The native side (app/src/records.rs) appends them to exams.jsonl in the
   data directory; here they are read once by init() and kept in memory. What did not reach the
   disk never enters the memory copy. */

function sendToApp(handler, payload) {
  return window.webkit.messageHandlers[handler].postMessage(payload);
}

/** Loads the records of a store. A screen still works without them, so a failure is only logged. */
async function loadRecords(store) {
  try {
    await store.init();
  } catch (err) {
    console.warn("Could not load study records:", err);
  }
}

/** One row for each finished section of a practice test. */
function createExamStore() {
  let rows = [];
  return {
    async init() {
      rows = (await sendToApp("exams", { action: "loadAll" })) || [];
    },
    attempts: (examId) => rows.filter((row) => row.examId === examId),
    async saveAttempt(attempt) {
      await sendToApp("exams", { action: "saveAttempt", attempt });
      rows = [...rows, attempt];
    },
  };
}

window.Exams = createExamStore();
