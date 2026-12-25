"use strict";

/* Practice test screen: start -> one step at a time against the clock -> list of
   questions -> result. With ?part=N only that part is shown, without time or saving
   (the home page links to every question format this way).
   The rules are in exam-core.js. */

const HOME = "index.html";
const DAILY_HEADINGS = {
  notice: "Read a notice.",
  email: "Read an email.",
  post: "Read a social media post.",
  message: "Read a text message.",
};
const LAST_MINUTE = 60;

const examState = {
  exam: null,
  preview: false,
  steps: [],
  given: [],
  current: 0,
  startedAt: null,
  timerId: null,
  timerHidden: false,
};

async function initExam() {
  const params = new URLSearchParams(location.search);
  const id = params.get("id") || "";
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
  document.title = `${examState.exam.title} — TOEFL Study`;
  if (params.has("part")) startPreview(examState.exam.parts[Number(params.get("part"))]);
  else renderStart();
}

function renderExamError(message) {
  show(`<p class="error">${escapeHtml(message)}</p>`);
  setButtons({ next: { label: "Home", run: goHome } });
}

function goHome() {
  location.href = HOME;
}

/* ---------- Frame: the bar at the top and the space below it ---------- */

function show(html) {
  const main = qs("#exam-main");
  main.innerHTML = html;
  main.scrollTop = 0;
  // Takes the focus off the button just pressed, so that holding Enter cannot run through
  // the questions and submit.
  main.focus();
}

/** The buttons keep their place from screen to screen: the second click of a double click
    must not press the next one, which can be "Submit". */
function onPress(button, run) {
  button.onclick = (event) => {
    if (event.detail <= 1) run();
  };
}

/** Sets the buttons of the bar. One that is not named is hidden, one without "run" is
    shown but cannot be pressed. */
function setButtons(actions) {
  for (const name of ["quit", "review", "back", "next"]) {
    const button = qs(`#${name}-btn`);
    const action = actions[name];
    button.hidden = !action;
    if (!action) continue;
    button.textContent = action.label;
    button.disabled = !action.run;
    onPress(button, action.run);
  }
}

function quitAction() {
  // The first click only asks, because quitting throws the answers away.
  const ask = () => {
    qs("#quit-btn").textContent = "Quit without saving?";
    onPress(qs("#quit-btn"), goHome);
    qs("#exam-main").focus(); // so that holding Enter does not answer the question as well
  };
  return { label: "Quit", run: examState.preview ? goHome : ask };
}

/* ---------- Start ---------- */

function renderStart() {
  const { exam } = examState;
  const { total, sections } = scoreExam(examSteps(exam), []);
  show(`
    <div class="exam-page-text">
      <h1>${escapeHtml(exam.title)}</h1>
      <p>${total} questions, ${exam.minutes} minutes. The clock starts when you select <b>Continue</b>.</p>
      <table>${sections.map((s) => `<tr><td>${s.label}</td><td>${s.total} questions</td></tr>`).join("")}</table>
      <p>You can go back and change your answers until you submit. When the time is up, they are
        submitted as they are.</p>
      <p class="hint">Follows one reading module of the 2026 TOEFL iBT. The time limit is an
        estimate, not an official one.</p>
      <p class="hint">⚠️ All content is AI-generated. Unofficial material, not affiliated with ETS or TOEFL.</p>
    </div>`);
  setButtons({ quit: { label: "Home", run: goHome }, next: { label: "Continue", run: startExam } });
}

function loadSteps(exam) {
  examState.steps = examSteps(exam);
  examState.given = examState.steps.flatMap((step) => step.key.map(() => null));
}

function startPreview(part) {
  if (!part) {
    renderExamError("There is no such part.");
    return;
  }
  examState.preview = true;
  loadSteps({ parts: [part] });
  goTo(0);
}

function startExam() {
  loadSteps(examState.exam);
  examState.startedAt = Date.now();
  const deadline = examState.startedAt + examState.exam.minutes * 60 * 1000;
  const tick = () => {
    const left = secondsLeft(deadline, Date.now());
    qs("#timer").textContent = formatElapsed(left);
    qs("#timer").classList.toggle("over", left <= LAST_MINUTE);
    // The last minute is always shown, because the test then ends by itself.
    qs("#timer").hidden = examState.timerHidden && left > LAST_MINUTE;
    if (left === 0) finishExam(true);
  };
  qs("#timer-toggle").onclick = () => {
    examState.timerHidden = !examState.timerHidden;
    qs("#timer-toggle").textContent = examState.timerHidden ? "Show Timer" : "Hide Timer";
    tick();
  };
  qs("#clock").hidden = false;
  examState.timerId = setInterval(tick, 250);
  goTo(0);
  tick();
}

/* ---------- One step ---------- */

function goTo(index) {
  const { steps, preview } = examState;
  examState.current = index;
  if (index === steps.length) {
    if (preview) goHome();
    else renderCheck();
    return;
  }
  const step = steps[index];
  const isLast = index === steps.length - 1;
  qs("#q-pos").textContent = questionRange(step);
  setButtons({
    quit: quitAction(),
    review: preview ? null : { label: "Review", run: () => goTo(steps.length) },
    back: { label: "Previous", run: index > 0 && (() => goTo(index - 1)) },
    next: { label: preview && isLast ? "Close" : "Next", run: () => goTo(index + 1) },
  });
  if (step.question) renderChoiceStep(step);
  else renderWordsStep(step);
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
      value="${escapeHtml(examState.given[index] || "")}" maxlength="${length}" style="--letters: ${length}"
      aria-label="Question ${index + 1}, ${length} missing letters"
      autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false"></span>`;
  }).join("");
  show(`<h1 class="exam-heading">Fill in the missing letters in the paragraph.</h1><p class="gap-text">${text}</p>`);

  const inputs = [...document.querySelectorAll(".gap-input")];
  inputs.forEach((input, i) => {
    const onType = (event) => {
      // With a Japanese input method on, the letters can arrive in full width.
      const letters = input.value.normalize("NFKC").trim();
      examState.given[Number(input.dataset.index)] = letters || null;
      const typedToTheEnd = !event.isComposing && letters.length === input.maxLength;
      if (typedToTheEnd && inputs[i + 1]) inputs[i + 1].focus();
    };
    input.addEventListener("input", onType);
    input.addEventListener("compositionend", onType);
  });
  (inputs.find((input) => !input.value) || inputs[0]).focus();
}

function partHtml(part) {
  if (part.type === "academic") {
    const paragraphs = part.body.split("\n\n").map((text) => `<p>${escapeHtml(text)}</p>`).join("");
    return `<h2>${escapeHtml(part.title)}</h2>${paragraphs}`;
  }
  return `<div class="daily-text"><b>${escapeHtml(part.title)}</b>\n\n${escapeHtml(part.body)}</div>`;
}

function renderChoiceStep({ part, question, first }) {
  const heading = part.type === "academic" ? "Read an academic passage." : DAILY_HEADINGS[part.format];
  const options = Object.entries(question.choices).map(([letter, text]) => `
    <label class="option">
      <input type="radio" name="answer" value="${letter}" ${examState.given[first] === letter ? "checked" : ""}>
      <span>${escapeHtml(text)}</span></label>`).join("");
  show(`
    <h1 class="exam-heading">${escapeHtml(heading || "Read a text.")}</h1>
    <div class="exam-split${part.type === "academic" ? " divided" : ""}">
      <div>${partHtml(part)}</div>
      <div><p>${escapeHtml(question.question)}</p>${options}</div>
    </div>`);
  // The second click of a double click on a number of the review list can land on a choice.
  document.querySelectorAll(".option").forEach((option) =>
    option.addEventListener("click", (event) => { if (event.detail > 1) event.preventDefault(); }));
  document.querySelectorAll(".option input").forEach((input) =>
    input.addEventListener("change", () => { examState.given[first] = input.value; }));
}

/* ---------- List of questions before submitting ---------- */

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
  qs("#q-pos").textContent = "";
  show(`
    <div class="exam-page-text">
      <h1>Review</h1>
      <p>${open ? `${open} not answered yet.` : "Every question is answered."} Select a number to go to it.</p>
      <div class="check-grid">${numbers.join("")}</div>
      <p>After you submit, you cannot change your answers.</p>
    </div>`);
  document.querySelectorAll(".check-number").forEach((button) =>
    button.addEventListener("click", () => goTo(Number(button.dataset.step))));
  setButtons({
    quit: quitAction(),
    back: { label: "Previous", run: () => goTo(steps.length - 1) },
    next: { label: "Submit", run: () => finishExam(false) },
  });
}

/* ---------- Result ---------- */

async function finishExam(timedOut) {
  clearInterval(examState.timerId);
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
  setButtons({ next: { label: "Home", run: null } });
  try {
    await Exams.saveAttempt(attempt);
    status.textContent = "Saved.";
  } catch (err) {
    status.innerHTML = `<span class="error-text">Could not save the result: ${escapeHtml(err.message)}.
      It is lost if you leave this page.</span>
      <button id="retry-save">Save again</button>`;
    status.querySelector("#retry-save").addEventListener("click", () => saveResult(attempt));
  }
  setButtons({ next: { label: "Home", run: goHome } });
}

function renderResult(result, elapsedSec, timedOut) {
  qs("#clock").hidden = true;
  qs("#q-pos").textContent = "";
  show(`
    <div class="exam-page-text">
      <h1>Result</h1>
      <p class="exam-score">${result.score} of ${result.total}</p>
      <p>${timedOut ? "Time is up. Your answers were submitted automatically." : `Time ${formatElapsed(elapsedSec)}`}</p>
      <table>${result.sections.map((s) => `<tr><td>${s.label}</td><td>${s.score} of ${s.total}</td></tr>`).join("")}</table>
      <p class="hint" id="save-status"></p>
    </div>`);
}

document.addEventListener("DOMContentLoaded", initExam);
