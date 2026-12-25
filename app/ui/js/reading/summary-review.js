"use strict";

/* Summary training, review part: time and pace against the targets, a fast re-read, and
   the word notes. A summary analysed by an earlier version of the app also shows its
   score and the model summary to copy. Shares summaryUiState with summary-training.js. */

function showSummaryReview(entry) {
  stopSummaryTimers();
  summaryUiState.activeTab = "review";
  summaryUiState.copyDraft = "";

  const review = normalizeSummaryReview(entry.analysis);
  const { summary } = entry;
  const scoreBadge = review.score === null ? "" : `Score ${review.score}/10 · `;
  qs("#header-status").innerHTML =
    `${scoreBadge}⏱ ${formatElapsed(summary.elapsedSec)} (${summary.wpm || 0} WPM) | ` +
    summaryHeaderLinks();
  bindHeaderModeLinks();

  const studySource = currentStudySource();
  renderClickableLines(studySource, () => {
    keepCopyDraft();
    summaryUiState.activeTab = "vocab";
    renderSummaryReviewPanel(studySource, entry, review);
  });
  renderSummaryReviewPanel(studySource, entry, review);
}

/** The panel is rebuilt on every change, so text being typed must be kept first. */
function keepCopyDraft() {
  const input = qs("#copy-input");
  if (input) summaryUiState.copyDraft = input.value;
}

function renderSummaryReviewPanel(source, entry, review) {
  qs("#right-pane").innerHTML = `
    <div class="tabs">
      <button class="tab${summaryUiState.activeTab === "review" ? " on" : ""}" data-tab="review">Summary Review</button>
      <button class="tab${summaryUiState.activeTab === "vocab" ? " on" : ""}" data-tab="vocab">Vocabulary</button>
    </div>
    <div id="panel-body"></div>`;

  document.querySelectorAll("#right-pane .tab").forEach((btn) =>
    btn.addEventListener("click", () => {
      keepCopyDraft();
      summaryUiState.activeTab = btn.dataset.tab;
      renderSummaryReviewPanel(source, entry, review);
    }));

  if (summaryUiState.activeTab === "vocab") {
    renderVocabTab(source);
  } else {
    renderSummaryReviewTab(source, entry, review);
  }
}

function formatSignedSec(diffSec) {
  const abs = Math.abs(diffSec);
  const label = formatElapsed(abs);
  return diffSec > 0 ? `+${label}` : `-${label}`;
}

function renderTargetMetricCards(summary, review, targets) {
  const evalResult = evaluateSummaryTargets({
    score: review.score,
    elapsedSec: summary.elapsedSec,
    wpm: summary.wpm,
    wordCount: passageWordCount(state.passage),
    targets,
  });

  const scoreCard = evalResult.score
    ? `<div class="metric-card ${evalResult.score.met ? "met" : "missed"}">
        <div class="metric-label">Score</div>
        <div class="metric-value">${evalResult.score.actual} <small>/ 10</small></div>
        <div class="metric-target">
          Target: ≥ ${evalResult.score.target}/10
          <span class="metric-status">${evalResult.score.met ? "✓ Met" : `${evalResult.score.diff} pt`}</span>
        </div>
      </div>`
    : "";

  const timeCard = `<div class="metric-card ${evalResult.time.met ? "met" : "missed"}">
      <div class="metric-label">Time</div>
      <div class="metric-value">${formatElapsed(evalResult.time.actualSec)}</div>
      <div class="metric-target">
        Target: ≤ ${formatElapsed(evalResult.time.targetSec)}
        <span class="metric-status">${evalResult.time.met ? "✓ Met" : formatSignedSec(evalResult.time.diffSec)}</span>
      </div>
    </div>`;

  const paceCard = `<div class="metric-card ${evalResult.pace.met ? "met" : "missed"}">
      <div class="metric-label">Pace</div>
      <div class="metric-value">${evalResult.pace.actualWpm} <small>WPM</small></div>
      <div class="metric-target">
        Target: ≥ ${evalResult.pace.targetWpm} WPM
        <span class="metric-status">${evalResult.pace.met ? "✓ Met" : `${evalResult.pace.diffWpm} WPM`}</span>
      </div>
    </div>`;

  const rereadBadge = summaryUiState.lastRereadWpm
    ? `<p class="hint">⚡ Latest fast re-read: <b>${summaryUiState.lastRereadWpm} WPM</b></p>`
    : "";

  const targetEditorHtml = summaryUiState.editingTargets
    ? `<form id="targets-form" class="targets-editor">
        ${evalResult.score ? `<label>Target score (1–10)
          <input id="target-score-input" type="number" min="1" max="10" value="${evalResult.targets.score}">
        </label>` : ""}
        <label>Target pace (WPM)
          <input id="target-pace-input" type="number" min="40" max="300" step="5" value="${evalResult.targets.paceWpm}">
        </label>
        <div class="btn-row">
          <button type="submit" class="primary">Save targets</button>
          <button type="button" id="cancel-targets-btn">Cancel</button>
        </div>
      </form>`
    : "";

  return `
    <div class="metrics-header">
      <h4>Results vs. Targets</h4>
      <button id="toggle-targets-btn" type="button" class="link-btn">${summaryUiState.editingTargets ? "Close targets" : "Edit targets"}</button>
    </div>
    <div class="summary-metrics-grid">
      ${scoreCard}
      ${timeCard}
      ${paceCard}
    </div>
    ${rereadBadge}
    ${targetEditorHtml}`;
}

function renderCopyProgressHtml(modelSummary, typedText) {
  const result = compareCopyText(modelSummary, typedText);
  const wordsHtml = result.words
    .map((w) => `<span class="copy-word copy-word-${w.status}">${escapeHtml(w.text)}</span>`)
    .join(" ");
  let statusText;
  let statusClass = "hint";
  if (result.complete) {
    statusText = `✓ Completed! (${result.total}/${result.total} words)`;
    statusClass = "copy-done";
  } else if (result.wrongCount > 0 || result.extraWords > 0) {
    const mismatches = result.wrongCount + result.extraWords;
    statusText = `${result.matchedCount} / ${result.total} words · ${mismatches} mismatch${mismatches === 1 ? "" : "es"}`;
    statusClass = "copy-warn";
  } else {
    statusText = `${result.matchedCount} / ${result.total} words copied`;
  }
  return { wordsHtml, statusText, statusClass };
}

function renderSummaryReviewTab(source, entry, review) {
  const { summary } = entry;
  const analysed = entry.analysis ? null : Summaries.latestWithResult(state.passage.id);
  const targets = loadSummaryTargets();

  const copySectionHtml = review.modelSummary
    ? (() => {
        const progress = renderCopyProgressHtml(review.modelSummary, summaryUiState.copyDraft);
        return `
          <div class="summary-section copy-section">
            <h4>Summary Answer &amp; Copy Practice</h4>
            <p class="hint">Check the model summary below and copy it word by word to practice clear English phrasing.</p>
            <p id="copy-model-text" class="summary-model copy-model-text">${progress.wordsHtml}</p>
            <textarea id="copy-input" class="summary-copy-input" placeholder="Copy the summary answer here...">${escapeHtml(summaryUiState.copyDraft)}</textarea>
            <div class="summary-meta-row">
              <span id="copy-status" class="${progress.statusClass}">${escapeHtml(progress.statusText)}</span>
              <button id="copy-clear-btn" type="button">Clear</button>
            </div>
          </div>`;
      })()
    : "";

  qs("#panel-body").innerHTML = `
    <div class="summary-review">
      ${renderTargetMetricCards(summary, review, targets)}
      ${review.overall ? `<p class="summary-overall">${escapeHtml(review.overall)}</p>` : ""}
      ${copySectionHtml}
      <details class="summary-toggle">
        <summary>Your Summary</summary>
        <pre class="essay-text">${escapeHtml(summary.text)}</pre>
      </details>
      <div id="reread-box"></div>
      <div class="btn-row">
        <button id="fast-reread-btn" class="primary">⚡ Fast Re-read</button>
        <button id="summarize-again-btn">New timed summary</button>
        <button id="review-to-solve-btn">Solve questions</button>
        ${analysed ? `<button id="view-analysed-btn">View last analysed summary</button>` : ""}
      </div>
    </div>`;

  // Target editing
  qs("#toggle-targets-btn").addEventListener("click", () => {
    keepCopyDraft();
    summaryUiState.editingTargets = !summaryUiState.editingTargets;
    renderSummaryReviewTab(source, entry, review);
  });

  const targetsForm = qs("#targets-form");
  if (targetsForm) {
    targetsForm.addEventListener("submit", (e) => {
      e.preventDefault();
      keepCopyDraft();
      const scoreInput = qs("#target-score-input");
      saveSummaryTargets({
        score: scoreInput ? Number(scoreInput.value) : targets.score,
        paceWpm: Number(qs("#target-pace-input").value),
      });
      summaryUiState.editingTargets = false;
      renderSummaryReviewTab(source, entry, review);
    });
    qs("#cancel-targets-btn").addEventListener("click", () => {
      summaryUiState.editingTargets = false;
      renderSummaryReviewTab(source, entry, review);
    });
  }

  // Live copy-writing practice
  const copyInput = qs("#copy-input");
  if (copyInput && review.modelSummary) {
    const syncCopy = () => {
      summaryUiState.copyDraft = copyInput.value;
      const progress = renderCopyProgressHtml(review.modelSummary, copyInput.value);
      const modelEl = qs("#copy-model-text");
      if (modelEl) modelEl.innerHTML = progress.wordsHtml;
      const statusEl = qs("#copy-status");
      if (statusEl) {
        statusEl.className = progress.statusClass;
        statusEl.textContent = progress.statusText;
      }
    };
    copyInput.addEventListener("input", syncCopy);
    qs("#copy-clear-btn").addEventListener("click", () => {
      copyInput.value = "";
      syncCopy();
      copyInput.focus();
    });
  }

  // Bottom actions
  if (analysed) qs("#view-analysed-btn").addEventListener("click", () => showSummaryReview(analysed));
  qs("#fast-reread-btn").addEventListener("click", () => startFastReread(source, entry, review));
  qs("#summarize-again-btn").addEventListener("click", () => startSummarizeMode({ forceNew: true }));
  qs("#review-to-solve-btn").addEventListener("click", () => {
    stopSummaryTimers();
    startSolveMode();
  });
}

function startFastReread(source, entry, review) {
  stopSummaryTimers();
  summaryUiState.rereadStartedAt = Date.now();
  const pane = qs("#passage-pane");
  if (pane) pane.scrollTop = 0;

  const box = qs("#reread-box");
  if (!box) return;
  box.innerHTML = `
    <div class="fast-reread-bar">
      <span>⚡ Re-reading for speed… <b id="reread-timer">0:00</b></span>
      <button id="reread-done-btn" class="primary">Done</button>
    </div>`;

  summaryUiState.rereadTimerId = setInterval(() => {
    const sec = Math.floor((Date.now() - summaryUiState.rereadStartedAt) / 1000);
    const el = qs("#reread-timer");
    if (el) el.textContent = formatElapsed(sec);
  }, 500);

  qs("#reread-done-btn").addEventListener("click", () => {
    const sec = Math.max(1, Math.floor((Date.now() - summaryUiState.rereadStartedAt) / 1000));
    stopSummaryTimers();
    summaryUiState.lastRereadWpm = computeWpm(passageWordCount(state.passage), sec);
    renderSummaryReviewTab(source, entry, review);
  });
}
