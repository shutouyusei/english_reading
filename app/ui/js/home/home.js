"use strict";

/* Home: the full practice tests, each with its four sections, how far the learner is, and one
   button. Below them, folded up, every question format on its own, to look at it while it is
   being developed. */

function sectionHtml(entry, row) {
  return `
    <li${row ? ' class="done"' : ""}><b>${sectionOf(entry)}</b>
      <span>${row ? escapeHtml(rowResult(row)) : `${entry.minutes} min`}</span></li>`;
}

/** The line below the name of the test. */
function statusText({ done, next }, sections) {
  if (!done.size) return `About ${sections.reduce((sum, entry) => sum + entry.minutes, 0)} minutes`;
  if (next) return `${done.size} of ${sections.length} sections finished`;
  const last = [...done.values()].map((row) => row.finishedAt).sort().pop();
  return `Finished on ${new Date(last).toLocaleDateString("en-CA")}`; // 2026-12-25
}

function testHtml({ number, sections }) {
  const progress = testProgress(number, sections.flatMap((entry) => Exams.attempts(entry.id)));
  const { run, done, next } = progress;
  const fresh = sectionUrl(sections[0].id, newRecordId(`test_${number}`));
  const underway = Boolean(run && next);
  return `
    <article class="test">
      <div class="test-head">
        <div><h2>${testTitle(number)}</h2><p>${statusText(progress, sections)}</p></div>
        ${underway ? `<a class="start-over" href="${fresh}">Start over</a>` : ""}
        <a class="test-button" href="${underway ? sectionUrl(next, run) : fresh}">${underway ? "Continue" : run ? "Start again" : "Start"}</a>
      </div>
      <ol class="test-sections">${sections.map((entry) => sectionHtml(entry, done.get(entry.id))).join("")}</ol>
    </article>`;
}

/** Every format once, linked to the first test that has it. */
function formatLinksHtml(exams) {
  const links = new Map();
  for (const exam of exams) {
    exam.modules.forEach((module, moduleIndex) => module.parts.forEach((part, index) => {
      const label = `${PART_LABELS[part.type]}${part.format ? `: ${part.format}` : ""}`;
      if (links.has(label)) return;
      links.set(label, `<a href="exam.html?id=${encodeURIComponent(exam.id)}&module=${moduleIndex}&part=${index}">${escapeHtml(label)}</a>`);
    }));
  }
  return [...links.values()].join("");
}

async function showFormats(entries) {
  const list = qs("#format-list");
  if (!qs("#formats").open || list.querySelector("a")) return;
  try {
    const exams = await Promise.all(entries.map((entry) => loadData(`exam/${encodeURIComponent(entry.id)}.json`)));
    list.innerHTML = formatLinksHtml(exams);
  } catch (err) {
    // A mistake in the structure of a test file ends here too.
    list.textContent = `Could not load the question formats (${err.message}).`;
  }
}

async function initHome() {
  await loadRecords(Exams);
  const list = qs("#test-list");
  try {
    const { exams } = await loadData("exam/index.json");
    list.innerHTML = fullTests(exams).map(testHtml).join("")
      || "<p>There is no complete practice test in data/exam/ yet.</p>";
    qs("#formats").addEventListener("toggle", () => showFormats(exams));
    showFormats(exams); // it can be open already
  } catch (err) {
    list.innerHTML = `<p>Could not load the practice tests (${escapeHtml(err.message)}).</p>`;
  }
}

document.addEventListener("DOMContentLoaded", initHome);
// With Back the old page can return, whose buttons belong to a section that is finished by now.
window.addEventListener("pageshow", (event) => { if (event.persisted) location.reload(); });
