"use strict";

/* Practice test screen: start -> one step at a time against the clock -> check -> result.
   The rules are in exam-core.js. */

const DAILY_PROMPTS = {
  notice: "Read a notice.",
  email: "Read an email.",
  post: "Read a social media post.",
  message: "Read a text message.",
};
const LAST_MINUTE = 60;

const examState = {
  exam: null,
  steps: [],
  given: [],
  current: 0,
  startedAt: null,
  timerId: null,
};

async function initExam() {
  const id = new URLSearchParams(location.search).get("id") || "";
  if (!/^reading_\d+$/.test(id)) {
    renderExamError("No practice test specified.");
    return;
  }
  try {
    await Exams.init();
  } catch (err) {
    console.warn("Could not load practice test records:", err);
  }
  try {
    examState.exam = await loadData(`exam/${id}.json`);
  } catch (err) {
    renderExamError(`Could not load the practice test (${err.message}).`);
    return;
  }
  examState.steps = examSteps(examState.exam);
  document.title = `${examState.exam.title} — TOEFL Study`;
  qs("#header-title").textContent = examState.exam.title;
  renderStart();
}

function renderExamError(message) {
  qs("#reader-main").innerHTML =
    `<p class="error">${escapeHtml(message)} <a href="reading.html">Back to the list</a></p>`;
}

function renderPanes(left, right) {
  qs("#passage-pane").innerHTML = left;
  qs("#right-pane").innerHTML = right;
  qs("#passage-pane").scrollTop = 0;
  qs("#right-pane").scrollTop = 0;
}

function onClick(selector, handler) {
  qs(selector).addEventListener("click", (event) => {
    event.preventDefault();
    handler(event);
  });
}

/* ---------- Start ---------- */

function renderStart() {
  const { exam, steps } = examState;
  const { total, sections } = scoreExam(steps, []);
  const last = Exams.latest(exam.id);
  qs("#header-status").textContent = "";
  renderPanes(`
    <h2>${escapeHtml(exam.title)}</h2>
    <ul>${sections.map((s) => `<li>${s.label}: ${s.total} questions</li>`).join("")}</ul>
    <p>You can go back and change answers until you submit. When the time is up, your answers
      are submitted as they are.</p>
    <p class="hint">Follows the layout of one reading module of the 2026 TOEFL iBT. The time
      limit is an estimate, not an official one.</p>`, `
    <div class="result-card">
      <p class="score">${total} questions · ${exam.minutes} minutes</p>
      ${last ? `<p class="hint">Last result: ${escapeHtml(last.score)} / ${escapeHtml(last.total)}</p>` : ""}
      <button id="start-btn" class="primary">Start</button>
    </div>`);
  onClick("#start-btn", startExam);
}

function startExam() {
  const { exam, steps } = examState;
  examState.given = steps.flatMap((step) => step.key.map(() => null));
  examState.current = 0;
  examState.startedAt = Date.now();
  document.body.classList.add("exam-running");
  qs("#header-status").innerHTML =
    `<span id="q-pos"></span> | ⏱ <span id="timer"></span> | <a href="#" id="quit-link">Quit</a>`;
  onClick("#quit-link", (event) => {
    // The first click only asks, because quitting throws the answers away.
    if (event.target.dataset.asked) location.reload();
    event.target.dataset.asked = "yes";
    event.target.textContent = "Quit without saving?";
  });
  const deadline = examState.startedAt + exam.minutes * 60 * 1000;
  const tick = () => {
    const left = secondsLeft(deadline, Date.now());
    qs("#timer").textContent = formatElapsed(left);
    qs("#timer").classList.toggle("over", left <= LAST_MINUTE);
    if (left === 0) finishExam(true);
  };
  examState.timerId = setInterval(tick, 250);
  tick();
  renderStep();
}

/* ---------- One step ---------- */

function goTo(index) {
  examState.current = index;
  if (index === examState.steps.length) renderCheck();
  else renderStep();
}

function navHtml() {
  const isLast = examState.current === examState.steps.length - 1;
  return `
    <div class="nav-row">
      <button id="back-btn" ${examState.current === 0 ? "disabled" : ""}>← Back</button>
      <button id="next-btn" class="primary">${isLast ? "Check answers →" : "Next →"}</button>
    </div>`;
}

function renderStep() {
  const step = examState.steps[examState.current];
  if (step.question) renderChoiceStep(step);
  else renderWordsStep(step);
  onClick("#back-btn", () => goTo(examState.current - 1));
  onClick("#next-btn", () => goTo(examState.current + 1));
}

function questionRange(step) {
  const from = step.first + 1;
  const to = step.first + step.key.length;
  const total = examState.given.length;
  return from === to ? `Question ${from} of ${total}` : `Questions ${from}–${to} of ${total}`;
}

function renderWordsStep(step) {
  let gap = step.first;
  const text = parseGaps(step.part.text).map((piece) => {
    if (!piece.missing) return escapeHtml(piece.text);
    const index = gap++;
    const length = piece.missing.length;
    // The browser must not help with the spelling.
    return `<span class="gap">${escapeHtml(piece.shown)}<input class="gap-input" data-index="${index}"
      value="${escapeHtml(examState.given[index] || "")}" maxlength="${length}" placeholder="${"_".repeat(length)}"
      style="--letters: ${length}" aria-label="Question ${index + 1}, ${length} missing letters"
      autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></span>`;
  }).join("");
  qs("#q-pos").textContent = questionRange(step);
  renderPanes(`<p class="gap-text">${text}</p>`, `
    <div class="question-card">
      <p><b>Fill in the missing letters in the paragraph.</b></p>
      <p class="hint">Each line stands for one missing letter. <span id="gap-count"></span></p>
      ${navHtml()}
    </div>`);

  const inputs = [...document.querySelectorAll(".gap-input")];
  const showCount = () => {
    const filled = step.key.filter((right, i) => (examState.given[step.first + i] || "").length === right.length).length;
    qs("#gap-count").textContent = `${filled} of ${inputs.length} filled in.`;
  };
  inputs.forEach((input, i) => {
    const onType = (event) => {
      // With a Japanese input method on, the letters can arrive in full width.
      const letters = input.value.normalize("NFKC").trim();
      examState.given[Number(input.dataset.index)] = letters || null;
      showCount();
      const typedToTheEnd = !event.isComposing && letters.length === input.maxLength;
      if (typedToTheEnd && inputs[i + 1]) inputs[i + 1].focus();
    };
    input.addEventListener("input", onType);
    input.addEventListener("compositionend", onType);
  });
  showCount();
  (inputs.find((input) => !input.value) || inputs[0]).focus();
}

function partTextHtml(part) {
  if (part.type === "academic") {
    const paragraphs = part.body.split("\n\n").map((text) => `<p>${escapeHtml(text)}</p>`).join("");
    return `<h2>${escapeHtml(part.title)}</h2>${paragraphs}`;
  }
  return `
    <p class="hint">${DAILY_PROMPTS[part.format] || ""}</p>
    <div class="daily-text"><b>${escapeHtml(part.title)}</b>\n\n${escapeHtml(part.body)}</div>`;
}

function renderChoiceStep(step) {
  const { question, first } = step;
  const choices = Object.entries(question.choices).map(([letter, text]) => `
    <button class="choice${examState.given[first] === letter ? " selected" : ""}" data-letter="${letter}">
      <b>${letter}.</b> ${escapeHtml(text)}</button>`).join("");
  qs("#q-pos").textContent = questionRange(step);
  renderPanes(partTextHtml(step.part), `
    <div class="question-card">
      <p><b>Q${first + 1}.</b> ${escapeHtml(question.question)}</p>
      <div class="choices">${choices}</div>
      ${navHtml()}
    </div>`);
  const buttons = [...document.querySelectorAll(".choice")];
  buttons.forEach((button) => button.addEventListener("click", (event) => {
    // The second click of a double click on "Next" can land here.
    if (event.detail > 1) return;
    examState.given[first] = button.dataset.letter;
    buttons.forEach((other) => other.classList.toggle("selected", other === button));
  }));
}

/* ---------- Check before submitting ---------- */

function renderCheck() {
  const { steps, given } = examState;
  let open = 0;
  const numbers = steps.flatMap((step, stepIndex) => step.key.map((right, i) => {
    const index = step.first + i;
    // A gap with only some of its letters still needs work.
    const answered = (given[index] || "").length === right.length;
    if (!answered) open += 1;
    return `<button class="check-number${answered ? " answered" : ""}" data-step="${stepIndex}">${index + 1}</button>`;
  }));
  qs("#q-pos").textContent = "Check your answers";
  renderPanes(`
    <h2>Check your answers</h2>
    <p>${open ? `${open} not answered yet.` : "Every question is answered."} Select a number to go back to it.</p>
    <div class="check-grid">${numbers.join("")}</div>`, `
    <div class="question-card">
      <p>After you submit, you cannot change your answers.</p>
      <div class="nav-row">
        <button id="back-btn">← Back</button>
        <button id="submit-btn" class="primary">Submit</button>
      </div>
    </div>`);
  document.querySelectorAll(".check-number").forEach((button) =>
    button.addEventListener("click", () => goTo(Number(button.dataset.step))));
  onClick("#back-btn", () => goTo(steps.length - 1));
  onClick("#submit-btn", () => finishExam(false));
}

/* ---------- Result ---------- */

async function finishExam(timedOut) {
  clearInterval(examState.timerId);
  document.body.classList.remove("exam-running");
  const { exam, steps, given } = examState;
  const limit = exam.minutes * 60;
  const elapsedSec = Math.min(limit, Math.floor((Date.now() - examState.startedAt) / 1000));
  const result = scoreExam(steps, given);
  renderResult(result, elapsedSec, timedOut);
  await saveResult({
    examId: exam.id,
    score: result.score,
    total: result.total,
    elapsedSec,
    timedOut,
    answers: given,
    finishedAt: new Date().toISOString(),
  });
}

async function saveResult(attempt) {
  const status = qs("#save-status");
  status.textContent = "Saving…";
  try {
    await Exams.saveAttempt(attempt);
    status.textContent = "Saved.";
    qs("#again-btn").disabled = false;
  } catch (err) {
    status.innerHTML = `<span class="error-text">Could not save the result: ${escapeHtml(err.message)}.
      It is lost if you leave this page.</span>
      <button id="retry-save">Save again</button>`;
    status.querySelector("#retry-save").addEventListener("click", () => saveResult(attempt));
  }
}

function renderResult(result, elapsedSec, timedOut) {
  qs("#header-status").textContent = timedOut ? "Time is up" : `Finished in ${formatElapsed(elapsedSec)}`;
  const rows = result.sections.map((s) => `
    <li><span>${s.label}</span>
      <span class="bar"><span style="width: ${(100 * s.score) / s.total}%"></span></span>
      <span class="breakdown-count">${s.score} of ${s.total}</span></li>`).join("");
  renderPanes(`<h2>Review</h2>${reviewHtml()}`, `
    <div class="result-card">
      <p class="score">${result.score} / ${result.total} correct</p>
      <p class="hint">${timedOut ? "Time is up. Submitted automatically." : `Time ${formatElapsed(elapsedSec)}`}</p>
      <ul class="breakdown">${rows}</ul>
      <p class="hint" id="save-status"></p>
      <button id="again-btn" disabled>Try again</button>
      <a class="button" href="reading.html">Back to the list</a>
    </div>`);
  onClick("#again-btn", renderStart);
}

function reviewHtml() {
  let shownPart = null;
  return examState.steps.map((step) => {
    if (!step.question) return wordsReviewHtml(step);
    const text = step.part === shownPart ? "" : `<div class="review-text">${partTextHtml(step.part)}</div>`;
    shownPart = step.part;
    return text + questionReviewHtml(step);
  }).join("");
}

function wordsReviewHtml(step) {
  let gap = step.first;
  const text = parseGaps(step.part.text).map((piece) => {
    if (!piece.missing) return escapeHtml(piece.text);
    const given = examState.given[gap++];
    const right = isRight(given, piece.missing);
    const typed = right || !given ? "" : `<del>${escapeHtml(given)}</del>`;
    return `<span class="gap">${escapeHtml(piece.shown)}${typed}` +
      `<b class="${right ? "gap-ok" : "gap-ng"}">${escapeHtml(piece.missing)}</b></span>`;
  }).join("");
  return `<p class="gap-text">${text}</p>`;
}

function questionReviewHtml({ question, first }) {
  const given = examState.given[first];
  const right = isRight(given, question.correct);
  return `
    <div class="quiz-review ${right ? "ok" : "ng"}">
      <p><b>Q${first + 1}.</b> ${escapeHtml(question.question)}</p>
      <p>${right ? "✅" : "❌"} Your answer: ${given || "—"} / Correct answer: ${question.correct}.
        ${escapeHtml(question.choices[question.correct])}</p>
      <p class="explanation">${escapeHtml(question.explanation)}</p>
    </div>`;
}

document.addEventListener("DOMContentLoaded", initExam);
