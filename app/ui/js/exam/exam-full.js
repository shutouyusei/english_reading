"use strict";

/* Practice test screen, only in a full test: the page between two sections and the result of all
   four. Uses the frame and the state of exam.js and the rules of full-test-core.js. */

/** The section after this one, or null after the last. */
function nextSection() {
  const { exam, run } = examState;
  if (!run) return null;
  const ids = sectionIds(testNumber(exam.id));
  return ids[ids.indexOf(exam.id) + 1] || null;
}

/** The top of the directions. In a full test the section is a part of it, not a test of its own. */
function startHeadingHtml() {
  const { exam, run } = examState;
  if (!run) return `<h1>${escapeHtml(exam.title)}</h1>`;
  const number = testNumber(exam.id);
  const ids = sectionIds(number);
  return `<h1>${sectionOf(exam)}</h1>
    <p><b>${testTitle(number)}, section ${ids.indexOf(exam.id) + 1} of ${ids.length}</b></p>`;
}

function renderSectionEnd() {
  const { exam, finished } = examState;
  const timedOut = !hasAudio(exam) && finished[finished.length - 1].timedOut;
  setModuleName("");
  show(`
    <div class="exam-page-text">
      <h1>${sectionOf(exam)} is finished</h1>
      <p>${timedOut ? TIME_UP_TEXT : ""}Next: <b>${sectionOf({ id: nextSection() })}</b>. No clock runs until you start it.</p>
      <p>You can also stop here and continue another day.</p>
      <p class="hint" id="save-status"></p>
    </div>`);
}

function renderFullResult(attempt) {
  const { exam, run } = examState;
  const ids = sectionIds(testNumber(exam.id));
  const rows = rowsOfRun([...ids.flatMap((id) => Exams.attempts(id)), attempt], run);
  const seconds = [...rows.values()].reduce((sum, row) => sum + row.elapsedSec, 0);
  const lines = ids.map((id) =>
    `<tr><td>${sectionOf({ id })}</td><td>${rows.has(id) ? escapeHtml(rowResult(rows.get(id))) : "Not taken"}</td></tr>`);
  setModuleName("");
  show(`
    <div class="exam-page-text">
      <h1>${testTitle(testNumber(exam.id))} is finished</h1>
      <table class="full-result">${lines.join("")}</table>
      <p>Time ${minSecLabel(seconds)}. The email, the discussion post and the recordings are saved, but not scored.</p>
      <p class="hint" id="save-status"></p>
      <h2>Your recordings</h2>
      ${recordingsHtml()}
    </div>`);
  bindRecordings();
}
