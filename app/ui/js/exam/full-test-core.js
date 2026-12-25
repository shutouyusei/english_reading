"use strict";

/* Rules of the full practice test: the four sections with the same number, one after the other.
   Each section is saved as its own row, and "run" in the row says which belong together.
   Pure functions only: no DOM, no storage. */

const SECTION_ORDER = ["reading", "listening", "writing", "speaking"];

/** "listening_001" -> "001" */
function testNumber(examId) {
  return examId.slice(examId.indexOf("_") + 1);
}

function sectionIds(number) {
  return SECTION_ORDER.map((name) => `${name}_${number}`);
}

/** The address of a section inside a run. */
function sectionUrl(id, run) {
  return `exam.html?id=${encodeURIComponent(id)}&run=${encodeURIComponent(run)}`;
}

function testTitle(number) {
  return `Practice Test ${Number(number)}`;
}

/** The tests that have all four sections, newest first: [{number, sections: [entries of index.json]}]. */
function fullTests(entries) {
  const byId = new Map(entries.map((entry) => [entry.id, entry]));
  return [...new Set(entries.map((entry) => testNumber(entry.id)))]
    .map((number) => ({ number, sections: sectionIds(number).map((id) => byId.get(id)) }))
    .filter(({ sections }) => sections.every(Boolean))
    .sort((a, b) => Number(b.number) - Number(a.number));
}

/** The rows of one run, by section id. If a section was saved twice, the newest row counts. */
function rowsOfRun(rows, run) {
  const ofRun = rows.filter((row) => row.run === run)
    .sort((a, b) => String(a.finishedAt).localeCompare(String(b.finishedAt)));
  return new Map(ofRun.map((row) => [row.examId, row]));
}

/** How far the newest run of a test is: {run, done: rows by section id, next: a section id or null}.
    run is null if the test was never taken. */
function testProgress(number, rows) {
  const ids = sectionIds(number);
  const newest = rows.filter((row) => row.run && ids.includes(row.examId))
    .reduce((best, row) => (!best || String(row.finishedAt) > String(best.finishedAt) ? row : best), null);
  const run = newest ? newest.run : null;
  const done = run ? rowsOfRun(rows, run) : new Map();
  return { run, done, next: ids.find((id) => !done.has(id)) || null };
}

/** The result of a saved section in a few words. Texts and recordings have no score. */
function rowResult(row) {
  if (row.examId.startsWith("speaking")) return "Recorded";
  return `${row.score} of ${row.total}${row.examId.startsWith("writing") ? " sentences" : ""}`;
}

if (typeof module !== "undefined") {
  module.exports = { testNumber, testTitle, sectionIds, fullTests, rowsOfRun, testProgress, rowResult };
}
