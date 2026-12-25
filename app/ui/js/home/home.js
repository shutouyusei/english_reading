"use strict";

/* Home: start a practice test, or open one question format on its own to look at it while
   it is being developed. */

const examUrl = (exam) => `exam.html?id=${encodeURIComponent(exam.id)}`;

function testHtml(exam, others) {
  const { total } = scoreExam(examSteps(exam), []);
  const last = Exams.latest(exam.id);
  const links = others.map((other) => `<a href="${examUrl(other)}">${escapeHtml(other.title)}</a>`);
  return `
    <h1>${escapeHtml(exam.title)}</h1>
    <p>${total} questions, ${exam.minutes} minutes.
      ${last ? `Your last result was ${escapeHtml(last.score)} of ${escapeHtml(last.total)}.` : ""}</p>
    ${links.length ? `<p>Other tests: ${links.join(", ")}</p>` : ""}
    <a class="home-start" href="${examUrl(exam)}">Start</a>`;
}

/** Every format once, linked to the first test that has it. */
function formatLinksHtml(exams) {
  const links = new Map();
  for (const exam of exams) {
    exam.parts.forEach((part, index) => {
      const label = `${PART_LABELS[part.type]}${part.format ? `: ${part.format}` : ""}`;
      if (links.has(label)) return;
      links.set(label, `<a href="${examUrl(exam)}&part=${index}">${escapeHtml(label)}</a>`);
    });
  }
  return [...links.values()].join("");
}

async function initHome() {
  try {
    await Exams.init();
  } catch (err) {
    console.warn("Could not load practice test records:", err);
  }
  const main = qs("#home-test");
  try {
    const index = await loadData("exam/index.json");
    const exams = await Promise.all(index.exams.map((entry) => loadData(`exam/${encodeURIComponent(entry.id)}.json`)));
    if (!exams.length) {
      main.innerHTML = "<p>There is no practice test in data/exam/ yet.</p>";
      return;
    }
    // The first test without a result is the one to take next.
    const next = exams.find((exam) => !Exams.latest(exam.id)) || exams[0];
    main.innerHTML = testHtml(next, exams.filter((exam) => exam !== next));
    qs("#format-list").innerHTML = formatLinksHtml(exams);
  } catch (err) {
    // A mistake in the structure of a test file ends here too.
    main.innerHTML = `<p>Could not load the practice tests (${escapeHtml(err.message)}).</p>`;
  }
}

document.addEventListener("DOMContentLoaded", initHome);
