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
  sentence: "Build a Sentence",
  email: "Write an Email",
  discussion: "Write for an Academic Discussion",
  repeat: "Listen and Repeat",
  interview: "Take an Interview",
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

/** Splits "The [old city] [was] nice." into {text: "The "}, {slot: "old city"}, {text: " "}, ...
    scripts/validate_writing_exam.py checks the same form. */
function parseReply(reply) {
  return reply.split(/\[([^\]]+)\]/).map((piece, i) => (i % 2 ? { slot: piece } : { text: piece }));
}

function replySlots(part) {
  return parseReply(part.reply).filter((piece) => piece.slot).map((piece) => piece.slot);
}

/** The words to choose from, in alphabetical order so that they do not give the answer away. */
function sentenceWords(part) {
  return [...replySlots(part), ...(part.extra || [])]
    .sort((a, b) => (a.toLowerCase() < b.toLowerCase() ? -1 : 1));
}

/** The blanks after a word was put into blank "to", or taken out when "to" is null. A word that
    was there changes places with it, or goes back to the others. */
function moveWord(placed, word, to) {
  const from = placed.indexOf(word);
  const next = [...placed];
  if (from >= 0) next[from] = to === null ? null : placed[to];
  if (to !== null) next[to] = word;
  return next;
}

/** What is shown one at a time: a whole gap paragraph, or one question with its text.
    key holds the right answers (a list of words for a sentence to build, null for a text or
    a recording, which the app cannot score), and first is the index of the first of them among all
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
    } else if (part.type === "sentence") {
      add(part, [replySlots(part)], null);
    } else if (isWritten(part) || isSpoken(part)) {
      add(part, [null], null);
    } else {
      for (const question of part.questions) add(part, [question.correct], question);
    }
  }
  return steps;
}

/** An email or a post: the learner writes it freely. */
function isWritten(part) {
  return part.type === "email" || part.type === "discussion";
}

/** An answer that is recorded. */
function isSpoken(part) {
  return part.type === "repeat" || part.type === "interview";
}

function isRight(given, right) {
  if (Array.isArray(right)) return right.every((word, i) => given?.[i] === word);
  return String(given || "").trim().toLowerCase() === right.toLowerCase();
}

/** False as well for a gap or a sentence with only some of its parts. */
function isAnswered(given, right) {
  if (right === null) return Boolean((given || "").trim());
  if (Array.isArray(right)) return right.every((word, i) => given?.[i]);
  return (given || "").length === right.length;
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

/** {score, total, sections} of one module, with one section per task type in the order of the test.
    Texts and recordings are left out. */
function scoreExam(steps, given) {
  return addUp(steps.filter(({ key }) => key[0] !== null).map(({ part, key, first }) => ({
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
  const steps = exam.modules.flatMap(examSteps);
  return addUp(steps.map(({ part, key }) => ({ label: PART_LABELS[part.type], score: 0, total: key.length })));
}

/** Whole seconds until the deadline, never below 0. Both times are in milliseconds. */
function secondsLeft(deadline, now) {
  return Math.max(0, Math.ceil((deadline - now) / 1000));
}

/** "Reading", "Listening", "Writing" or "Speaking". */
function sectionOf(exam) {
  return exam.id[0].toUpperCase() + exam.id.slice(1, exam.id.indexOf("_"));
}

function isListening(exam) {
  return sectionOf(exam) === "Listening";
}

function isWriting(exam) {
  return sectionOf(exam) === "Writing";
}

function isSpeaking(exam) {
  return sectionOf(exam) === "Speaking";
}

/** Tests whose questions are heard: one clip after the other, each with its own time. */
function hasAudio(exam) {
  return isListening(exam) || isSpeaking(exam);
}

/** Each module of a writing or speaking test is one task. */
function moduleName(exam, index) {
  return isWriting(exam) || isSpeaking(exam) ? PART_LABELS[exam.modules[index].parts[0].type] : `Module ${index + 1}`;
}

/* ---------- Listening ---------- */

/** The time for one question. The design documents say what comes from ETS and what is an estimate. */
function answerSeconds(part) {
  if (part.type === "interview") return 45;
  if (part.type === "repeat") {
    const words = part.lines[0].text.split(/\s+/).length;
    return words <= 6 ? 8 : words <= 11 ? 10 : 12;
  }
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
    parseReply, sentenceWords, moveWord, isAnswered, sectionOf, isWriting, isSpeaking, hasAudio, moduleName, isListening, answerSeconds, clipFor, audioReady,
  };
}
