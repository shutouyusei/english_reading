"use strict";

const state = {
  passage: null,
  current: 0,
  answers: [],
  startedAt: null,
  timerId: null,
};

async function init() {
  await loadRecords(Store);
  await loadRecords(Summaries);
  const params = new URLSearchParams(location.search);
  const id = params.get("id") || "";
  const rawMode = params.get("mode");
  const mode = rawMode === "study" || rawMode === "summarize" ? rawMode : "solve";
  if (!/^passage_\d+$/.test(id)) {
    renderError("No passage specified.");
    return;
  }
  try {
    state.passage = await loadData(`reading/${id}.json`);
  } catch (err) {
    renderError(`Could not load the passage (${err.message}).`);
    return;
  }
  document.title = `${state.passage.title} — TOEFL Reading`;
  qs("#header-title").textContent = state.passage.title;
  if (mode === "study") startStudyMode();
  else if (mode === "summarize") startSummarizeMode();
  else startSolveMode();
}

function renderError(message) {
  qs("#reader-main").innerHTML =
    `<p class="error">${escapeHtml(message)} <a href="reading.html">Back to the list</a></p>`;
}

/* ---------- Solve mode ---------- */

function startSolveMode() {
  stopTimer();
  stopSummaryTimers();
  state.current = 0;
  state.answers = state.passage.questions.map(() => null);
  state.startedAt = Date.now();
  state.timerId = setInterval(updateTimer, 1000);
  renderSolveHeader();
  renderSolveStep();
}

function stopTimer() {
  if (state.timerId) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
}

function elapsedSeconds() {
  return Math.floor((Date.now() - state.startedAt) / 1000);
}

function updateTimer() {
  const el = qs("#timer");
  if (el) el.textContent = formatElapsed(elapsedSeconds());
}

function renderSolveHeader() {
  qs("#header-status").innerHTML =
    `<span id="q-pos"></span> | ⏱ <span id="timer">0:00</span> | ` +
    `<a href="#" id="summarize-link">📝 Summarize</a> · ` +
    `<a href="#" id="quit-link">Quit and go to study mode</a>`;
  onLink("#summarize-link", startSummarizeMode);
  onLink("#quit-link", startStudyMode);
}

function renderSolveStep() {
  qs("#q-pos").textContent =
    `Question ${state.current + 1} of ${state.passage.questions.length}`;
  renderPassagePlain();
  renderQuestion();
}

function renderPassagePlain() {
  const question = state.passage.questions[state.current];
  const target =
    question && question.type === "Vocabulary" ? question.target_word : null;
  const pane = qs("#passage-pane");
  pane.innerHTML = "";
  for (const para of state.passage.body.split("\n\n")) {
    const p = document.createElement("p");
    for (const part of tokenize(para)) {
      if (part.isWord && target &&
          candidates(part.text).includes(target.toLowerCase())) {
        const mark = document.createElement("mark");
        mark.textContent = part.text;
        p.appendChild(mark);
      } else {
        p.appendChild(document.createTextNode(part.text));
      }
    }
    pane.appendChild(p);
  }
}

function renderQuestion() {
  renderQuestionCard({
    questions: state.passage.questions,
    answers: state.answers,
    index: state.current,
    submitLabel: "Submit",
    goTo: (index) => {
      state.current = index;
      renderSolveStep();
    },
    submit: finishSolve,
  });
}

async function finishSolve() {
  stopTimer();
  await finishQuiz({
    store: Store,
    setId: { passageId: state.passage.id },
    questions: state.passage.questions,
    answers: state.answers,
    elapsedSec: elapsedSeconds(),
  });
}

/* ---------- Study mode ---------- */

function startStudyMode() {
  stopTimer();
  stopSummaryTimers();
  qs("#header-status").innerHTML =
    `<a href="#" id="resolve-link">✏️ Solve again</a> · ` +
    `<a href="#" id="study-summarize-link">📝 Summarize</a>`;
  onLink("#resolve-link", startSolveMode);
  onLink("#study-summarize-link", startSummarizeMode);
  renderStudy(currentStudySource());
}

/** The open passage as a study source, with the latest result. */
function currentStudySource() {
  const solveUrl = `reader.html?id=${state.passage.id}&mode=solve`;
  return buildStudySource(state.passage, Store.latest(state.passage.id), solveUrl);
}

document.addEventListener("DOMContentLoaded", init);
