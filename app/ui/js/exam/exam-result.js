"use strict";

/* Practice test screen, last step: the result of all modules, and saving it.
   Uses the frame and the state of exam.js. */

async function finishExam() {
  const { exam, finished, run } = examState;
  if (isSpeaking(exam)) await collectRecordings();
  const result = combineResults(finished);
  const elapsedSec = finished.reduce((sum, module) => sum + module.elapsedSec, 0);
  const attempt = {
    examId: exam.id,
    ...(run && { run }),
    score: result.score,
    total: result.total,
    elapsedSec,
    timedOut: finished.some((module) => module.timedOut),
    answers: finished.flatMap((module) => module.answers),
    modules: finished.map(({ score, total, elapsedSec: seconds, timedOut }) =>
      ({ score, total, elapsedSec: seconds, timedOut })),
    finishedAt: new Date().toISOString(),
  };
  if (nextSection()) renderSectionEnd();
  else if (run) renderFullResult(attempt);
  else renderResult(result, elapsedSec);
  await saveResult(attempt);
}

async function saveResult(attempt) {
  const status = qs("#save-status");
  const next = nextSection();
  // The next section opens only after this one was saved.
  const leave = (saved) => setButtons(next
    ? { quit: { label: "Home", run: goHome }, next: { label: "Continue", run: saved && (() => { location.href = sectionUrl(next, examState.run); }) } }
    : { next: { label: "Home", run: goHome } });
  status.textContent = "Saving…";
  setButtons({ next: { label: next ? "Continue" : "Home", run: null } });
  // When the time ends during a click on "Next", that click must not leave the result.
  const lock = new Promise((done) => setTimeout(done, BREAK_LOCK_MS));
  try {
    if (isSpeaking(examState.exam)) await saveRecordings();
    await Exams.saveAttempt(attempt);
    status.textContent = "Saved.";
    await lock;
    leave(true);
  } catch (err) {
    await lock;
    status.innerHTML = `<span class="error-text">Could not save the result: ${escapeHtml(err.message)}.
      It is lost if you leave this page.</span>
      <button id="retry-save">Save again</button>`;
    status.querySelector("#retry-save").addEventListener("click", () => saveResult(attempt));
    leave(false);
  }
}

function timeUpText() {
  const { exam, finished } = examState;
  if (!isListening(exam)) return finished[finished.length - 1].timedOut ? TIME_UP_TEXT : "";
  const timeouts = finished.reduce((sum, module) => sum + module.timeouts, 0);
  return timeouts ? `The time ran out on ${timeouts} question${timeouts === 1 ? "" : "s"}. ` : "";
}

function renderResult(result, elapsedSec) {
  const { exam, finished } = examState;
  if (isWriting(exam)) {
    renderWritingResult(elapsedSec);
    return;
  }
  if (isSpeaking(exam)) {
    renderSpeakingResult(elapsedSec);
    return;
  }
  const row = (label, { score, total }) => `<tr><td>${label}</td><td>${score} of ${total}</td></tr>`;
  setModuleName("");
  show(`
    <div class="exam-page-text">
      <h1>Result</h1>
      <p class="exam-score">${result.score} of ${result.total}</p>
      <p>${timeUpText()}Time ${formatElapsed(elapsedSec)}</p>
      <table>${finished.map((module, i) => row(`Module ${i + 1}`, module)).join("")}</table>
      <table>${result.sections.map((section) => row(section.label, section)).join("")}</table>
      <p class="hint" id="save-status"></p>
    </div>`);
}
