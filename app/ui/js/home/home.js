"use strict";

/* Home: choose a practice test from the list, or open one question format on its own to look
   at it while it is being developed. */

const examUrl = (exam) => `exam.html?id=${encodeURIComponent(exam.id)}`;

function testRowHtml(exam) {
  const { total } = countQuestions(exam);
  const last = Exams.latest(exam.id);
  const scored = isWriting(exam) ? "Sentences" : "Last result"; // the app does not score the texts
  return `
    <li><a class="test-row" href="${examUrl(exam)}">
      <b>${escapeHtml(exam.title)}</b>
      <span>${total} questions, ${isListening(exam) ? "about " : ""}${exam.minutes} minutes</span>
      <span>${last ? `${scored} ${escapeHtml(last.score)} of ${escapeHtml(last.total)}` : "Not taken yet"}</span>
      <span class="home-start">Start</span></a></li>`;
}

function testGroupHtml(name, exams) {
  if (!exams.length) return "";
  return `<li class="test-group">${name}</li>${exams.map(testRowHtml).join("")}`;
}

/** Every format once, linked to the first test that has it. */
function formatLinksHtml(exams) {
  const links = new Map();
  for (const exam of exams) {
    exam.modules.forEach((module, moduleIndex) => module.parts.forEach((part, index) => {
      const label = `${PART_LABELS[part.type]}${part.format ? `: ${part.format}` : ""}`;
      if (links.has(label)) return;
      links.set(label, `<a href="${examUrl(exam)}&module=${moduleIndex}&part=${index}">${escapeHtml(label)}</a>`);
    }));
  }
  return [...links.values()].join("");
}

async function initHome() {
  await loadRecords(Exams);
  const list = qs("#test-list");
  try {
    const index = await loadData("exam/index.json");
    const exams = await Promise.all(index.exams.map((entry) => loadData(`exam/${encodeURIComponent(entry.id)}.json`)));
    list.innerHTML = ["Reading", "Listening", "Writing"]
      .map((name) => testGroupHtml(name, exams.filter((exam) => sectionOf(exam) === name))).join("")
      || "<li>There is no practice test in data/exam/ yet.</li>";
    qs("#format-list").innerHTML = formatLinksHtml(exams);
  } catch (err) {
    // A mistake in the structure of a test file ends here too.
    list.innerHTML = `<li>Could not load the practice tests (${escapeHtml(err.message)}).</li>`;
  }
}

document.addEventListener("DOMContentLoaded", initHome);
