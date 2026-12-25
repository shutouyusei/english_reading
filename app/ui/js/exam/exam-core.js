"use strict";

/* Rules of the practice test: gaps, steps, scoring and time.
   Pure functions only: no DOM, no storage. */

const PART_LABELS = {
  words: "Complete the Words",
  daily: "Read in Daily Life",
  academic: "Read an Academic Passage",
  response: "Listen and Choose a Response",
  conversation: "Listen to a Conversation",
  announcement: "Listen to an Announcement",
  talk: "Listen to an Academic Talk",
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

/** Adds up rows of {label, score, total} into {score, total, sections}, with one section per
    label in the order they first appear. */
function addUp(rows) {
  const sections = new Map();
  const all = { score: 0, total: 0 };
  for (const { label, score, total } of rows) {
    const section = sections.get(label) || { label, score: 0, total: 0 };
    sections.set(label, section);
    for (const sum of [section, all]) {
      sum.score += score;
      sum.total += total;
    }
  }
  return { ...all, sections: [...sections.values()] };
}

/** {score, total, sections} of one module, with one section per task type in the order of the test. */
function scoreExam(steps, given) {
  return addUp(steps.map(({ part, key, first }) => ({
    label: PART_LABELS[part.type],
    score: key.filter((right, i) => isRight(given[first + i], right)).length,
    total: key.length,
  })));
}

/** The results of several modules as one, with the points of the same task type added up. */
function combineResults(results) {
  return addUp(results.flatMap((result) => result.sections));
}

/** The number of questions of a test, in all and per task type. */
function countQuestions(exam) {
  return combineResults(exam.modules.map((module) => scoreExam(examSteps(module), [])));
}

/** Whole seconds until the deadline, never below 0. Both times are in milliseconds. */
function secondsLeft(deadline, now) {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/* ---------- Listening ---------- */

function isListening(exam) {
  return exam.id.startsWith("listening_");
}

/** The time for one question. ETS does not publish it; the design document has the calculation. */
function answerSeconds(part) {
  return part.type === "response" ? 20 : 30;
}

/** The file name of the clip of a part, or null when there is none that was made from exactly
    these lines. scripts/make_audio.py writes the manifest. */
function clipFor(manifest, moduleIndex, partIndex, part) {
  const clip = manifest?.clips?.[`${moduleIndex + 1}-${partIndex + 1}`];
  const same = clip?.file
    && (clip.setting || null) === (part.setting || null)
    && clip.lines?.length === part.lines.length
    && part.lines.every((line, i) => line.voice === clip.lines[i].voice && line.text === clip.lines[i].text);
  return same ? clip.file : null;
}

function audioReady(exam, manifest) {
  return exam.modules.every((module, m) => module.parts.every((part, p) => clipFor(manifest, m, p, part)));
}

if (typeof module !== "undefined") {
  module.exports = {
    parseGaps, examSteps, scoreExam, combineResults, countQuestions, secondsLeft,
    isListening, answerSeconds, clipFor, audioReady,
  };
}
