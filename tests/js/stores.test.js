"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

// The learner's records. A fake bridge stands in for the native side.
function loadStores(rows, options = {}) {
  const postMessage = async (payload) => {
    if (payload.action === "loadAll") return rows;
    if (options.saveRejects) throw new Error("write failed: permission denied");
    return null;
  };
  const handler = { postMessage };
  global.window = {
    webkit: { messageHandlers: { store: handler, listening: handler, essays: handler, summarizer: handler } },
  };
  delete require.cache[require.resolve("../../app/ui/js/shared/stores.js")];
  require("../../app/ui/js/shared/stores.js");
  return global.window;
}

const TEXT_STORES = [
  { name: "Essays", text: "essay", result: "grade", id: "essayId", group: "promptId", at: "gradedAt", save: "saveEssay" },
  { name: "Summaries", text: "summary", result: "analysis", id: "summaryId", group: "passageId", at: "analyzedAt", save: "saveSummary" },
];

test("latest returns the newest attempt, whatever the file order", async () => {
  for (const [name, idField] of [["Store", "passageId"], ["ListeningStore", "listeningId"]]) {
    const older = { [idField]: "x_001", score: 2, finishedAt: "2026-08-11T00:27:09.564Z" };
    const newer = { [idField]: "x_001", score: 4, finishedAt: "2026-08-11T00:30:08.848Z" };
    for (const rows of [[older, newer], [newer, older]]) {
      const store = loadStores(rows)[name];
      await store.init();
      assert.equal(store.latest("x_001").score, 4, name);
    }
  }
});

test("a text is paired with its newest result, whatever the file order", async () => {
  for (const { name, text, result, id, group, at } of TEXT_STORES) {
    const store = loadStores([
      { kind: result, [id]: "t_missing", score: 1, [at]: "2026-08-11T09:00:00Z" }, // no such text
      { kind: text, [id]: "t_1", [group]: "g_1", writtenAt: "2026-08-11T10:00:00Z" },
      { kind: result, [id]: "t_1", score: 4, [at]: "2026-08-11T13:00:00Z" },
      { kind: result, [id]: "t_1", score: 3, [at]: "2026-08-11T10:01:00Z" },
    ])[name];
    await store.init();
    assert.equal(store.latest("g_1")[result].score, 4, name);
  }
});

test("an old result can still be found after a newer text without one", async () => {
  for (const { name, text, result, id, group, at } of TEXT_STORES) {
    const store = loadStores([
      { kind: text, [id]: "t_1", [group]: "g_1", writtenAt: "2026-08-11T10:00:00Z" },
      { kind: result, [id]: "t_1", score: 3, [at]: "2026-08-11T10:01:00Z" },
      { kind: text, [id]: "t_2", [group]: "g_1", writtenAt: "2026-08-12T10:00:00Z" },
    ])[name];
    await store.init();
    assert.equal(store.latest("g_1")[result], null, name);
    assert.equal(store.latestWithResult("g_1")[result].score, 3, name);
  }
});

test("a failed save rejects and never enters the memory copy", async () => {
  const stores = loadStores([], { saveRejects: true });
  const saves = [
    [stores.Store, "saveAttempt", { passageId: "g_1" }],
    [stores.ListeningStore, "saveAttempt", { listeningId: "g_1" }],
    ...TEXT_STORES.map(({ name, save, id, group }) => [stores[name], save, { [id]: "t_1", [group]: "g_1" }]),
  ];
  for (const [store, save, row] of saves) {
    await store.init();
    await assert.rejects(() => store[save](row), /write failed/);
    assert.equal(store.latest("g_1"), null);
  }
});
