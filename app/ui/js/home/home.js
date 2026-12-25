"use strict";

/* Home: the practice tests, and a link to every question format on its own so that a
   format can be looked at while it is being developed. */

function examRowHtml(exam) {
  const { total } = scoreExam(examSteps(exam), []);
  const last = Exams.latest(exam.id);
  const lastLabel = last ? `. Last result: ${escapeHtml(last.score)} of ${escapeHtml(last.total)}` : "";
  return `
    <li class="home-row">
      <span><b>${escapeHtml(exam.title)}</b><br>
        <span class="hint">${total} questions, ${exam.minutes} minutes${lastLabel}</span></span>
      <a class="button primary" href="exam.html?id=${encodeURIComponent(exam.id)}">Start</a>
    </li>`;
}

function formatRowsHtml(exam) {
  return exam.parts.map((part, index) => `
    <li class="home-row">
      <span>${PART_LABELS[part.type]}${part.format ? `: ${escapeHtml(part.format)}` : ""}
        <span class="hint">${escapeHtml(exam.title)}</span></span>
      <a class="button" href="exam.html?id=${encodeURIComponent(exam.id)}&part=${index}">Open</a>
    </li>`).join("");
}

async function initHome() {
  try {
    await Exams.init();
  } catch (err) {
    console.warn("Could not load practice test records:", err);
  }
  try {
    const { exams } = await loadData("exam/index.json");
    const details = await Promise.all(exams.map((entry) => loadData(`exam/${encodeURIComponent(entry.id)}.json`)));
    qs("#exam-list").innerHTML = `<ul class="problems">${details.map(examRowHtml).join("")}</ul>`;
    qs("#format-list").innerHTML = details.map(formatRowsHtml).join("");
  } catch (err) {
    qs("#exam-list").innerHTML =
      `<p class="error">Could not load the practice tests (${escapeHtml(err.message)}).</p>`;
  }
}

document.addEventListener("DOMContentLoaded", initHome);
