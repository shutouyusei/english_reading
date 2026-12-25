"use strict";

/* Practice test screen: start -> for each module: one step at a time against the clock, then
   the list of questions -> result (exam-result.js). With ?module=M&part=N only that part is
   shown, without time or saving (the home page links to every question format this way).
   With ?run=ID the section belongs to a full test (exam-full.js).
   The rules are in exam-core.js, and what only one section does in exam-listening.js,
   exam-writing.js and exam-speaking.js. */

const HOME = "index.html";
const DAILY_HEADINGS = {
  notice: "Read a notice.",
  email: "Read an email.",
  post: "Read a social media post.",
  message: "Read a text message.",
};
const LAST_MINUTE = 60;
const BREAK_LOCK_MS = 1000;
const TIME_UP_TEXT = "Time is up. Your answers were submitted automatically. ";

const examState = {
  exam: null,
  preview: false,
  run: null, // the id of the full test that this section belongs to
  moduleIndex: 0,
  finished: [], // the results of the modules that are over
  timeouts: 0, // listening: questions of this module whose time ran out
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
  if (!/^(reading|listening|writing|speaking)_\d+$/.test(id)) {
    renderExamError("No practice test specified.");
    return;
  }
  const run = params.get("run");
  if (run && !/^\w+$/.test(run)) {
    renderExamError("The address of this section is not right.");
    return;
  }
  examState.run = run;
  await loadRecords(Exams);
  if (run && Exams.attempts(id).some((row) => row.run === run)) {
    location.replace(HOME); // reached with Back: this section is already finished
    return;
  }
  try {
    examState.exam = await loadData(`exam/${id}.json`);
  } catch (err) {
    renderExamError(`Could not load the practice test (${err.message}).`);
    return;
  }
  if (isSpeaking(examState.exam) && !await loadPicture()) return;
  document.title = `${examState.exam.title} — TOEFL Study`;
  setModuleName("");
  const begin = params.has("part")
    ? () => startPreview(Number(params.get("module")), Number(params.get("part")))
    : renderStart;
  if (isSpeaking(examState.exam) && params.has("part")) await withAudio(() => withMic(begin));
  else if (hasAudio(examState.exam)) await withAudio(begin);
  else begin();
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

/** Puts the first question back after "Quit without saving?" was not answered. */
function setQuit() {
  const { label, run } = quitAction();
  qs("#quit-btn").textContent = label;
  onPress(qs("#quit-btn"), run);
}

/* ---------- Start ---------- */

function taskTableHtml(exam) {
  const rows = countQuestions(exam).sections.map((s) => `<tr><td>${s.label}</td><td>${s.total} question${s.total === 1 ? "" : "s"}</td></tr>`);
  return `<table>${rows.join("")}</table>`;
}

function renderStart() {
  const { exam } = examState;
  if (isListening(exam)) {
    renderListeningStart();
    return;
  }
  if (isWriting(exam)) {
    renderWritingStart();
    return;
  }
  if (isSpeaking(exam)) {
    renderSpeakingStart();
    return;
  }
  show(`
    <div class="exam-page-text">
      ${startHeadingHtml()}
      <p>${countQuestions(exam).total} questions, ${exam.minutes} minutes, in ${exam.modules.length} modules. The clock
        starts when you select <b>Continue</b>.</p>
      ${taskTableHtml(exam)}
      <p>Each module has its own time. You can go back and change your answers until you submit the
        module, but not after that. When the time is up, they are submitted as they are.</p>
      <p class="hint">Follows the reading section of the 2026 TOEFL iBT. The time limit is an
        estimate, not an official one.</p>
      <p class="hint">⚠️ All content is AI-generated. Unofficial material, not affiliated with ETS or TOEFL.</p>
    </div>`);
  setButtons({ quit: { label: "Home", run: goHome }, next: { label: "Continue", run: () => startModule(0) } });
}

function setModuleName(name) {
  const section = sectionOf(examState.exam);
  qs("#section-name").textContent = name ? `${section}, ${name}` : section;
}

function loadSteps(module) {
  examState.steps = examSteps(module);
  examState.given = examState.steps.flatMap((step) => step.key.map(() => null));
}

function startPreview(moduleIndex, partIndex) {
  const part = examState.exam.modules[moduleIndex]?.parts[partIndex];
  if (!part) {
    renderExamError("There is no such part.");
    return;
  }
  examState.preview = true;
  examState.moduleIndex = moduleIndex;
  loadSteps({ parts: [part] });
  goTo(0);
}

function startModule(index) {
  const module = examState.exam.modules[index];
  examState.moduleIndex = index;
  examState.timeouts = 0;
  loadSteps(module);
  setModuleName(moduleName(examState.exam, index));
  examState.startedAt = Date.now();
  if (!hasAudio(examState.exam)) runClock(module.minutes * 60, LAST_MINUTE, () => finishModule(true));
  goTo(0);
}

/** Counts down to 0 and then calls onEnd. The last seconds are always shown. */
function runClock(seconds, lastSeconds, onEnd) {
  stopClock();
  const deadline = Date.now() + seconds * 1000;
  const tick = () => {
    const left = secondsLeft(deadline, Date.now());
    qs("#timer").textContent = formatElapsed(left);
    if (qs("#response-time")) qs("#response-time").textContent = formatElapsed(left).padStart(5, "0");
    qs("#timer").classList.toggle("over", left <= lastSeconds);
    // These are always shown, because the test then goes on by itself.
    qs("#timer").hidden = examState.timerHidden && left > lastSeconds;
    if (left > 0) return;
    stopClock();
    onEnd();
  };
  qs("#timer-toggle").onclick = () => {
    examState.timerHidden = !examState.timerHidden;
    qs("#timer-toggle").textContent = examState.timerHidden ? "Show Timer" : "Hide Timer";
    tick();
  };
  qs("#clock").hidden = false;
  examState.timerId = setInterval(tick, 250);
  tick();
}

function stopClock() {
  clearInterval(examState.timerId);
  qs("#clock").hidden = true;
}

/* ---------- One step ---------- */

function goTo(index) {
  const { steps, preview } = examState;
  examState.current = index;
  if (hasAudio(examState.exam)) {
    goToListening(index);
    return;
  }
  if (index === steps.length) {
    if (preview) goHome();
    else renderCheck();
    return;
  }
  const step = steps[index];
  const isLast = index === steps.length - 1;
  const alone = isWritten(step.part); // the only question of its task
  qs("#q-pos").textContent = questionRange(step);
  setButtons({
    quit: quitAction(),
    review: preview || alone ? null : { label: "Review", run: () => goTo(steps.length) },
    back: alone ? null : { label: "Previous", run: index > 0 && (() => goTo(index - 1)) },
    next: { label: preview && isLast ? "Close" : "Next", run: () => goTo(index + 1) },
  });
  if (step.part.type === "sentence") renderSentenceStep(step);
  else if (isWritten(step.part)) renderTextStep(step);
  else if (step.question) renderChoiceStep(step);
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
  show(`
    <h1 class="exam-heading">${escapeHtml(heading || "Read a text.")}</h1>
    <div class="exam-split${part.type === "academic" ? " divided" : ""}">
      <div>${partHtml(part)}</div>
      <div><p>${escapeHtml(question.question)}</p>${choicesHtml(question, first)}</div>
    </div>`);
  bindChoices(first);
}

function choicesHtml(question, answerIndex) {
  return Object.entries(question.choices).map(([letter, text]) => `
    <label class="option">
      <input type="radio" name="answer" value="${letter}" ${examState.given[answerIndex] === letter ? "checked" : ""}>
      <span>${escapeHtml(text)}</span></label>`).join("");
}

function bindChoices(answerIndex) {
  // The second click of a double click on a number of the review list can land on a choice.
  document.querySelectorAll(".option").forEach((option) =>
    option.addEventListener("click", (event) => { if (event.detail > 1) event.preventDefault(); }));
  document.querySelectorAll(".option input").forEach((input) =>
    input.addEventListener("change", () => { examState.given[answerIndex] = input.value; }));
}

/* ---------- List of questions before submitting ---------- */

function renderCheck() {
  const { steps, given } = examState;
  if (isWritten(steps[0].part)) {
    renderTextCheck();
    return;
  }
  let open = 0;
  const numbers = steps.flatMap((step, stepIndex) => step.key.map((right, i) => {
    const index = step.first + i;
    const answered = isAnswered(given[index], right);
    if (!answered) open += 1;
    return `<button class="check-number${answered ? " answered" : ""}" data-step="${stepIndex}">${index + 1}</button>`;
  }));
  qs("#q-pos").textContent = "";
  show(`
    <div class="exam-page-text">
      <h1>Review</h1>
      <p>${open ? `${open} not answered yet.` : "Every question is answered."} Select a number to go to it.</p>
      <div class="check-grid">${numbers.join("")}</div>
      <p>After you submit, you cannot come back to this module.</p>
    </div>`);
  document.querySelectorAll(".check-number").forEach((button) =>
    button.addEventListener("click", () => goTo(Number(button.dataset.step))));
  setButtons({
    quit: quitAction(),
    back: { label: "Previous", run: () => goTo(steps.length - 1) },
    next: { label: "Submit", run: () => finishModule(false) },
  });
}

/* ---------- End of a module ---------- */

async function finishModule(timedOut) {
  stopClock();
  qs("#q-pos").textContent = "";
  const { exam, moduleIndex, steps, given, timeouts } = examState;
  const { minutes } = exam.modules[moduleIndex]; // only reading and writing modules have a limit
  const elapsedSec = Math.min(minutes ? minutes * 60 : Infinity, Math.floor((Date.now() - examState.startedAt) / 1000));
  examState.finished.push({ ...scoreExam(steps, given), elapsedSec, timedOut, timeouts, answers: given });
  if (moduleIndex + 1 < exam.modules.length) renderBreak(timedOut);
  else await finishExam();
}

/** Between two modules no clock runs. */
function renderBreak(timedOut) {
  const { exam } = examState;
  const next = examState.moduleIndex + 1;
  const heard = hasAudio(exam);
  const start = heard
    ? `The first recording of ${moduleName(exam, next)} starts`
    : `${moduleName(exam, next)} has ${exam.modules[next].minutes} minutes. The clock starts`;
  show(`
    <div class="exam-page-text">
      <h1>${moduleName(exam, next - 1)} is finished</h1>
      <p>${timedOut && !heard ? TIME_UP_TEXT : ""}You cannot go back to it.</p>
      <p>${start} when you select <b>Continue</b>.</p>
    </div>`);
  setButtons({ quit: quitAction(), next: { label: "Continue", run: null } });
  // When the time ends during a click on "Next", that click must not start the next module.
  setTimeout(() => {
    qs("#next-btn").disabled = false;
    onPress(qs("#next-btn"), () => startModule(next));
  }, timedOut || isSpeaking(exam) ? BREAK_LOCK_MS : 0);
}

document.addEventListener("DOMContentLoaded", initExam);
