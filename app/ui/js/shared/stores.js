"use strict";

/* The learner's records. The native side (app/src/records.rs) appends them to
   .jsonl files in the data directory; here they are read once by init() and kept in
   memory, newest first. What did not reach the disk never enters the memory copy. */

function sendToApp(handler, payload) {
  return window.webkit.messageHandlers[handler].postMessage(payload);
}

function newestFirst(field) {
  return (a, b) => String(b[field]).localeCompare(String(a[field]));
}

function prependTo(map, key, value) {
  map.set(key, [value, ...(map.get(key) || [])]);
}

/** Loads the records of a store. A screen still works without them, so a failure is only logged. */
async function loadRecords(store) {
  try {
    await store.init();
  } catch (err) {
    console.warn("Could not load study records:", err);
  }
}

/** Records of answered question sets. idField names the set an attempt belongs to. */
function createAttemptStore(handler, idField) {
  const attemptsById = new Map();
  const attempts = (id) => attemptsById.get(id) || [];
  return {
    async init() {
      const rows = (await sendToApp(handler, { action: "loadAll" })) || [];
      attemptsById.clear();
      for (const row of rows) prependTo(attemptsById, row[idField], row);
      for (const list of attemptsById.values()) list.sort(newestFirst("finishedAt"));
    },
    attempts,
    latest: (id) => attempts(id)[0] || null,
    async saveAttempt(attempt) {
      await sendToApp(handler, { action: "saveAttempt", attempt });
      prependTo(attemptsById, attempt[idField], attempt);
    },
  };
}

/** Records of written texts. The file mixes text rows with result rows (a grade or an
    analysis, made by an earlier version of the app). They are matched by textId into
    entries {[textKind]: row, [resultKind]: row or null}; the newest result wins. */
function createTextStore({ handler, saveAction, textKind, resultKind, textId, groupId, resultAt }) {
  const entriesByGroup = new Map();
  const entryById = new Map();
  const entriesOf = (id) => entriesByGroup.get(id) || [];

  function latestResults(rows) {
    const results = new Map();
    for (const row of rows) {
      if (!row || row.kind !== resultKind || !row[textId]) continue;
      const current = results.get(row[textId]);
      if (!current || String(row[resultAt]) > String(current[resultAt])) results.set(row[textId], row);
    }
    return results;
  }

  function add(row, result) {
    const entry = { [textKind]: row, [resultKind]: result };
    entryById.set(row[textId], entry);
    prependTo(entriesByGroup, row[groupId], entry);
  }

  return {
    async init() {
      const rows = (await sendToApp(handler, { action: "loadAll" })) || [];
      const results = latestResults(rows);
      entriesByGroup.clear();
      entryById.clear();
      for (const row of rows) {
        if (!row || row.kind !== textKind || !row[textId]) continue;
        add(row, results.get(row[textId]) || null);
      }
      const byWrittenAt = newestFirst("writtenAt");
      for (const list of entriesByGroup.values()) list.sort((a, b) => byWrittenAt(a[textKind], b[textKind]));
    },
    entriesOf,
    latest: (id) => entriesOf(id)[0] || null,
    latestWithResult: (id) => entriesOf(id).find((entry) => entry[resultKind]) || null,
    get: (id) => entryById.get(id) || null,
    async save(row) {
      await sendToApp(handler, { action: saveAction, [textKind]: row });
      add(row, null);
    },
  };
}

window.Store = createAttemptStore("store", "passageId");
window.ListeningStore = createAttemptStore("listening", "listeningId");
window.Exams = createAttemptStore("exams", "examId");

const essayStore = createTextStore({
  handler: "essays", saveAction: "saveEssay", textKind: "essay", resultKind: "grade",
  textId: "essayId", groupId: "promptId", resultAt: "gradedAt",
});
window.Essays = { ...essayStore, forPrompt: essayStore.entriesOf, saveEssay: essayStore.save };

const summaryStore = createTextStore({
  handler: "summarizer", saveAction: "saveSummary", textKind: "summary", resultKind: "analysis",
  textId: "summaryId", groupId: "passageId", resultAt: "analyzedAt",
});
window.Summaries = { ...summaryStore, saveSummary: summaryStore.save };
