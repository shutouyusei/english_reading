"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const { summarize } = require("../../app/ui/js/home/dashboard.js");
const { attemptRecord } = require("../../app/ui/js/shared/records.js");

const ITEMS = [
  { id: "passage_001", title: "Peat" },
  { id: "passage_002", title: "Fresco" },
  { id: "passage_003", title: "Paper" },
];

function recordsFrom(byId) {
  return (id) => byId[id] || [];
}

test("summarize counts done items, averages the latest score of each, and keeps the last date", () => {
  const recordsOf = recordsFrom({
    passage_001: [
      attemptRecord({ score: 4, total: 5, finishedAt: "2026-08-20T02:00:00.000Z" }),
      attemptRecord({ score: 1, total: 5, finishedAt: "2026-08-11T00:00:00.000Z" }),
    ],
    passage_002: [attemptRecord({ score: 3, total: 5, finishedAt: "2026-08-14T10:00:00.000Z" })],
  });
  assert.deepEqual(summarize(ITEMS, recordsOf), {
    total: 3, done: 2, average: 0.7, lastAt: "2026-08-20T02:00:00.000Z",
    states: [
      { title: "Peat", status: "done", label: "4/5" },
      { title: "Fresco", status: "done", label: "3/5" },
      { title: "Paper", status: "todo", label: "Not attempted" },
    ],
  });
});
