"use strict";

/* Home: start a practice test, or open one question format on its own to look at it while
   it is being developed. The word "Start" is a question of the test itself: typing its
   missing letters starts the test, and so does a click on it. */

const MISSING_LETTERS = "art";
const BAR_HEIGHT = "50px";

let startUrl = null;
let leaving = false;

const examUrl = (exam) => `exam.html?id=${encodeURIComponent(exam.id)}`;

function testInfoHtml(exam, others) {
  const { total } = scoreExam(examSteps(exam), []);
  const last = Exams.latest(exam.id);
  const links = others.map((other) => `<a href="${examUrl(other)}">${escapeHtml(other.title)}</a>`);
  return `
    <h1>${escapeHtml(exam.title)}</h1>
    <p>${total} questions, ${exam.minutes} minutes.
      ${last ? `Your last result was ${escapeHtml(last.score)} of ${escapeHtml(last.total)}.` : ""}</p>
    ${links.length ? `<p>Other tests: ${links.join(", ")}</p>` : ""}`;
}

/** Every format once, linked to the first test that has it. */
function formatLinksHtml(exams) {
  const links = new Map();
  for (const exam of exams) {
    exam.parts.forEach((part, index) => {
      const label = `${PART_LABELS[part.type]}${part.format ? `: ${part.format}` : ""}`;
      if (links.has(label)) return;
      links.set(label, `
        <a class="option" href="${examUrl(exam)}&part=${index}"><span class="oval"></span>
          ${escapeHtml(label)}</a>`);
    });
  }
  return [...links.values()].join("");
}

/** Completes the word, closes the coloured field into the bar of the test, and opens it. */
async function start() {
  if (leaving || !startUrl) return;
  leaving = true;
  await completeWord();
  if (!matchMedia("(prefers-reduced-motion: reduce)").matches) await closeField();
  location.href = startUrl;
}

/** Shows the typed letters in the cells and marks the cell of the next one. After a wrong
    word that is the first cell, because the next letter replaces the word. */
function showLetters(letters) {
  const next = letters.length % MISSING_LETTERS.length;
  document.querySelectorAll(".cell").forEach((cell, i) => {
    cell.dataset.typed = letters[i] || "";
    cell.classList.toggle("next", i === next);
  });
  qs(".home-gap").classList.toggle("right", letters === MISSING_LETTERS);
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function completeWord() {
  const typed = qs("#start-letters").value;
  if (typed !== MISSING_LETTERS) {
    for (let count = 1; count <= MISSING_LETTERS.length; count++) {
      showLetters(MISSING_LETTERS.slice(0, count));
      await pause(90);
    }
  }
  await pause(220); // long enough to see the whole word
}

async function closeField() {
  const field = qs("#home-field");
  const timing = { duration: 380, easing: "cubic-bezier(.6, 0, .2, 1)", fill: "forwards" };
  const height = `${field.offsetHeight}px`;
  field.style.flex = "none";
  for (const part of ["#home-test", ".home-formats", ".site-footer"]) {
    qs(part).animate({ opacity: [1, 0] }, { duration: 160, fill: "forwards" });
  }
  await field.animate({ height: [height, BAR_HEIGHT] }, timing).finished;
}

function onType(event) {
  const input = qs("#start-letters");
  // With a Japanese input method on, the keys a, r, t give "ａｒｔ" or "あｒｔ".
  const letters = input.value.normalize("NFKC").replace("あ", "a").trim().toLowerCase();
  showLetters(letters);
  if (letters === MISSING_LETTERS) {
    input.value = letters;
    start();
  } else if (!event.isComposing && letters.length >= MISSING_LETTERS.length) {
    input.select(); // the next letter replaces the wrong ones
    qs("#start-hint").textContent = "Not that word. It is also on the Start button.";
  }
}

function renderNoTest(message) {
  qs("#test-info").innerHTML = `<h1>${escapeHtml(message)}</h1>`;
  for (const id of ["#start-word", "#start-hint", "#start-btn"]) qs(id).hidden = true;
}

async function initHome() {
  try {
    await Exams.init();
  } catch (err) {
    console.warn("Could not load practice test records:", err);
  }
  try {
    const index = await loadData("exam/index.json");
    const exams = await Promise.all(index.exams.map((entry) => loadData(`exam/${encodeURIComponent(entry.id)}.json`)));
    if (!exams.length) {
      renderNoTest("There is no practice test in data/exam/ yet.");
      return;
    }
    // The first test without a result is the one to take next.
    const next = exams.find((exam) => !Exams.latest(exam.id)) || exams[0];
    qs("#test-info").innerHTML = testInfoHtml(next, exams.filter((exam) => exam !== next));
    qs("#format-list").innerHTML = formatLinksHtml(exams);
    startUrl = examUrl(next);
  } catch (err) {
    // A mistake in the structure of a test file ends here too.
    renderNoTest(`Could not load the practice tests (${err.message}).`);
    return;
  }

  const input = qs("#start-letters");
  input.addEventListener("input", onType);
  input.addEventListener("compositionend", onType);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) start();
  });
  qs("#start-word").addEventListener("click", start);
  qs("#start-btn").addEventListener("click", start);
  input.focus();
  onType({ isComposing: false }); // letters typed while the tests were loading
}

document.addEventListener("DOMContentLoaded", initHome);
// Coming back with the history shows the page as it was left, with the field closed.
window.addEventListener("pageshow", (event) => {
  if (event.persisted) location.reload();
});
