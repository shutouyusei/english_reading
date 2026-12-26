"use strict";

/* Practice test screen, first step: the directions of a section. The clock starts after them.
   Uses the frame and the state of exam.js. */

/** What differs from section to section: the first sentence, the table, the rules, and what is not
    known about the real test. */
const DIRECTIONS = {
  Reading: {
    lead: (exam) => `${countQuestions(exam).total} questions, ${exam.minutes} minutes, in ${exam.modules.length} modules. The clock
      starts when you select <b>Continue</b>.`,
    table: taskTableHtml,
    rules: [`Each module has its own time. You can go back and change your answers until you submit the
      module, but not after that. When the time is up, they are submitted as they are.`],
    note: `Follows the reading section of the 2026 TOEFL iBT® test. The time limit is an estimate, not an
      official one.`,
  },
  Listening: {
    lead: (exam) => `${countQuestions(exam).total} questions, about ${exam.minutes} minutes, in ${exam.modules.length} modules.`,
    table: taskTableHtml,
    rules: [`You hear each recording once. Then the question appears, and the clock shows the time for it.
      When the time is up, the test goes on by itself. You cannot go back to an earlier question.`],
    note: `Follows the listening section of the 2026 TOEFL iBT® test. The time for a question is an estimate,
      not an official one. The voices are made by a computer.`,
  },
  Writing: {
    lead: (exam) => `${countQuestions(exam).total} questions, ${exam.minutes} minutes, in ${exam.modules.length} tasks. The clock
      starts when you select <b>Continue</b>.`,
    table: timeTableHtml,
    rules: [`Each task has its own time. You cannot go back to a task after you submit it. When the time is
      up, your answers are submitted as they are.`,
    "The sentences are scored at the end. The email and the discussion post are saved, but not scored."],
    note: `Follows the writing section of the 2026 TOEFL iBT® test. The time for Build a Sentence is an
      estimate, not an official one.`,
  },
  Speaking: {
    lead: (exam) => `${countQuestions(exam).total} questions, about ${exam.minutes} minutes, in ${exam.modules.length} tasks.`,
    table: taskTableHtml,
    rules: [`You hear each recording once. Then speak at once: your answer is recorded until the time is up, and
      the test goes on by itself. Select <b>Next</b> if you have finished earlier. You cannot go back.`,
    "Your answers are saved on this computer, but not scored. You can listen to them at the end."],
    note: "Follows the speaking section of the 2026 TOEFL iBT® test. The voices are made by a computer.",
  },
};

function taskTableHtml(exam) {
  const rows = countQuestions(exam).sections.map((s) => `<tr><td>${s.label}</td><td>${s.total} question${s.total === 1 ? "" : "s"}</td></tr>`);
  return `<table>${rows.join("")}</table>`;
}

function timeTableHtml(exam) {
  const rows = exam.modules.map((module, i) =>
    `<tr><td>${moduleName(exam, i)}</td><td>${module.minutes} minutes</td></tr>`);
  return `<table>${rows.join("")}</table>`;
}

/** The top of the directions. In a full test the section is a part of it, not a test of its own. */
function startHeadingHtml() {
  const { exam, run } = examState;
  if (!run) return `<h1>${escapeHtml(exam.title)}</h1>`;
  const number = testNumber(exam.id);
  const ids = sectionIds(number);
  return `<h1>${sectionOf(exam)}</h1>
    <p><b>${testTitle(number)}, section ${ids.indexOf(exam.id) + 1} of ${ids.length}</b></p>`;
}

function renderStart() {
  const { exam } = examState;
  const { lead, table, rules, note } = DIRECTIONS[sectionOf(exam)];
  const sample = '<p><button id="play-sample">Play a sample</button> <span id="sample-status">Set the volume before you start.</span></p>';
  showPage(`
    ${startHeadingHtml()}
    <p>${lead(exam)}</p>
    ${hasAudio(exam) ? sample : ""}
    ${table(exam)}
    ${rules.map((rule) => `<p>${rule}</p>`).join("")}
    <p class="hint">${note}</p>
    <p class="hint">⚠️ All content is AI-generated. This product is not endorsed or approved by ETS.</p>`);
  if (hasAudio(exam)) bindSample();
  const begin = () => startModule(0);
  setButtons({ quit: HOME_ACTION, next: { label: "Continue", run: isSpeaking(exam) ? () => withMic(begin) : begin } });
}

function bindSample() {
  qs("#play-sample").onclick = () => playClip(audioState.manifest.sample, {
    onEnd: () => {},
    onFail: () => { qs("#sample-status").textContent = "The sample could not be played."; },
  });
}
