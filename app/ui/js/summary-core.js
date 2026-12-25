"use strict";

/* Rules of the summary training: sentences, blur, pace, targets and copy practice.
   Pure functions only: no DOM, no storage. */

const COMMON_ABBREVIATIONS = new Set([
  "mr", "mrs", "ms", "dr", "prof", "sr", "jr", "st", "vs", "etc",
  "fig", "no", "vol", "pp", "ed", "al", "ca", "approx",
  "jan", "feb", "mar", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
]);

const DEFAULT_SUMMARY_TARGETS = Object.freeze({
  score: 8,
  paceWpm: 120,
});

function isAbbreviationBeforePeriod(paragraph, periodIndex) {
  let start = periodIndex - 1;
  while (start >= 0 && /[A-Za-z.]/.test(paragraph[start])) start -= 1;
  const token = paragraph.slice(start + 1, periodIndex);
  if (!token) return false;
  if (COMMON_ABBREVIATIONS.has(token.toLowerCase())) return true;
  // Single-letter initials or dotted abbreviations such as "U.S." / "e.g." / "J."
  if (/^(?:[A-Za-z]\.)*[A-Za-z]$/.test(token)) return true;
  return false;
}

/** Splits passage body (paragraphs separated by blank lines) into numbered sentences. */
function splitIntoSentences(body) {
  const rawParagraphs = String(body || "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const paragraphs = [];
  let nextIndex = 0;

  for (let pIdx = 0; pIdx < rawParagraphs.length; pIdx += 1) {
    const text = rawParagraphs[pIdx];
    const sentences = [];
    const boundaryRe = /([.!?])(["”’')\]]*)(\s+)/g;
    let start = 0;
    let match;

    while ((match = boundaryRe.exec(text)) !== null) {
      const punct = match[1];
      const punctPos = match.index;
      const afterSpacePos = match.index + match[0].length;
      const nextChar = text.slice(afterSpacePos).replace(/^["“‘'(\[]+/, "")[0] || "";

      if (punct === ".") {
        if (isAbbreviationBeforePeriod(text, punctPos)) continue;
        // If the next word starts with a lowercase letter, it is almost certainly not a new sentence.
        if (nextChar && /^[a-z]$/.test(nextChar)) continue;
      }

      const end = punctPos + punct.length + match[2].length;
      const chunk = text.slice(start, end).trim();
      if (chunk) {
        sentences.push({ index: nextIndex, text: chunk });
        nextIndex += 1;
      }
      start = afterSpacePos;
    }

    const tail = text.slice(start).trim();
    if (tail) {
      sentences.push({ index: nextIndex, text: tail });
      nextIndex += 1;
    }

    paragraphs.push({ index: pIdx, sentences });
  }

  return { paragraphs, totalSentences: nextIndex };
}

/** Returns the 0-based line index where the cursor currently sits in a textarea. */
function cursorLineIndex(text, selectionStart) {
  const str = String(text || "");
  const pos = typeof selectionStart === "number" && Number.isFinite(selectionStart)
    ? Math.max(0, Math.min(selectionStart, str.length))
    : str.length;
  let line = 0;
  for (let i = 0; i < pos; i += 1) {
    if (str[i] === "\n") line += 1;
  }
  return line;
}

/** Computes blur & current-sentence state for each sentence given the active cursor line.
    When the user presses Enter to move to line k, sentences 0..k-1 are blurred.
    When the user moves the cursor back up to an earlier line, blur disappears for >= currentLine. */
function sentenceBlurStates(totalSentences, currentLine) {
  const active = Math.max(0, Number.isFinite(currentLine) ? Math.floor(currentLine) : 0);
  const states = [];
  for (let i = 0; i < totalSentences; i += 1) {
    states.push({
      blurred: i < active,
      current: i === active,
    });
  }
  return states;
}

function computeWpm(wordCount, elapsedSec) {
  const words = typeof wordCount === "number" && Number.isFinite(wordCount) && wordCount > 0 ? wordCount : 0;
  const sec = typeof elapsedSec === "number" && Number.isFinite(elapsedSec) && elapsedSec > 0 ? elapsedSec : 0;
  if (!words || !sec) return 0;
  return Math.round((words / sec) * 60);
}

function safeSummaryScore(value) {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 10) return null;
  return Math.round(value);
}

/** Sanitizes target settings into valid score (1..10) and pace (40..300 WPM). */
function sanitizeSummaryTargets(raw) {
  const rawScore = raw && Number(raw.score);
  const rawPace = raw && Number(raw.paceWpm);
  const score = Number.isFinite(rawScore)
    ? Math.max(1, Math.min(10, Math.round(rawScore)))
    : DEFAULT_SUMMARY_TARGETS.score;
  const paceWpm = Number.isFinite(rawPace)
    ? Math.max(40, Math.min(300, Math.round(rawPace)))
    : DEFAULT_SUMMARY_TARGETS.paceWpm;
  return { score, paceWpm };
}

/** Computes target seconds for a passage given word count and target pace (WPM). */
function targetSecondsForPassage(wordCount, paceWpm) {
  const words = typeof wordCount === "number" && Number.isFinite(wordCount) && wordCount > 0 ? wordCount : 0;
  const pace = typeof paceWpm === "number" && Number.isFinite(paceWpm) && paceWpm > 0
    ? paceWpm
    : DEFAULT_SUMMARY_TARGETS.paceWpm;
  if (!words) return 0;
  return Math.max(1, Math.round((words / pace) * 60));
}

/** Compares actual score, time, and pace against targets. */
function evaluateSummaryTargets({ score, elapsedSec, wpm, wordCount, targets }) {
  const cleanTargets = sanitizeSummaryTargets(targets);
  const targetSec = targetSecondsForPassage(wordCount, cleanTargets.paceWpm);
  const actualScore = safeSummaryScore(score);
  const actualSec = typeof elapsedSec === "number" && Number.isFinite(elapsedSec) && elapsedSec >= 0
    ? Math.round(elapsedSec)
    : 0;
  const actualWpm = typeof wpm === "number" && Number.isFinite(wpm) && wpm >= 0
    ? Math.round(wpm)
    : computeWpm(wordCount, actualSec);

  return {
    targets: { ...cleanTargets, timeSec: targetSec },
    score: actualScore === null
      ? null
      : {
          actual: actualScore,
          target: cleanTargets.score,
          met: actualScore >= cleanTargets.score,
          diff: actualScore - cleanTargets.score,
        },
    time: {
      actualSec,
      targetSec,
      met: targetSec > 0 ? actualSec <= targetSec : true,
      diffSec: targetSec > 0 ? actualSec - targetSec : 0,
    },
    pace: {
      actualWpm,
      targetWpm: cleanTargets.paceWpm,
      met: actualWpm >= cleanTargets.paceWpm,
      diffWpm: actualWpm - cleanTargets.paceWpm,
    },
  };
}

/** Extracts the review fields safely from any saved summary analysis record. */
function normalizeSummaryReview(analysis) {
  const safe = analysis && typeof analysis === "object" ? analysis : {};
  return {
    score: safeSummaryScore(safe.score),
    overall: typeof safe.overall === "string" ? safe.overall : "",
    modelSummary: typeof safe.model_summary === "string" ? safe.model_summary : "",
  };
}

function normalizeCopyWord(word) {
  return String(word || "")
    .toLowerCase()
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, "");
}

/** Compares a student's copy-writing input word by word against the model summary. */
function compareCopyText(modelText, typedText) {
  const modelWords = String(modelText || "").trim()
    ? String(modelText || "").trim().split(/\s+/)
    : [];
  const rawTyped = String(typedText || "");
  const trimmedTyped = rawTyped.trim();
  const typedWords = trimmedTyped ? trimmedTyped.split(/\s+/) : [];
  const endsWithSpace = /\s$/.test(rawTyped);

  let matchedCount = 0;
  let wrongCount = 0;
  let activePrefixIndex = -1;

  if (!endsWithSpace && typedWords.length > 0 && typedWords.length <= modelWords.length) {
    const lastIdx = typedWords.length - 1;
    const targetNorm = normalizeCopyWord(modelWords[lastIdx]);
    const typedNorm = normalizeCopyWord(typedWords[lastIdx]);
    if (typedNorm && typedNorm !== targetNorm && targetNorm.startsWith(typedNorm)) {
      activePrefixIndex = lastIdx;
    }
  }

  const nextIndex = activePrefixIndex !== -1 ? activePrefixIndex : typedWords.length;

  const words = modelWords.map((word, idx) => {
    if (idx === activePrefixIndex) {
      return { text: word, status: "next" };
    }
    if (idx >= typedWords.length) {
      return {
        text: word,
        status: idx === nextIndex ? "next" : "todo",
      };
    }
    const targetNorm = normalizeCopyWord(word);
    const typedNorm = normalizeCopyWord(typedWords[idx]);

    if (typedNorm === targetNorm) {
      matchedCount += 1;
      return { text: word, status: "ok" };
    }
    wrongCount += 1;
    return { text: word, status: "ng" };
  });

  const extraWords = Math.max(0, typedWords.length - modelWords.length);
  const complete = modelWords.length > 0 && matchedCount === modelWords.length && wrongCount === 0 && extraWords === 0;

  return {
    words,
    total: modelWords.length,
    matchedCount,
    wrongCount,
    extraWords,
    complete,
  };
}

if (typeof module !== "undefined") {
  module.exports = {
    DEFAULT_SUMMARY_TARGETS,
    splitIntoSentences,
    cursorLineIndex,
    sentenceBlurStates,
    computeWpm,
    safeSummaryScore,
    sanitizeSummaryTargets,
    targetSecondsForPassage,
    evaluateSummaryTargets,
    normalizeSummaryReview,
    compareCopyText,
  };
}
