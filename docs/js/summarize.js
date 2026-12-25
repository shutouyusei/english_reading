"use strict";

/* Reading Summary Training & Review mode.
   Pure helpers are exported for Node unit tests. */

const COMMON_ABBREVIATIONS = new Set([
  "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc",
  "fig", "no", "vol", "pp", "ed", "al", "ca", "approx",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
]);

const DEFAULT_SUMMARY_TARGETS = Object.freeze({
  score: 8,
  paceWpm: 120,
});

const TARGETS_STORAGE_KEY = "toefl_summary_targets_v1";

function isAbbreviationBeforePeriod(paragraph, periodIndex) {
  let start = periodIndex - 1;
  while (start >= 0 && /[A-Za-z.]/.test(paragraph[start])) start -= 1;
  const token = paragraph.slice(start + 1, periodIndex);
  if (!token) return false;
  if (COMMON_ABBREVIATIONS.has(token.toLowerCase())) return true;
  // Single-letter initials or dotted abbreviations such as "U.S." / "e.g." / "J."
  if (/^(?:[A-Za-z]\.)*[A-Za-z]$/.test(token)) return true;
  return false;
}

/** Splits passage body (paragraphs separated by blank lines) into numbered sentences. */
function splitIntoSentences(body) {
  const rawParagraphs = String(body || "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const paragraphs = [];
  let nextIndex = 0;

  for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx += 1) {
    const text = rawParagraphs[pIdx];
    const sentences = [];
    const boundaryRe = /([.!?])(["”’')\]]*)(\s+)/g;
    let start = 0;
    let match;

    while ((match = boundaryRe.exec(text)) !== null) {
      const punct = match[1];
      const punctPos = match.index;
      const afterSpacePos = match.index + match[0].length;
      const nextChar = text.slice(afterSpacePos).replace(/^["“‘'(\[]+/, "")[0] || "";

      if (punct === ".") {
        if (isAbbreviationBeforePeriod(text, punctPos)) continue;
        // If the next word starts with a lowercase letter, it is almost certainly not a new sentence.
        if (nextChar && /^[a-z]$/.test(nextChar)) continue;
      }

      const end = punctPos + punct.length + match[2].length;
      const chunk = text.slice(start, end).trim();
      if (chunk) {
        sentences.push({ index: nextIndex, text: chunk });
        nextIndex += 1;
      }
      start = afterSpacePos;
    }

    const tail = text.slice(start).trim();
    if (tail) {
      sentences.push({ index: nextIndex, text: tail });
      nextIndex += 1;
    }

    paragraphs.push({ index: pIdx, sentences });
  }

  return { paragraphs, totalSentences: nextIndex };
}

/** Returns the 0-based line index where the cursor currently sits in a textarea. */
function cursorLineIndex(text, selectionStart) {
  const str = String(text || "");
  const pos = typeof selectionStart === "number" && Number.isFinite(selectionStart)
    ? Math.max(0, Math.min(selectionStart, str.length))
    : str.length;
  let line = 0;
  for (let i = 0; i < pos; i += 1) {
    if (str[i] === "\n") line += 1;
  }
  return line;
}

/** Computes blur & current-sentence state for each sentence given the active cursor line.
    When the user presses Enter to move to line k, sentences 0..k-1 are blurred.
    When the user moves the cursor back up to an earlier line, blur disappears for >= currentLine. */
function sentenceBlurStates(totalSentences, currentLine) {
  const active = Math.max(0, Number.isFinite(currentLine) ? Math.floor(currentLine) : 0);
  const states = [];
  for (let i = 0; i < totalSentences; i += 1) {
    states.push({
      blurred: i < active,
      current: i === active,
    });
  }
  return states;
}

function computeWpm(wordCount, elapsedSec) {
  const words = typeof wordCount === "number" && Number.isFinite(wordCount) && wordCount > 0 ? wordCount : 0;
  const sec = typeof elapsedSec === "number" && Number.isFinite(elapsedSec) && elapsedSec > 0 ? elapsedSec : 0;
  if (!words || !sec) return 0;
  return Math.round((words / sec) * 60);
}

function safeSummaryScore(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 10) return null;
  return Math.round(value);
}

/** Sanitizes target settings into valid score (1..10) and pace (40..300 WPM). */
function sanitizeSummaryTargets(raw) {
  const rawScore = raw && Number(raw.score);
  const rawPace = raw && Number(raw.paceWpm);
  const score = Number.isFinite(rawScore)
    ? Math.max(1, Math.min(10, Math.round(rawScore)))
    : DEFAULT_SUMMARY_TARGETS.score;
  const paceWpm = Number.isFinite(rawPace)
    ? Math.max(40, Math.min(300, Math.round(rawPace)))
    : DEFAULT_SUMMARY_TARGETS.paceWpm;
  return { score, paceWpm };
}

/** Computes target seconds for a passage given word count and target pace (WPM). */
function targetSecondsForPassage(wordCount, paceWpm) {
  const words = typeof wordCount === "number" && Number.isFinite(wordCount) && wordCount > 0 ? wordCount : 0;
  const pace = typeof paceWpm === "number" && Number.isFinite(paceWpm) && paceWpm > 0
    ? paceWpm
    : DEFAULT_SUMMARY_TARGETS.paceWpm;
  if (!words) return 0;
  return Math.max(1, Math.round((words / pace) * 60));
}

/** Compares actual score, time, and pace against targets. */
function evaluateSummaryTargets({ score, elapsedSec, wpm, wordCount, targets }) {
  const cleanTargets = sanitizeSummaryTargets(targets);
  const targetSec = targetSecondsForPassage(wordCount, cleanTargets.paceWpm);
  const actualScore = safeSummaryScore(score);
  const actualSec = typeof elapsedSec === "number" && Number.isFinite(elapsedSec) && elapsedSec >= 0
    ? Math.round(elapsedSec)
    : 0;
  const actualWpm = typeof wpm === "number" && Number.isFinite(wpm) && wpm >= 0
    ? Math.round(wpm)
    : computeWpm(wordCount, actualSec);

  return {
    targets: { ...cleanTargets, timeSec: targetSec },
    score: actualScore === null
      ? null
      : {
          actual: actualScore,
          target: cleanTargets.score,
          met: actualScore >= cleanTargets.score,
          diff: actualScore - cleanTargets.score,
        },
    time: {
      actualSec,
      targetSec,
      met: targetSec > 0 ? actualSec <= targetSec : true,
      diffSec: targetSec > 0 ? actualSec - targetSec : 0,
    },
    pace: {
      actualWpm,
      targetWpm: cleanTargets.paceWpm,
      met: actualWpm >= cleanTargets.paceWpm,
      diffWpm: actualWpm - cleanTargets.paceWpm,
    },
  };
}

/** Extracts the review fields safely from any saved summary analysis record. */
function normalizeSummaryReview(analysis) {
  const safe = analysis && typeof analysis === "object" ? analysis : {};
  return {
    score: safeSummaryScore(safe.score),
    overall: typeof safe.overall === "string" ? safe.overall : "",
    modelSummary: typeof safe.model_summary === "string" ? safe.model_summary : "",
  };
}

function normalizeCopyWord(word) {
  return String(word || "")
    .toLowerCase()
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
}

/** Compares a student's copy-writing input word by word against the model summary. */
function compareCopyText(modelText, typedText) {
  const modelWords = String(modelText || "").trim()
    ? String(modelText || "").trim().split(/\s+/)
    : [];
  const rawTyped = String(typedText || "");
  const trimmedTyped = rawTyped.trim();
  const typedWords = trimmedTyped ? trimmedTyped.split(/\s+/) : [];
  const endsWithSpace = /\s$/.test(rawTyped);

  let matchedCount = 0;
  let wrongCount = 0;
  let activePrefixIndex = -1;

  if (!endsWithSpace && typedWords.length > 0 && typedWords.length <= modelWords.length) {
    const lastIdx = typedWords.length - 1;
    const targetNorm = normalizeCopyWord(modelWords[lastIdx]);
    const typedNorm = normalizeCopyWord(typedWords[lastIdx]);
    if (typedNorm && typedNorm !== targetNorm && targetNorm.startsWith(typedNorm)) {
      activePrefixIndex = lastIdx;
    }
  }

  const nextIndex = activePrefixIndex !== -1 ? activePrefixIndex : typedWords.length;

  const words = modelWords.map((word, idx) => {
    if (idx === activePrefixIndex) {
      return { text: word, status: "next" };
    }
    if (idx >= typedWords.length) {
      return {
        text: word,
        status: idx === nextIndex ? "next" : "todo",
      };
    }
    const targetNorm = normalizeCopyWord(word);
    const typedNorm = normalizeCopyWord(typedWords[idx]);

    if (typedNorm === targetNorm) {
      matchedCount += 1;
      return { text: word, status: "ok" };
    }
    wrongCount += 1;
    return { text: word, status: "ng" };
  });

  const extraWords = Math.max(0, typedWords.length - modelWords.length);
  const complete = modelWords.length > 0 && matchedCount === modelWords.length && wrongCount === 0 && extraWords === 0;

  return {
    words,
    total: modelWords.length,
    matchedCount,
    wrongCount,
    extraWords,
    complete,
  };
}

if (typeof module !== "undefined") {
  module.exports = {
    DEFAULT_SUMMARY_TARGETS,
    splitIntoSentences,
    cursorLineIndex,
    sentenceBlurStates,
    computeWpm,
    safeSummaryScore,
    sanitizeSummaryTargets,
    targetSecondsForPassage,
    evaluateSummaryTargets,
    normalizeSummaryReview,
    compareCopyText,
  };
}

/* ---------- Browser UI ---------- */

const summaryUiState = {
  split: null,
  currentLine: 0,
  startedAt: null,
  timerId: null,
  elapsedSec: 0,
  activeTab: "review",
  currentEntry: null,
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

function newSummaryId() {
  const stamp = new Date().toISOString().replace(/[^0-9A-Za-z]/g, "").slice(0, 15);
  const salt = Math.random().toString(36).slice(2, 6);
  return `s_${stamp}_${salt}`;
}

function countSummaryWords(text) {
  const trimmed = String(text || "").trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function passageWordCount(passage) {
  return (passage && passage.word_count) || countSummaryWords(passage && passage.body);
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
  summaryUiState.copyDraft = "";

  const latest = !options.forceNew && window.Summaries ? window.Summaries.latest(passage.id) : null;
  if (latest && latest.analysis && !options.forceNew) {
    showSummaryReview(latest);
    return;
  }

  renderSummarizeTraining(options.initialText || "", latest);
}

function renderSummarizeTraining(initialText, previousEntry) {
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

  const reviewLinkHtml = previousEntry && previousEntry.analysis
    ? `<button id="view-last-review" type="button">View last review</button>`
    : "";

  qs("#right-pane").innerHTML = `
    <div class="summary-editor">
      <div class="summary-editor-top">
        <div>
          <h3 class="summary-heading">Summarize in English</h3>
          <p class="hint">Write one line per sentence (no line break inside a sentence). Press <b>Enter</b> when a sentence ends to blur it. Move up to an earlier line to unblur.</p>
          <p class="hint">Target: <b>${targets.score}/10</b> · <b>≤ ${formatElapsed(targetSec)}</b> · <b>≥ ${targets.paceWpm} WPM</b></p>
        </div>
      </div>
      <textarea id="summary-input" class="summary-input" placeholder="Line 1: summarize sentence 1 in simple English, then press Enter for sentence 2...">${escapeHtml(initialText)}</textarea>
      <div class="summary-meta-row">
        <span id="summary-line-counter" class="hint">Line 1 of ${total} · 0 words</span>
        <div class="btn-row">
          ${reviewLinkHtml}
          <button id="summary-submit" class="primary" disabled>Finish &amp; Analyze</button>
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
    const words = countSummaryWords(input.value);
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

  const viewLastBtn = qs("#view-last-review");
  if (viewLastBtn && previousEntry && previousEntry.analysis) {
    viewLastBtn.addEventListener("click", () => {
      stopSummaryTimers();
      showSummaryReview(previousEntry);
    });
  }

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
    summaryId: newSummaryId(),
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

  if (!window.Summaries) {
    showWebSelfReview(summary);
    return;
  }

  try {
    await window.Summaries.saveSummary(summary);
  } catch (err) {
    showSummaryError(summary, `Could not save your summary: ${err.message}`);
    return;
  }

  await runSummaryAnalysis(summary);
}

async function runSummaryAnalysis(summary) {
  showSummaryAnalyzing();
  let analysis;
  try {
    analysis = await window.Summaries.analyze({
      passageId: summary.passageId,
      summaryText: summary.text,
    });
  } catch (err) {
    showSummaryError(summary, err.message || String(err));
    return;
  }

  const row = {
    ...analysis,
    summaryId: summary.summaryId,
    analyzedAt: new Date().toISOString(),
  };
  try {
    await window.Summaries.saveAnalysis(row);
  } catch (err) {
    showSummaryError(summary, `Could not save the analysis: ${err.message}`);
    return;
  }

  summaryUiState.copyDraft = "";
  showSummaryReview({ summary, analysis: row });
}

function showSummaryAnalyzing() {
  const startedAt = Date.now();
  qs("#header-status").innerHTML = `Analyzing… | ${summaryHeaderLinks()}`;
  bindHeaderModeLinks();
  qs("#right-pane").innerHTML = `
    <div class="grading">
      <p><b>Analyzing your summary…</b></p>
      <p class="hint">Usually takes 10–20 seconds. <span id="summary-analyzing-elapsed">0</span>s elapsed</p>
    </div>`;
  const tick = setInterval(() => {
    const el = qs("#summary-analyzing-elapsed");
    if (!el) {
      clearInterval(tick);
      return;
    }
    el.textContent = String(Math.floor((Date.now() - startedAt) / 1000));
  }, 1000);
}

function showSummaryError(summary, message) {
  qs("#header-status").innerHTML = `⚠ Analysis failed | ${summaryHeaderLinks()}`;
  bindHeaderModeLinks();
  qs("#right-pane").innerHTML = `
    <div class="summary-review">
      <p class="error">${escapeHtml(message)}</p>
      <p class="hint">Your summary is kept below so you will not lose it.</p>
      <pre class="essay-text">${escapeHtml(summary.text)}</pre>
      <div class="btn-row">
        <button id="retry-analyze" class="primary">Retry analysis</button>
        <button id="edit-summary-again">Edit summary</button>
      </div>
    </div>`;
  qs("#retry-analyze").addEventListener("click", () => runSummaryAnalysis(summary));
  qs("#edit-summary-again").addEventListener("click", () =>
    startSummarizeMode({ forceNew: true, initialText: summary.text }));
}

function showWebSelfReview(summary) {
  const entry = {
    summary,
    analysis: {
      score: null,
      overall: "AI summary analysis is available in the desktop app. You can review your summary alongside the passage and click any word for vocabulary notes.",
      issues: [],
      model_summary: "",
    },
  };
  showSummaryReview(entry);
}

/* ---------- Review Screen ---------- */

function showSummaryReview(entry) {
  stopSummaryTimers();
  summaryUiState.currentEntry = entry;
  summaryUiState.activeTab = "review";
  summaryUiState.copyDraft = "";

  const review = normalizeSummaryReview(entry.analysis);
  const { summary } = entry;
  const scoreBadge = review.score === null ? "" : `Score ${review.score}/10 · `;
  qs("#header-status").innerHTML =
    `${scoreBadge}⏱ ${formatElapsed(summary.elapsedSec)} (${summary.wpm || 0} WPM) | ` +
    summaryHeaderLinks();
  bindHeaderModeLinks();

  const solveUrl = `${window.READER_URL}?id=${state.passage.id}&mode=solve`;
  const studySource = buildStudySource(state.passage, Store.latest(state.passage.id), solveUrl);

  renderReviewPassage(studySource);
  renderSummaryReviewPanel(studySource, entry, review);
}

function renderReviewPassage(source) {
  const keys = new Set(Object.keys(source.vocab).map((w) => w.toLowerCase()));
  const pane = qs("#passage-pane");
  pane.innerHTML = "";

  for (const line of source.lines) {
    const p = document.createElement("p");
    for (const part of tokenize(line.text)) {
      if (!part.isWord) {
        p.appendChild(document.createTextNode(part.text));
        continue;
      }
      const span = document.createElement("span");
      const key = findVocabKey(part.text, keys);
      span.textContent = part.text;
      span.className = key ? "w vocab-word" : "w";
      span.addEventListener("click", () => onReviewWordClick(source, part.text, key, span));
      p.appendChild(span);
    }
    pane.appendChild(p);
  }
}

function onReviewWordClick(source, surface, key, span) {
  document.querySelectorAll(".w.active").forEach((el) => el.classList.remove("active"));
  span.classList.add("active");
  studyState.selectedWord = key || surface.toLowerCase();
  if (!studyState.history.includes(studyState.selectedWord)) {
    studyState.history.unshift(studyState.selectedWord);
  }
  const copyEl = qs("#copy-input");
  if (copyEl) summaryUiState.copyDraft = copyEl.value;
  summaryUiState.activeTab = "vocab";
  const review = normalizeSummaryReview(summaryUiState.currentEntry.analysis);
  renderSummaryReviewPanel(source, summaryUiState.currentEntry, review);
  qs("#right-pane").scrollIntoView({ block: "nearest", behavior: "smooth" });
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
      const copyEl = qs("#copy-input");
      if (copyEl) summaryUiState.copyDraft = copyEl.value;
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
    : `<div class="metric-card">
        <div class="metric-label">Score</div>
        <div class="metric-value">—</div>
        <div class="metric-target">Target: ≥ ${evalResult.targets.score}/10</div>
      </div>`;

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
        <label>Target score (1–10)
          <input id="target-score-input" type="number" min="1" max="10" value="${evalResult.targets.score}">
        </label>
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
      </div>
    </div>`;

  // Target editing
  qs("#toggle-targets-btn").addEventListener("click", () => {
    const copyEl = qs("#copy-input");
    if (copyEl) summaryUiState.copyDraft = copyEl.value;
    summaryUiState.editingTargets = !summaryUiState.editingTargets;
    renderSummaryReviewTab(source, entry, review);
  });

  const targetsForm = qs("#targets-form");
  if (targetsForm) {
    targetsForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const copyEl = qs("#copy-input");
      if (copyEl) summaryUiState.copyDraft = copyEl.value;
      saveSummaryTargets({
        score: Number(qs("#target-score-input").value),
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
