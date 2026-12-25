"use strict";

/* Switches between writing and the saved essay on one screen. An essay graded by an
   earlier version of the app still shows its grade. */

const state = {
  prompt: null,
  startedAt: null,
  timerId: null,
  elapsedSec: 0,
};

async function initEditor() {
  const promptId = new URLSearchParams(location.search).get("id");
  const promptPane = qs("#prompt-pane");

  try {
    await Essays.init();
  } catch (err) {
    console.warn("Could not load study records:", err);
  }

  try {
    state.prompt = await loadData(`writing/${encodeURIComponent(promptId)}.json`);
  } catch (err) {
    promptPane.innerHTML =
      `<p class="error">Could not load the prompt (${escapeHtml(err.message)}).</p>`;
    return;
  }

  qs("#header-title").textContent = state.prompt.title;
  promptPane.innerHTML = promptHtml(state.prompt);

  const previous = Essays.latest(promptId);
  if (previous && previous.grade) {
    showResult(previous.essay, previous.grade);
  } else if (previous) {
    showSubmitted(previous.essay);
  } else {
    showWriting();
  }
}

function promptHtml(prompt) {
  if (prompt.type === "discussion") {
    const discussion = prompt.discussion;
    if (!discussion || !discussion.professor_post || !Array.isArray(discussion.student_posts)) {
      return `<p class="error">The prompt data is broken (invalid discussion field).</p>`;
    }
    const posts = [discussion.professor_post, ...discussion.student_posts];
    return `
      <h2>${escapeHtml(prompt.title)}</h2>
      <p class="hint">${escapeHtml(prompt.instructions)}</p>
      ${posts.map((post, i) => `
        <div class="post ${i === 0 ? "post-professor" : ""}">
          <p class="post-name">${escapeHtml(post.name)}</p>
          <p>${escapeHtml(post.text)}</p>
        </div>`).join("")}`;
  }
  return `
    <h2>${escapeHtml(prompt.title)}</h2>
    <p class="hint">${escapeHtml(prompt.instructions)}</p>
    <div class="post"><p>${escapeHtml(prompt.situation)}</p></div>
    <p class="meta">To: ${escapeHtml(prompt.recipient)}</p>
    <p class="meta">Points to cover:</p>
    <ul>${prompt.must_include.map((x) => `<li>${escapeHtml(x)}</li>`).join("")}</ul>`;
}

// --- Writing ---

function showWriting(initialText = "") {
  qs("#header-status").textContent = "";
  qs("#right-pane").innerHTML = `
    <div class="pane-header">
      <span id="timer">0m 0s</span>
      <span class="meta">Target ${state.prompt.target_minutes} min</span>
    </div>
    <textarea id="essay-input" placeholder="Write your essay here">${escapeHtml(initialText)}</textarea>
    <p class="meta"><span id="word-count">0</span> words</p>
    <button id="submit-button" class="button primary" disabled>Finish</button>`;

  const input = qs("#essay-input");
  const button = qs("#submit-button");
  const syncCounter = () => {
    const words = countWords(input.value);
    qs("#word-count").textContent = words;
    button.disabled = words === 0;
  };
  input.addEventListener("input", syncCounter);
  syncCounter(); // also reflect text pre-filled by a draft restore (the rewrite button)
  button.addEventListener("click", () => submitEssay(input.value));
  input.focus();
  startTimer();
}

function startTimer() {
  state.startedAt = Date.now();
  state.timerId = setInterval(() => {
    state.elapsedSec = Math.floor((Date.now() - state.startedAt) / 1000);
    const label = qs("#timer");
    if (!label) return;
    label.textContent = minSecLabel(state.elapsedSec);
    label.classList.toggle("over", state.elapsedSec > state.prompt.target_minutes * 60);
  }, 1000);
}

function stopTimer() {
  if (state.timerId) clearInterval(state.timerId);
  state.timerId = null;
}

// --- Submit ---

async function submitEssay(text) {
  stopTimer();
  const essay = {
    essayId: newRecordId("e"),
    promptId: state.prompt.id,
    promptType: state.prompt.type,
    text,
    elapsedSec: state.elapsedSec,
    writtenAt: new Date().toISOString(),
  };
  await saveEssay(essay);
}

async function saveEssay(essay) {
  try {
    await Essays.saveEssay(essay);
  } catch (err) {
    showSaveError(essay, err.message);
    return;
  }
  showSubmitted(essay);
}

// --- Result ---

// The grade is JSON an AI returned, saved verbatim to essays.jsonl, and its types are
// guaranteed nowhere.
// Always escape it before inserting it into innerHTML.
// If overall is not a finite number from 0 to 5, fall back to showing "?".
// criteria/corrections are not guaranteed to be arrays either, so anything that is not
// an array is treated as an empty array.
function safeScore(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 5) return null;
  return value;
}

function showResult(essay, grade) {
  const overall = safeScore(grade.overall);
  const overallLabel = overall === null ? "?" : escapeHtml(overall);
  const criteria = Array.isArray(grade.criteria) ? grade.criteria : [];
  const corrections = Array.isArray(grade.corrections) ? grade.corrections : [];
  qs("#header-status").textContent =
    `${overall === null ? "?" : overall}/5 · ${minSecLabel(essay.elapsedSec)}`;
  qs("#right-pane").innerHTML = `
    <div class="pane-header"><h3>Overall ${overallLabel} / 5</h3></div>
    ${criteria.map((c) => `
      <div class="criterion">
        <p class="criterion-name">${escapeHtml(c && c.name)} <strong>${escapeHtml(c && c.score)}/5</strong></p>
        <p>${escapeHtml(c && c.comment)}</p>
      </div>`).join("")}
    <h3>Corrections</h3>
    ${corrections.length
      ? corrections.map((c) => `
        <div class="correction">
          <p class="original">${escapeHtml(c && c.original)}</p>
          <p class="revised">→ ${escapeHtml(c && c.revised)}</p>
          <p class="meta">${escapeHtml(c && c.reason)}</p>
        </div>`).join("")
      : `<p class="hint">Nothing to correct.</p>`}
    <h3>Summary</h3>
    <p>${escapeHtml(grade.summary || "")}</p>
    <div class="card-actions">
      <button id="rewrite-button" class="button primary">Write again</button>
      <a class="button" href="writing.html">Back to the list</a>
    </div>`;
  qs("#rewrite-button")
    .addEventListener("click", () => { state.elapsedSec = 0; showWriting(); });
}

function showSubmitted(essay) {
  const graded = Essays.latestWithResult(essay.promptId);
  qs("#header-status").textContent = "";
  qs("#right-pane").innerHTML = `
    <div class="pane-header"><h3>Saved</h3></div>
    <p class="meta">Written in ${minSecLabel(essay.elapsedSec)} · ${countWords(essay.text)} words · Not graded</p>
    <pre class="essay-text">${escapeHtml(essay.text)}</pre>
    <div class="card-actions">
      <button id="rewrite-button" class="button primary">Revise</button>
      ${graded ? `<button id="view-graded-button" class="button">View last graded essay</button>` : ""}
      <a class="button" href="writing.html">Back to the list</a>
    </div>`;
  qs("#rewrite-button")
    .addEventListener("click", () => { state.elapsedSec = 0; showWriting(essay.text); });
  if (graded) {
    qs("#view-graded-button").addEventListener("click", () => showResult(graded.essay, graded.grade));
  }
}

function showSaveError(essay, message) {
  qs("#header-status").textContent = "";
  qs("#right-pane").innerHTML = `
    <div class="pane-header"><h3>Could not save</h3></div>
    <p class="error">${escapeHtml(message)}</p>
    <p class="hint">Your essay is not saved yet. Try again, or copy the text below.</p>
    <pre class="essay-text">${escapeHtml(essay.text)}</pre>
    <div class="card-actions">
      <button id="retry-button" class="button primary">Save again</button>
    </div>`;
  qs("#retry-button")
    .addEventListener("click", () => saveEssay(essay));
}

document.addEventListener("DOMContentLoaded", initEditor);
