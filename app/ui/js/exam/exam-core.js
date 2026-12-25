"use strict";

/* Rules of the practice test: gaps, steps, scoring and time.
   Pure functions only: no DOM, no storage. */

const PART_LABELS = {
  words: "Complete the Words",
  daily: "Read in Daily Life",
  academic: "Read an Academic Passage",
};

/** Splits "We mi[ght] go." into {text: "We "}, {shown: "mi", missing: "ght"}, {text: " go."}.
    scripts/validate_exam.py checks the same form. */
function parseGaps(text) {
  const pieces = [];
  let from = 0;
  for (const match of text.matchAll(/([A-Za-z]+)\[([a-z]+)\]/g)) {
    pieces.push({ text: text.slice(from, match.index) }, { shown: match[1], missing: match[2] });
    from = match.index + match[0].length;
  }
  pieces.push({ text: text.slice(from) });
  return pieces;
}

/** What is shown one at a time: a whole gap paragraph, or one question with its text.
    key holds the right answers, and first is the index of the first of them among all
    answers of the module. */
function examSteps({ parts }) {
  const steps = [];
  let first = 0;
  const add = (part, key, question) => {
    steps.push({ part, question, key, first });
    first += key.length;
  };
  for (const part of parts) {
    if (part.type === "words") {
      add(part, parseGaps(part.text).filter((piece) => piece.missing).map((piece) => piece.missing), null);
    } else {
      for (const question of part.questions) add(part, [question.correct], question);
    }
  }
  return steps;
}

function isRight(given, right) {
  return String(given || "").trim().toLowerCase() === right.toLowerCase();
}

/** {score, total, sections} of one module, with one section per task type in the order of the test. */
function scoreExam(steps, given) {
  const sections = new Map();
  for (const step of steps) {
    const label = PART_LABELS[step.part.type];
    const section = sections.get(label) || { label, score: 0, total: 0 };
    section.score += step.key.filter((right, i) => isRight(given[step.first + i], right)).length;
    section.total += step.key.length;
    sections.set(label, section);
  }
  const rows = [...sections.values()];
  const sum = (field) => rows.reduce((total, row) => total + row[field], 0);
  return { score: sum("score"), total: sum("total"), sections: rows };
}

/** The results of several modules as one, with the points of the same task type added up. */
function combineResults(results) {
  const sections = new Map();
  for (const { label, score, total } of results.flatMap((result) => result.sections)) {
    const sum = sections.get(label) || { label, score: 0, total: 0 };
    sections.set(label, { label, score: sum.score + score, total: sum.total + total });
  }
  const sum = (field) => results.reduce((all, result) => all + result[field], 0);
  return { score: sum("score"), total: sum("total"), sections: [...sections.values()] };
}

/** The number of questions of a test, in all and per task type. */
function countQuestions(exam) {
  return combineResults(exam.modules.map((module) => scoreExam(examSteps(module), [])));
}

/** Whole seconds until the deadline, never below 0. Both times are in milliseconds. */
function secondsLeft(deadline, now) {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

if (typeof module !== "undefined") {
  module.exports = { parseGaps, examSteps, scoreExam, combineResults, countQuestions, secondsLeft };
}
