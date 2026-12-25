"use strict";

/* Summary training, writing part: one line per sentence against the clock, while the
   sentences already covered are blurred. summary-review.js shows the saved result.
   Uses the open passage (state) and the mode switches of reader.js. */

const TARGETS_STORAGE_KEY = "toefl_summary_targets_v1";

const summaryUiState = {
  split: null,
  currentLine: 0,
  startedAt: null,
  timerId: null,
  elapsedSec: 0,
  activeTab: "review",
  rereadTimerId: null,
  rereadStartedAt: null,
  lastRereadWpm: null,
  editingTargets: false,
  copyDraft: "",
};

function loadSummaryTargets() {
  try {
    const raw = localStorage.getItem(TARGETS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SUMMARY_TARGETS };
    return sanitizeSummaryTargets(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SUMMARY_TARGETS };
  }
}

function saveSummaryTargets(targets) {
  const clean = sanitizeSummaryTargets(targets);
  try {
    localStorage.setItem(TARGETS_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage errors in restricted environments.
  }
  return clean;
}

function stopSummaryTimers() {
  if (summaryUiState.timerId) {
    clearInterval(summaryUiState.timerId);
    summaryUiState.timerId = null;
  }
  if (summaryUiState.rereadTimerId) {
    clearInterval(summaryUiState.rereadTimerId);
    summaryUiState.rereadTimerId = null;
  }
}

function passageWordCount(passage) {
  return (passage && passage.word_count) || countWords(passage && passage.body);
}

function summaryHeaderLinks() {
  return `<a href="#" id="to-solve-mode">✏️ Solve</a> · <a href="#" id="to-study-mode">📖 Study</a>`;
}

function bindHeaderModeLinks() {
  const solveLink = qs("#to-solve-mode");
  if (solveLink) {
    solveLink.addEventListener("click", (e) => {
      e.preventDefault();
      stopSummaryTimers();
      startSolveMode();
    });
  }
  const studyLink = qs("#to-study-mode");
  if (studyLink) {
    studyLink.addEventListener("click", (e) => {
      e.preventDefault();
      stopSummaryTimers();
      startStudyMode();
    });
  }
}

function startSummarizeMode(options = {}) {
  stopTimer();
  stopSummaryTimers();

  const passage = state.passage;
  summaryUiState.split = splitIntoSentences(passage.body);
  summaryUiState.currentLine = 0;
  summaryUiState.elapsedSec = 0;
  summaryUiState.lastRereadWpm = null;
  summaryUiState.editingTargets = false;

  const latest = options.forceNew ? null : Summaries.latest(passage.id);
  if (latest) {
    showSummaryReview(latest);
    return;
  }

  renderSummarizeTraining(options.initialText || "");
}

function renderSummarizeTraining(initialText) {
  const passage = state.passage;
  const total = summaryUiState.split.totalSentences;
  const targets = loadSummaryTargets();
  const targetSec = targetSecondsForPassage(passageWordCount(passage), targets.paceWpm);
  summaryUiState.startedAt = Date.now();
  summaryUiState.elapsedSec = 0;

  qs("#header-status").innerHTML =
    `<span id="sum-pos">Sentence 1 of ${total}</span> | ` +
    `⏱ <span id="sum-timer">0:00</span> <span class="hint">/ ${formatElapsed(targetSec)}</span> | ` +
    summaryHeaderLinks();
  bindHeaderModeLinks();

  renderBlurrablePassage();

  qs("#right-pane").innerHTML = `
    <div class="summary-editor">
      <div class="summary-editor-top">
        <div>
          <h3 class="summary-heading">Summarize in English</h3>
          <p class="hint">Write one line per sentence (no line break inside a sentence). Press <b>Enter</b> when a sentence ends to blur it. Move up to an earlier line to unblur.</p>
          <p class="hint">Target: <b>≤ ${formatElapsed(targetSec)}</b> · <b>≥ ${targets.paceWpm} WPM</b></p>
        </div>
      </div>
      <textarea id="summary-input" class="summary-input" placeholder="Line 1: summarize sentence 1 in simple English, then press Enter for sentence 2...">${escapeHtml(initialText)}</textarea>
      <div class="summary-meta-row">
        <span id="summary-line-counter" class="hint">Line 1 of ${total} · 0 words</span>
        <div class="btn-row">
          <button id="summary-submit" class="primary" disabled>Finish</button>
        </div>
      </div>
    </div>`;

  const input = qs("#summary-input");
  const submitBtn = qs("#summary-submit");

  const syncState = () => {
    const line = cursorLineIndex(input.value, input.selectionStart);
    const lineChanged = line !== summaryUiState.currentLine;
    summaryUiState.currentLine = line;
    applyPassageBlur(lineChanged);

    const shownLine = Math.min(line + 1, total);
    const words = countWords(input.value);
    const posEl = qs("#sum-pos");
    if (posEl) posEl.textContent = line >= total ? `All ${total} sentences done` : `Sentence ${shownLine} of ${total}`;
    const counterEl = qs("#summary-line-counter");
    if (counterEl) {
      const lineLabel = line >= total ? `Finished ${total} sentences` : `Line ${shownLine} of ${total}`;
      counterEl.textContent = `${lineLabel} · ${words} ${words === 1 ? "word" : "words"}`;
    }
    submitBtn.disabled = words === 0;
  };

  for (const evt of ["input", "keyup", "click", "mouseup", "focus"]) {
    input.addEventListener(evt, syncState);
  }

  submitBtn.addEventListener("click", () => finishSummarize(input.value));

  summaryUiState.timerId = setInterval(() => {
    summaryUiState.elapsedSec = Math.floor((Date.now() - summaryUiState.startedAt) / 1000);
    const el = qs("#sum-timer");
    if (el) {
      el.textContent = formatElapsed(summaryUiState.elapsedSec);
      el.classList.toggle("over", targetSec > 0 && summaryUiState.elapsedSec > targetSec);
    }
  }, 1000);

  input.focus();
  syncState();
}

function renderBlurrablePassage() {
  const pane = qs("#passage-pane");
  pane.innerHTML = "";
  for (const para of summaryUiState.split.paragraphs) {
    const p = document.createElement("p");
    para.sentences.forEach((sent, idx) => {
      if (idx > 0) p.appendChild(document.createTextNode(" "));
      const span = document.createElement("span");
      span.className = "summary-sentence";
      span.dataset.sentenceIndex = String(sent.index);
      span.textContent = sent.text;
      p.appendChild(span);
    });
    pane.appendChild(p);
  }
}

function applyPassageBlur(scrollCurrent) {
  const states = sentenceBlurStates(summaryUiState.split.totalSentences, summaryUiState.currentLine);
  let currentEl = null;
  document.querySelectorAll("#passage-pane .summary-sentence").forEach((el) => {
    const idx = Number(el.dataset.sentenceIndex);
    const st = states[idx];
    if (!st) return;
    el.classList.toggle("blurred", st.blurred);
    el.classList.toggle("current", st.current);
    if (st.current) currentEl = el;
  });
  if (scrollCurrent && currentEl && typeof currentEl.scrollIntoView === "function") {
    currentEl.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

async function finishSummarize(summaryText) {
  stopSummaryTimers();
  const elapsedSec = Math.max(1, Math.floor((Date.now() - summaryUiState.startedAt) / 1000));
  const passage = state.passage;
  const wordCount = passageWordCount(passage);
  const wpm = computeWpm(wordCount, elapsedSec);

  const summary = {
    summaryId: newRecordId("s"),
    passageId: passage.id,
    text: summaryText,
    elapsedSec,
    wpm,
    sentenceCount: summaryUiState.split.totalSentences,
    writtenAt: new Date().toISOString(),
  };

  // Unblur the passage as soon as writing finishes.
  document.querySelectorAll("#passage-pane .summary-sentence").forEach((el) => {
    el.classList.remove("blurred", "current");
  });

  await saveAndReview(summary);
}

async function saveAndReview(summary) {
  try {
    await Summaries.saveSummary(summary);
  } catch (err) {
    showSummaryError(summary, `Could not save your summary: ${err.message}`);
    return;
  }
  showSummaryReview({ summary, analysis: null });
}

function showSummaryError(summary, message) {
  qs("#header-status").innerHTML = `⚠ Not saved | ${summaryHeaderLinks()}`;
  bindHeaderModeLinks();
  qs("#right-pane").innerHTML = `
    <div class="summary-review">
      <p class="error">${escapeHtml(message)}</p>
      <p class="hint">Your summary is kept below so you will not lose it.</p>
      <pre class="essay-text">${escapeHtml(summary.text)}</pre>
      <div class="btn-row">
        <button id="retry-save" class="primary">Save again</button>
        <button id="edit-summary-again">Edit summary</button>
      </div>
    </div>`;
  qs("#retry-save").addEventListener("click", () => saveAndReview(summary));
  qs("#edit-summary-again").addEventListener("click", () =>
    startSummarizeMode({ forceNew: true, initialText: summary.text }));
}
