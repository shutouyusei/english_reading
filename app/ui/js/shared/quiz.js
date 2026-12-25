"use strict";

/* The questions of one reading passage or listening set: one card at a time in the right
   pane, then the score. Shared by reader.js and listening-player.js. */

/** Shows questions[index]. A choice is written into answers. goTo(index) must show another
    question, and submit() ends the set. */
function renderQuestionCard({ questions, answers, index, submitLabel, goTo, submit }) {
  const question = questions[index];
  const isLast = index === questions.length - 1;
  const showAnswer = () => {
    const choices = ["A", "B", "C", "D"].map((letter) => {
      const selected = answers[index] === letter ? " selected" : "";
      return `<button class="choice${selected}" data-letter="${letter}">` +
        `<b>${letter}.</b> ${escapeHtml(question.choices[letter])}</button>`;
    }).join("");
    qs("#right-pane").innerHTML = `
    <div class="question-card">
      <p><b>Q${question.id}.</b> ${escapeHtml(question.question)}</p>
      <div class="choices">${choices}</div>
      <div class="nav-row">
        <button id="back-btn" ${index === 0 ? "disabled" : ""}>← Back</button>
        <button id="next-btn" class="primary" ${answers[index] ? "" : "disabled"}>
          ${isLast ? submitLabel : "Next →"}</button>
      </div>
    </div>`;
    document.querySelectorAll(".choice").forEach((btn) =>
      btn.addEventListener("click", () => {
        answers[index] = btn.dataset.letter;
        showAnswer();
      }));
    qs("#back-btn").addEventListener("click", () => goTo(index - 1));
    qs("#next-btn").addEventListener("click", () => (isLast ? submit() : goTo(index + 1)));
  };
  showAnswer();
}

/** Saves the attempt, then shows the score. setId is the field that names the set, for
    example {passageId: "passage_001"}. */
async function finishQuiz({ store, setId, questions, answers, elapsedSec }) {
  const wrong = questions.filter((q, i) => answers[i] !== q.correct);
  const score = questions.length - wrong.length;
  // Wait for the save before rendering the result. Otherwise, moving on to review right
  // away can find store.latest() still stale and show the previous result.
  let saveError = null;
  try {
    await store.saveAttempt({
      ...setId,
      score,
      total: questions.length,
      elapsedSec,
      answers,
      finishedAt: new Date().toISOString(),
    });
  } catch (err) {
    saveError = err;
  }
  qs("#header-status").textContent = saveError
    ? `⚠ Could not save the result: ${saveError.message}`
    : `⏱ Finished in ${formatElapsed(elapsedSec)}`;
  const wrongLabel = wrong.map((q) => `Q${q.id} (${q.type})`).join(", ");
  qs("#right-pane").innerHTML = `
    <div class="result-card">
      <p class="score">${score} / ${questions.length} correct</p>
      <p class="hint">Time ${formatElapsed(elapsedSec)}${
        wrong.length ? ` | Incorrect: ${wrongLabel}` : " | 🎉 All correct"}</p>
      <button id="to-study" class="primary">📖 Review in study mode</button>
    </div>`;
  qs("#to-study").addEventListener("click", () => startStudyMode());
}
